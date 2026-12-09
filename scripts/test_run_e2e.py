import datetime
import importlib.util
import io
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
OWNER_KEY = "com.revuetayo.e2e.owner"
OWNER = "c9ba8f8d99484fb98773cfcf3572705c"

FAKE_DOCKER = """#!/usr/bin/env python3
import json, os, signal, sys, time
from pathlib import Path
with Path(os.environ["EVENTS"]).open("a") as log:
    print(json.dumps(sys.argv[1:]), file=log)
if os.environ.get("FAIL_COMMAND") == " ".join(sys.argv[1:3]):
    sys.exit(1)
if sys.argv[1:3] == ["buildx", "build"]:
    if os.environ.get("WAIT_FOR_BUILD_INTERRUPT") == "1":
        def stop_build(signum, _frame):
            with Path(os.environ["EVENTS"]).open("a") as log:
                print(json.dumps(["build-stopped"]), file=log)
            sys.exit(128 + signum)
        signal.signal(signal.SIGTERM, stop_build)
        with Path(os.environ["EVENTS"]).open("a") as log:
            print(json.dumps(["build-waiting"]), file=log)
        time.sleep(8)
    sys.exit(int(os.environ.get("BUILD_STATUS", "0")))
if sys.argv[1:3] == ["image", "ls"] and any(arg.startswith("reference=") for arg in sys.argv):
    print(os.environ.get("OWNED_IMAGE", ""))
if sys.argv[1:5] == ["image", "inspect", "--format", "{{.Id}}"]:
    print("test-prebuilt-image")
elif sys.argv[1:3] == ["image", "inspect"]:
    print(json.dumps({"Created": os.environ["CREATED"],
                      "Config": {"Labels": {os.environ["LABEL_KEY"]: os.environ["LABEL_VALUE"]}}}))
if sys.argv[1:3] == ["image", "rm"]:
    pid_path = os.environ.get("WORKER_PID_FILE")
    if pid_path:
        pid = Path(pid_path).read_text()
        stat = Path(f"/proc/{pid}/stat")
        try:
            state = stat.read_text().rsplit(")", 1)[1].split()[0]
        except FileNotFoundError:
            state = "exited"
        with Path(os.environ["EVENTS"]).open("a") as log:
            print(json.dumps(["worker-stopped-at-removal", state in {"Z", "exited"}]), file=log)
    if os.environ.get("CANCEL_DURING_REMOVAL") == "1":
        os.kill(os.getppid(), signal.SIGTERM)
        time.sleep(0.2)
        with Path(os.environ["EVENTS"]).open("a") as log:
            print(json.dumps(["removal-finished"]), file=log)
    sys.exit(int(os.environ.get("CLEANUP_STATUS", "0")))
if sys.argv[1:3] == ["ps", "--format"]:
    print(os.environ.get("RUNNING_CONTAINERS", ""))
if sys.argv[1:3] == ["ps", "--all"] and any(arg.startswith("ancestor=") for arg in sys.argv):
    print(os.environ.get("REFERENCING_CONTAINERS", ""))
if sys.argv[1:4] == ["buildx", "history", "ls"]:
    print(os.environ.get("BUILD_HISTORY", ""))
if sys.argv[1:3] == ["volume", "ls"] and "dangling=true" in sys.argv:
    print("\\n".join(json.loads(os.environ.get("DETACHED_VOLUMES", "{}"))))
if sys.argv[1:3] == ["volume", "ls"] and "dangling=true" not in sys.argv and "{{.Name}}" in sys.argv:
    print("\\n".join(json.loads(os.environ.get("STACK_VOLUMES", "{}"))))
if sys.argv[1:3] == ["volume", "inspect"]:
    volumes = {**json.loads(os.environ.get("DETACHED_VOLUMES", "{}")), **json.loads(os.environ.get("STACK_VOLUMES", "{}"))}
    print(json.dumps(volumes[sys.argv[-1]]))
stacks = json.loads(os.environ.get("STACK_CONTAINERS", "{}"))
project_filters = [arg.removeprefix("label=com.docker.compose.project=") for arg in sys.argv
                   if arg.startswith("label=com.docker.compose.project=")]
if sys.argv[1:3] == ["ps", "--all"] and project_filters:
    print("\\n".join(container["Id"] for container in stacks.get(project_filters[0], [])))
if sys.argv[1:3] == ["container", "inspect"]:
    print(json.dumps([container for containers in stacks.values() for container in containers
                      if container["Id"] in sys.argv[3:]]))
"""

TEST_COMMAND = """import json, os, signal, sys, time
if os.environ.get("IGNORE_INTERRUPT") == "1":
    signal.signal(signal.SIGINT, signal.SIG_IGN)
if os.environ.get("WORKER_PID_FILE"):
    from pathlib import Path
    Path(os.environ["WORKER_PID_FILE"]).write_text(str(os.getpid()))
with open(os.environ["EVENTS"], "a") as log:
    print(json.dumps(["test", os.environ.get("REVUE_APP_IMAGE"), *sys.argv[1:]]), file=log)
if os.environ.get("REPORT_OWNER") == "1":
    print(os.environ.get("REVUE_E2E_OWNER", ""))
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
        for name in ("GITHUB_ACTIONS", "REVUE_APP_IMAGE", "REVUE_E2E_RUN_IMAGE"):
            self.env.pop(name, None)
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

    def test_local_prebuilt_image_is_rejected_before_docker_work(self):
        result = self.run_e2e(REVUE_APP_IMAGE="revue-local-e2e:pr65-focus-checked", CI="true")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Unset REVUE_APP_IMAGE", result.stderr)
        self.assertEqual(self.calls(), [])

    def test_hosted_caller_owned_tag_is_passed_through(self):
        result = self.run_e2e(REVUE_APP_IMAGE="preview:keep", GITHUB_ACTIONS="true")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.calls(), [["test", "preview:keep", "--grep", "one journey"]])

    def test_nested_local_runner_reuses_the_outer_image_and_cleans_it_once(self):
        result = subprocess.run([sys.executable, str(RUNNER), *self.command], env=self.env,
                                cwd=ROOT / "frontend", capture_output=True, text=True, timeout=12)
        self.assertEqual(result.returncode, 0, result.stderr)
        build, test, cleanup = self.calls()
        tag = build[build.index("--tag") + 1]
        self.assertEqual(test, ["test", tag, "--grep", "one journey"])
        self.assertEqual(cleanup, ["image", "rm", "--no-prune", tag])

    def test_nested_cancellation_stops_worker_before_image_removal(self):
        env = {**self.env, "TEST_SECONDS": "15", "IGNORE_INTERRUPT": "1",
               "WORKER_PID_FILE": str(self.events.parent / "worker.pid")}
        command = [sys.executable, str(RUNNER), *self.command]
        self.cancel_e2e(env, command=command, verify_worker_exit=True)

    def test_managed_and_prebuilt_runs_identify_their_scratch_volumes(self):
        self.write_owner()
        for image in ("", "preview:keep"):
            with self.subTest(image=image):
                result = self.run_e2e(REVUE_APP_IMAGE=image, REVUE_E2E_OWNER="foreign", REPORT_OWNER="1",
                                      GITHUB_ACTIONS="true" if image else "")
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn(OWNER, result.stdout.splitlines())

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

    def run_direct_playwright(self, *, kill_worker=False, interrupt_at=None, signal_process_group=True,
                              use_global_setup=True, **overrides):
        frontend = ROOT / "frontend"
        playwright = frontend / "node_modules/.bin/playwright"
        if not shutil.which("node") or not playwright.is_file():
            self.skipTest("Direct Playwright checks require Node and the frontend npm install")
        temporary = self.events.parent
        config = temporary / "playwright.config.cjs"
        (temporary / "package.json").write_text('{"type":"module"}')
        options = {"reporter": "line", "workers": 1}
        if use_global_setup:
            options["globalSetup"] = str(frontend / "e2e/build-test-image.ts")
        config.write_text("module.exports = " + json.dumps(options))
        spec = temporary / "image.spec.ts"
        expected_image = json.dumps(overrides.get("REVUE_APP_IMAGE"))
        interrupt = "process.kill(process.pid, 'SIGKILL');" if kill_worker else ""
        spec.write_text(f"""import {{ appendFileSync }} from 'node:fs';
import {{ test, expect }} from {json.dumps(str(frontend / 'e2e/fixtures.ts'))};
const withStack = test.extend({{
  stack: async ({{ appImage }}, use) => {{
    const record = (event) => appendFileSync(process.env.EVENTS, JSON.stringify([event, appImage.image]) + '\\n');
    record('stack-ready');
    try {{
      await use();
    }} finally {{
      await new Promise((resolve) => setTimeout(resolve, 250));
      record('stack-down');
    }}
  }},
}});
test.use({{ baseURL: 'http://127.0.0.1:1' }});
if ({json.dumps(interrupt_at)} === 'stack-ready') {{
  withStack('interrupt waits for the dependent fixture', async ({{ stack }}) => {{
    await new Promise((resolve) => setTimeout(resolve, 60000));
  }});
}} else {{
  test('worker acquires the app image', async ({{ appImage }}) => {{
    expect(appImage.image).toMatch({expected_image} ?? /^revue-e2e-app:run-/);
    expect(appImage.owner).toBe('{OWNER}');
    {interrupt}
  }});
}}
""")
        self.write_owner()
        command = [str(playwright), "test", "--config", str(config)]
        options = {"cwd": frontend, "env": {**self.env, **overrides}, "text": True}
        if interrupt_at is None:
            return subprocess.run(command, **options, capture_output=True, timeout=20)
        with subprocess.Popen(command, **options, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                              start_new_session=True) as process:
            try:
                deadline = time.monotonic() + 8
                while not any(call[0] == interrupt_at for call in self.calls()):
                    if process.poll() is not None or time.monotonic() > deadline:
                        self.fail(f"Direct Playwright never reached {interrupt_at}: {self.calls()}")
                    time.sleep(0.02)
                if signal_process_group:
                    os.killpg(process.pid, signal.SIGINT)
                else:
                    process.send_signal(signal.SIGINT)
                stdout, stderr = process.communicate(timeout=12)
                return subprocess.CompletedProcess(command, process.returncode, stdout, stderr)
            finally:
                if process.poll() is None:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait()

    def test_direct_playwright_uses_a_managed_image_for_its_worker(self):
        result = self.run_direct_playwright()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        build, cleanup = self.calls()
        self.assertEqual(build[:2], ["buildx", "build"])
        tag = build[build.index("--tag") + 1]
        self.assertEqual(cleanup, ["image", "rm", "--no-prune", tag])

    def test_failed_direct_build_still_cleans_partial_export(self):
        result = self.run_direct_playwright(BUILD_STATUS="18", OWNED_IMAGE="image-created-before-build-failed")
        self.assertNotEqual(result.returncode, 0)
        build, probe, cleanup = self.calls()
        self.assertEqual(build[:2], ["buildx", "build"])
        tag = build[build.index("--tag") + 1]
        self.assertEqual(probe, ["image", "ls", "--filter", f"reference={tag}", "--quiet"])
        self.assertEqual(cleanup, ["image", "rm", "--no-prune", tag])

    def test_direct_local_prebuilt_image_is_rejected_before_docker_work(self):
        for use_global_setup in (True, False):
            with self.subTest(use_global_setup=use_global_setup):
                result = self.run_direct_playwright(use_global_setup=use_global_setup,
                                                    REVUE_APP_IMAGE="preview:keep", REVUE_E2E_OWNER=OWNER)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("Unset REVUE_APP_IMAGE", result.stdout + result.stderr)
                self.assertEqual(self.calls(), [])

    def test_direct_hosted_prebuilt_image_gets_a_volume_owner_without_rebuilding(self):
        result = self.run_direct_playwright(REVUE_APP_IMAGE="preview:keep", GITHUB_ACTIONS="true")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(self.calls(), [["image", "inspect", "--format", "{{.Id}}", "preview:keep"]])

    def test_killed_direct_worker_releases_the_managed_image(self):
        result = self.run_direct_playwright(kill_worker=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("SIGKILL", result.stdout + result.stderr)
        build, cleanup = self.wait_for_image_cleanup()
        tag = build[build.index("--tag") + 1]
        self.assertEqual(cleanup, ["image", "rm", "--no-prune", tag])

    def test_interrupt_during_direct_test_tears_down_before_releasing_image(self):
        result = self.run_direct_playwright(interrupt_at="stack-ready")
        self.assertEqual(result.returncode, 130, result.stdout + result.stderr)
        build, started, stopped, cleanup = self.calls()
        tag = build[build.index("--tag") + 1]
        self.assertEqual(started, ["stack-ready", tag])
        self.assertEqual(stopped, ["stack-down", tag])
        self.assertEqual(cleanup, ["image", "rm", "--no-prune", tag])
        self.assertNotIn("image runner failed to clean up", result.stdout + result.stderr)

    def test_interrupt_during_direct_build_stops_and_cleans_partial_image(self):
        self.check_interrupted_direct_build(signal_process_group=True)

    def test_worker_shutdown_during_direct_build_stops_and_cleans_partial_image(self):
        # Playwright can shut down the worker over IPC before its own SIGINT callback runs.
        self.check_interrupted_direct_build(signal_process_group=False)

    def check_interrupted_direct_build(self, *, signal_process_group):
        result = self.run_direct_playwright(interrupt_at="build-waiting", signal_process_group=signal_process_group,
                                            WAIT_FOR_BUILD_INTERRUPT="1",
                                            OWNED_IMAGE="image-created-before-build-was-interrupted")
        self.assertEqual(result.returncode, 130, result.stdout + result.stderr)
        build, waiting, stopped, lookup, cleanup = self.wait_for_image_cleanup()
        tag = build[build.index("--tag") + 1]
        self.assertEqual(waiting, ["build-waiting"])
        self.assertEqual(stopped, ["build-stopped"])
        self.assertEqual(lookup, ["image", "ls", "--filter", f"reference={tag}", "--quiet"])
        self.assertEqual(cleanup, ["image", "rm", "--no-prune", tag])

    def wait_for_image_cleanup(self):
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            calls = self.calls()
            if any(call[:2] == ["image", "rm"] for call in calls):
                return calls
            time.sleep(0.02)
        self.fail(f"Direct Playwright image was never removed: {self.calls()}")

    def test_prebuilt_run_holds_lease_without_changing_supplied_image(self):
        self.cancel_e2e({**self.env, "TEST_SECONDS": "60", "REVUE_APP_IMAGE": MANAGED_TAG, "GITHUB_ACTIONS": "true"},
                        expected_calls=[["test", MANAGED_TAG, "--grep", "one journey"]])

    def test_partial_export_is_removed_after_build_failure(self):
        result = self.run_e2e(BUILD_STATUS="18", OWNED_IMAGE="unexpected-but-present")
        self.assertEqual(result.returncode, 18, result.stderr)
        build, probe, cleanup = self.calls()
        tag = build[build.index("--tag") + 1]
        self.assertEqual(probe, ["image", "ls", "--filter", f"reference={tag}", "--quiet"])
        self.assertEqual(cleanup, ["image", "rm", "--no-prune", tag])

    def write_owner(self):
        owner_file = Path(self.env["HOME"]) / ".cache/revue/e2e-image-owner"
        owner_file.parent.mkdir(parents=True, exist_ok=True)
        owner_file.write_text(OWNER)

    def prune_managed_image(self, **overrides):
        self.write_owner()
        env = {**self.env, "OWNED_IMAGE": MANAGED_TAG + "\npreview:keep", "CREATED": "2020-01-01T00:00:00.012309907Z",
               "LABEL_KEY": OWNER_KEY, "LABEL_VALUE": OWNER, **overrides}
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

    def load_runner(self):
        spec = importlib.util.spec_from_file_location("run_e2e", RUNNER)
        runner = importlib.util.module_from_spec(spec)
        with patch.object(sys, "path", [str(RUNNER.parent), *sys.path]):
            spec.loader.exec_module(runner)
        return runner

    def test_build_timeout_still_checks_for_partial_export(self):
        runner = self.load_runner()
        with patch.dict(os.environ, {**self.env, "OWNED_IMAGE": "image-created-before-timeout"}), patch.object(
                sys.modules["local_docker"], "CACHE", Path(self.env["HOME"]) / ".cache/revue"):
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

    def test_cache_cleanup_waits_for_running_builds(self):
        for statuses, should_prune in (("Completed\nRunning\nError", False), ("Completed\nError", True)):
            with self.subTest(statuses=statuses):
                self.events.write_text("")
                result = subprocess.run([sys.executable, str(RUNNER), "--prune"],
                                        env={**self.env, "BUILD_HISTORY": statuses},
                                        capture_output=True, text=True, timeout=5)
                self.assertEqual(result.returncode, 0, result.stderr)
                prunes = [call for call in self.calls() if call[:2] == ["buildx", "prune"]]
                self.assertEqual(bool(prunes), should_prune)
                if should_prune:
                    self.assertIn("type!=exec.cachemount", prunes[0])

    def test_a_failing_cleanup_step_still_trims_the_cache_and_reports_failure(self):
        result = subprocess.run([sys.executable, str(RUNNER), "--prune"], env={**self.env, "FAIL_COMMAND": "network ls"},
                                capture_output=True, text=True, timeout=5)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("prune_leftover_stacks failed", result.stderr)
        self.assertTrue(any(call[:2] == ["buildx", "prune"] for call in self.calls()))

    def test_idle_prune_removes_only_stale_owned_detached_test_data(self):
        self.write_owner()
        volumes = {}
        for case in ("old", "fresh", "foreign", "legacy", "other-volume", "preview"):
            project = f"revue-e2e-chromium-01234567-{len(volumes):03x}"
            if case == "preview":
                project = "revue-iphone-preview"
            labels = {"com.docker.compose.project": project, "com.docker.compose.volume": "data"}
            if case != "legacy":
                labels[OWNER_KEY] = "foreign" if case == "foreign" else OWNER
            if case == "other-volume":
                labels["com.docker.compose.volume"] = "other"
            volumes[project + "_data"] = {"CreatedAt": "2099-01-01T00:00:00Z" if case == "fresh"
                                           else "2020-01-01T00:00:00Z", "Labels": labels}
        result = subprocess.run([sys.executable, str(RUNNER), "--prune"],
                                env={**self.env, "DETACHED_VOLUMES": json.dumps(volumes)},
                                capture_output=True, text=True, timeout=5)
        self.assertEqual(result.returncode, 0, result.stderr)
        volume_list, = [call for call in self.calls() if call[:2] == ["volume", "ls"] and "dangling=true" in call]
        self.assertIn("dangling=true", volume_list)
        self.assertIn(f"label={OWNER_KEY}={OWNER}", volume_list)
        self.assertEqual([call for call in self.calls() if call[:2] == ["volume", "rm"]],
                         [["volume", "rm", "revue-e2e-chromium-01234567-000_data"]])

    def prune_test_stacks(self, stacks, **env):
        self.write_owner()
        projects = {case: f"revue-e2e-chromium-89abcdef-{index:03x}" for index, case in enumerate(stacks)}
        volumes = {f"{projects[case]}_data": {"CreatedAt": "2020-01-01T00:00:00Z", "Labels": {
            "com.docker.compose.project": "revue-e2e-chromium-ffffffff-fff" if case == "other-project"
            else projects[case],
            "com.docker.compose.volume": "data",
            OWNER_KEY: "another-owner" if case == "foreign" else OWNER}} for case in stacks}
        containers = {projects[case]: [{"Id": f"{case}-{index}", "Created": "2020-01-01T00:00:00Z",
                                        "State": {"Status": status, "FinishedAt": finished}}
                                       for index, (status, finished) in enumerate(states)]
                      for case, states in stacks.items()}
        result = subprocess.run([sys.executable, str(RUNNER), "--prune"],
                                env={**self.env, "STACK_VOLUMES": json.dumps(volumes),
                                     "STACK_CONTAINERS": json.dumps(containers), **env},
                                capture_output=True, text=True, timeout=5)
        removals = [call for call in self.calls() if call[:2] == ["compose", "--project-name"]]
        return result, projects, removals

    def test_prune_removes_only_owned_test_stacks_stopped_for_an_hour(self):
        now = datetime.datetime.now(datetime.timezone.utc)
        over_an_hour, under_an_hour = (f"{now - datetime.timedelta(minutes=minutes):%Y-%m-%dT%H:%M:%SZ}"
                                       for minutes in (61, 59))
        never = "0001-01-01T00:00:00Z"
        result, projects, removals = self.prune_test_stacks({
            "stopped": [("exited", over_an_hour), ("exited", over_an_hour)],
            "never-started": [("created", never)],
            "recently-stopped": [("exited", over_an_hour), ("exited", under_an_hour)],
            "running": [("exited", over_an_hour), ("running", never)],
            "volume-only": [],
            "foreign": [("exited", over_an_hour)],
            "other-project": [("exited", over_an_hour)],
        })
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(removals, [["compose", "--project-name", projects[case], "down", "--volumes", "--timeout", "0"]
                                    for case in ("stopped", "never-started")])
        volume_list, = [call for call in self.calls() if call[:2] == ["volume", "ls"] and "{{.Name}}" in call
                        and "dangling=true" not in call]
        self.assertIn(f"label={OWNER_KEY}={OWNER}", volume_list)

    def test_prune_reports_a_failed_stack_removal_and_still_removes_the_next(self):
        stopped = [("exited", "2020-01-01T00:00:00Z")]
        result, projects, removals = self.prune_test_stacks({"first": stopped, "second": stopped},
                                                            FAIL_COMMAND="compose --project-name")
        self.assertEqual(result.returncode, 1)
        self.assertEqual([removal[2] for removal in removals], [projects["first"], projects["second"]])
        for project in projects.values():
            self.assertIn(f"Unable to remove test stack {project}", result.stderr)

    def test_a_stack_removal_that_raises_is_reported_as_a_failure(self):
        runner = self.load_runner()
        stack = "revue-e2e-chromium-0123abcd-456"
        with patch.object(runner, "docker", side_effect=subprocess.TimeoutExpired("docker compose", 60)), \
                patch.object(sys, "stderr", new_callable=io.StringIO) as stderr:
            self.assertEqual(runner.remove_test_stack(stack, 60), 1)
        self.assertIn(f"Unable to remove test stack {stack}", stderr.getvalue())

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
        return self.cancel_e2e({**self.env, "TEST_SECONDS": "60", **extra_env})

    def test_interruption_cleans_local_run_and_excludes_pruner(self):
        self.assert_worker_cancellation()

    def test_interruption_removes_test_stacks_left_on_the_run_image_before_the_image(self):
        stack = "revue-e2e-chromium-0123abcd-456"
        self.assert_worker_cancellation(REFERENCING_CONTAINERS=f"{stack}\n{stack}\nrevue-preview-keep")
        calls = self.calls()
        test = next(call for call in calls if call[0] == "test")
        tag = test[1]
        self.assertEqual(calls[calls.index(test) + 1:], [
            ["ps", "--all", "--filter", f"ancestor={tag}", "--format", '{{.Label "com.docker.compose.project"}}'],
            ["compose", "--project-name", stack, "down", "--volumes", "--timeout", "0"],
            ["image", "rm", "--no-prune", tag],
        ])

    def test_a_failed_stack_removal_is_reported_and_the_next_stack_still_removed(self):
        stacks = ["revue-e2e-chromium-0123abcd-456", "revue-e2e-chromium-89abcdef-012"]
        stderr = self.assert_worker_cancellation(REFERENCING_CONTAINERS="\n".join(stacks),
                                                 FAIL_COMMAND="compose --project-name")
        removals = [call[2] for call in self.calls() if call[:2] == ["compose", "--project-name"]]
        self.assertEqual(removals, stacks)
        for stack in stacks:
            self.assertIn(f"Unable to remove test stack {stack}", stderr)

    def cancel_e2e(self, env, expected_calls=None, *, command=None, verify_worker_exit=False):
        process = subprocess.Popen(command or self.command, env=env, cwd=ROOT / "frontend",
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
            if verify_worker_exit:
                self.assertEqual(self.calls()[-2:], [
                    ["image", "rm", "--no-prune", before[-1][1]],
                    ["worker-stopped-at-removal", True],
                ])
            elif expected_calls is None:
                self.assertEqual(self.calls()[-1], ["image", "rm", "--no-prune", before[-1][1]])
            else:
                self.assertEqual(self.calls(), expected_calls)
            return stderr
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()
            process.stderr.close()


if __name__ == "__main__":
    unittest.main()
