import importlib.util
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
RUNNER = ROOT / "scripts/run-e2e.py"
MANAGED_TAG = "revue-e2e-app:run-8586b7b9-92cc-4d2f-801a-b30269eca12a"

FAKE_DOCKER = """#!/usr/bin/env python3
import json, os, signal, sys, time
from pathlib import Path
with Path(os.environ["EVENTS"]).open("a") as log:
    print(json.dumps(sys.argv[1:]), file=log)
if sys.argv[1:3] == ["buildx", "build"]:
    sys.exit(int(os.environ.get("BUILD_STATUS", "0")))
if sys.argv[1:3] == ["image", "ls"]:
    print(os.environ.get("OWNED_IMAGE", ""))
if sys.argv[1:3] == ["image", "inspect"]:
    print(json.dumps({"Created": os.environ["CREATED"],
                      "Config": {"Labels": {os.environ["LABEL_KEY"]: os.environ["LABEL_VALUE"]}}}))
if sys.argv[1:3] == ["image", "rm"]:
    if os.environ.get("CANCEL_DURING_REMOVAL") == "1":
        os.kill(os.getppid(), signal.SIGTERM)
        time.sleep(0.2)
        with Path(os.environ["EVENTS"]).open("a") as log:
            print(json.dumps(["removal-finished"]), file=log)
    sys.exit(int(os.environ.get("CLEANUP_STATUS", "0")))
if sys.argv[1:3] == ["ps", "--format"]:
    print(os.environ.get("RUNNING_CONTAINERS", ""))
if sys.argv[1:3] == ["ps", "--all"]:
    print(os.environ.get("REFERENCING_CONTAINERS", ""))
"""

TEST_COMMAND = """import json, os, signal, sys, time
if os.environ.get("IGNORE_INTERRUPT") == "1":
    signal.signal(signal.SIGINT, signal.SIG_IGN)
with open(os.environ["EVENTS"], "a") as log:
    print(json.dumps(["test", os.environ.get("REVUE_APP_IMAGE"), *sys.argv[1:]]), file=log)
time.sleep(int(os.environ.get("TEST_SECONDS", "0")))
sys.exit(int(os.environ.get("TEST_STATUS", "0")))"""


class ImageLifecycleTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        self.events = root / "events"
        self.events.touch()
        docker = root / "docker"
        docker.write_text(FAKE_DOCKER)
        docker.chmod(0o755)
        self.env = {**os.environ, "PATH": f"{root}{os.pathsep}{os.environ['PATH']}", "EVENTS": str(self.events),
                    "HOME": str(root)}
        self.env.pop("REVUE_APP_IMAGE", None)
        self.command = [sys.executable, str(RUNNER), sys.executable, "-c", TEST_COMMAND, "--grep", "one journey"]

    def run_e2e(self, **env):
        return subprocess.run(self.command, env={**self.env, **env}, cwd=ROOT / "frontend",
                              capture_output=True, text=True, timeout=12)

    def calls(self):
        return [json.loads(line) for line in self.events.read_text().splitlines()]

    def test_test_failure_keeps_status_and_removes_owned_tag(self):
        result = self.run_e2e(TEST_STATUS="17")
        self.assertEqual(result.returncode, 17, result.stderr)
        build, test, cleanup = self.calls()
        self.assertEqual(build[:2], ["buildx", "build"])
        tag = build[build.index("--tag") + 1]
        self.assertEqual(test, ["test", tag, "--grep", "one journey"])
        self.assertEqual(cleanup, ["image", "rm", "--no-prune", tag])

    def test_caller_owned_tag_is_passed_through(self):
        result = self.run_e2e(REVUE_APP_IMAGE="preview:keep")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.calls(), [["test", "preview:keep", "--grep", "one journey"]])

    def test_missing_command_fails_before_docker_work(self):
        result = subprocess.run([sys.executable, str(RUNNER), "missing-playwright-executable"],
                                env=self.env, capture_output=True, text=True, timeout=5)
        self.assertEqual(result.returncode, 127, result.stderr)
        self.assertEqual(self.calls(), [])

    def test_information_flag_used_as_value_or_positional_still_owns_image(self):
        cases = (["--grep-invert", "--list"], ["-xG", "--list"], ["-Gh"], ["--", "--help"], ["--list", "--ui"],
                 ["--list", "--ui-port=0"])
        for args in cases:
            with self.subTest(args=args):
                self.events.write_text("")
                result = self.run_playwright(*args)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(self.calls()[0][:2], ["buildx", "build"])

    def test_listing_help_and_version_skip_docker_work(self):
        for args in (["--workers", "2", "--list"], ["-xh"], ["--version"]):
            with self.subTest(args=args):
                self.events.write_text("")
                result = self.run_playwright(*args)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(self.calls(), [["test", None, "test", *args]])

    def run_playwright(self, *args):
        if not shutil.which("node") or not (ROOT / "frontend/node_modules/playwright/package.json").is_file():
            self.skipTest("Playwright CLI parsing requires the repo's Node and frontend npm install")
        playwright = self.events.parent / "playwright"
        playwright.write_text(f"#!{sys.executable}\n" + TEST_COMMAND)
        playwright.chmod(0o755)
        return subprocess.run([sys.executable, str(RUNNER), "playwright", "test", *args],
                              env=self.env, capture_output=True, text=True, timeout=15)

    def test_prebuilt_run_holds_lease_without_changing_supplied_image(self):
        self.cancel_e2e({**self.env, "TEST_SECONDS": "60", "REVUE_APP_IMAGE": MANAGED_TAG},
                        expected_calls=[["test", MANAGED_TAG, "--grep", "one journey"]])

    def test_partial_export_is_removed_after_build_failure(self):
        result = self.run_e2e(BUILD_STATUS="18", OWNED_IMAGE="unexpected-but-present")
        self.assertEqual(result.returncode, 18, result.stderr)
        build, probe, cleanup = self.calls()
        tag = build[build.index("--tag") + 1]
        self.assertEqual(probe, ["image", "ls", "--filter", f"reference={tag}", "--quiet"])
        self.assertEqual(cleanup, ["image", "rm", "--no-prune", tag])

    def prune_managed_image(self, **overrides):
        owner = "c9ba8f8d99484fb98773cfcf3572705c"
        owner_file = Path(self.env["HOME"]) / ".cache/revue/e2e-image-owner"
        owner_file.parent.mkdir(parents=True, exist_ok=True)
        owner_file.write_text(owner)
        env = {**self.env, "OWNED_IMAGE": MANAGED_TAG + "\npreview:keep", "CREATED": "2020-01-01T00:00:00.012309907Z",
               "LABEL_KEY": "com.revuetayo.e2e.owner", "LABEL_VALUE": owner, **overrides}
        result = subprocess.run([sys.executable, str(RUNNER), "--prune"], env=env,
                                capture_output=True, text=True, timeout=5)
        self.assertEqual(result.returncode, 0, result.stderr)
        return [call for call in self.calls() if call[:2] == ["image", "rm"]]

    def test_idle_prune_preserves_a_preview_alias(self):
        self.assertEqual(self.prune_managed_image(), [["image", "rm", "--no-prune", MANAGED_TAG]])

    def test_idle_prune_preserves_images_with_fresh_age_foreign_owner_or_container_ref(self):
        for override in ({"CREATED": "2099-01-01T00:00:00Z"}, {"LABEL_VALUE": "another-owner"},
                         {"REFERENCING_CONTAINERS": "exited-container-id"}):
            with self.subTest(override=override):
                self.assertEqual(self.prune_managed_image(**override), [])

    def test_build_timeout_still_checks_for_partial_export(self):
        spec = importlib.util.spec_from_file_location("run_e2e", RUNNER)
        runner = importlib.util.module_from_spec(spec)
        with patch.object(sys, "path", [str(RUNNER.parent), *sys.path]):
            spec.loader.exec_module(runner)
        with patch.dict(os.environ, {**self.env, "OWNED_IMAGE": "image-created-before-timeout"}), patch.object(
                runner, "CACHE", Path(self.env["HOME"]) / ".cache/revue"):
            timeout = subprocess.TimeoutExpired("build", 600)
            with patch.object(runner, "wait", side_effect=timeout) as build:
                self.assertEqual(runner.run(["test-command"]), 124)
            self.assertEqual(build.call_args.kwargs["timeout"], 600)
        probe, removal = self.calls()
        self.assertEqual(probe[:2], ["image", "ls"])
        self.assertEqual(removal, ["image", "rm", "--no-prune", probe[3].removeprefix("reference=")])

    def test_cache_cleanup_skips_active_browser_tests(self):
        env = {**self.env, "RUNNING_CONTAINERS": "revue-e2e-chromium-abc123-app-1"}
        result = subprocess.run([sys.executable, str(RUNNER), "--prune"], env=env,
                                capture_output=True, text=True, timeout=5)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn("buildx", {call[0] for call in self.calls()})

    def test_failed_cleanup_preserves_the_test_exit_status(self):
        result = self.run_e2e(TEST_STATUS="17", CLEANUP_STATUS="1")
        self.assertEqual(result.returncode, 17, result.stderr)
        self.assertEqual(self.calls()[-1][:2], ["image", "rm"])

    def test_signal_during_owned_image_removal_allows_cleanup_to_finish(self):
        result = self.run_e2e(CANCEL_DURING_REMOVAL="1")
        self.assertEqual(result.returncode, 143, result.stderr)
        self.assertEqual(self.calls()[-1], ["removal-finished"])

    def test_unresponsive_worker_is_stopped_before_outer_gate_deadline(self):
        self.assert_worker_cancellation(IGNORE_INTERRUPT="1")

    def assert_worker_cancellation(self, **extra_env):
        self.cancel_e2e({**self.env, "TEST_SECONDS": "60", **extra_env})

    def test_interruption_cleans_local_run_and_excludes_pruner(self):
        self.assert_worker_cancellation()

    def cancel_e2e(self, env, expected_calls=None):
        process = subprocess.Popen(self.command, env=env, cwd=ROOT / "frontend",
                                   stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        try:
            deadline = time.monotonic() + 8
            while not any(call[0] == "test" for call in self.calls()):
                if process.poll() is not None or time.monotonic() > deadline:
                    self.fail(f"E2E never started, exit code {process.poll()}")
                time.sleep(0.02)
            before = self.calls()
            prune = subprocess.run([sys.executable, str(RUNNER), "--prune"], env=self.env,
                                   capture_output=True, text=True, timeout=5)
            self.assertEqual(prune.returncode, 0, prune.stderr)
            self.assertEqual(self.calls(), before)
            process.send_signal(signal.SIGTERM)
            _, stderr = process.communicate(timeout=18)
            self.assertEqual(process.returncode, 143, stderr)
            if expected_calls is None:
                self.assertEqual(self.calls()[-1], ["image", "rm", "--no-prune", before[-1][1]])
            else:
                self.assertEqual(self.calls(), expected_calls)
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()
            process.stderr.close()


if __name__ == "__main__":
    unittest.main()
