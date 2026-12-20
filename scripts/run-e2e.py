#!/usr/bin/env python3
import contextlib
import datetime
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import uuid

from heavy_check import heavy_check_turn
from local_docker import (COMPOSE_PROJECT_LABEL, OWNER_LABEL, docker, docker_output, docker_time, image_lease,
                          owner_id, prune_leftover_stacks, prune_stopped_stacks, prune_unused_stack_images,
                          stack_from_containers, use_local_engine)
from process_control import defer_signals, exit_on_stop_signals, process_group

ROOT = Path(__file__).resolve().parents[1]
OWNED_TAG = re.compile(r"revue-e2e-app:run-[0-9a-f-]{36}")
TEST_STACK = r"revue-e2e-(?:chromium|firefox|webkit)-[0-9a-f]{8}-[0-9a-f]{3}"
TEST_STACK_NAME = re.compile(TEST_STACK)
TEST_DATA_VOLUME = re.compile(rf"({TEST_STACK})_data")
BUILD_TIMEOUT = 600
STACK_CLEANUP_TIMEOUT = 8
STOPPED_TEST_STACK_LIFETIME = datetime.timedelta(hours=1)
STOPPED_TEST_STACK_REMOVAL_TIMEOUT = 60
CLEANUP_ERRORS = (OSError, LookupError, RuntimeError, TypeError, ValueError, subprocess.SubprocessError)
INFORMATION_FLAGS = {"--list", "--help", "--version"}
SHORT_INFORMATION_FLAG = re.compile(r"^-[^-]*[hV]")
WORKERS_FLAG = re.compile(r"^(--workers\b|-[^-]*j)")
PLAYWRIGHT_PROBE = """
const { program } = require('playwright/lib/program');
const test = program.commands.find(command => command.name() === 'test');
// Reuse the pinned CLI parser. Replace the action so this never runs a test.
test.action((_, options) => {
    const { list, ui, uiHost, uiPort, workers = '1' } = options;
    console.log(workers);
    process.exitCode = list && !ui && !uiHost && !uiPort && !process.env.PWTEST_WATCH ? 0 : 1;
});
process.exitCode = 1;
program.parse(['test', ...process.argv.slice(1)], { from: 'user' });
"""


def prune():
    use_local_engine()
    try:
        with image_lease(fcntl.LOCK_EX | fcntl.LOCK_NB):
            owner = owner_id()
            now = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0)
            cutoff = now - datetime.timedelta(days=1)
            statuses = (cleanup_step(prune_stopped_test_stacks, owner, now),
                        cleanup_step(prune_idle_images, owner, cutoff), cleanup_step(prune_idle_volumes, owner, cutoff),
                        cleanup_step(prune_stopped_stacks, owner, now), cleanup_step(prune_leftover_stacks, owner, now),
                        cleanup_step(prune_unused_stack_images, owner, now), cleanup_step(prune_old_cache))
            return next((status for status in statuses if status), 0)
    except BlockingIOError:
        print("Revue E2E is active. Skipping Docker cleanup.")
        return 0


def cleanup_step(step, *args):
    try:
        return step(*args)
    except CLEANUP_ERRORS as error:
        print(f"Docker cleanup step {step.__name__} failed: {error}", file=sys.stderr, flush=True)
        return 1


def prune_idle_images(owner, cutoff):
    label = f"{OWNER_LABEL}={owner}"
    candidates = docker_output("image", "ls", "--filter", f"label={label}",
                               "--filter", "reference=revue-e2e-app:run-*", "--format", "{{.Repository}}:{{.Tag}}")
    status = 0
    for image in candidates.splitlines():
        if not OWNED_TAG.fullmatch(image):
            continue
        metadata = json.loads(docker_output("image", "inspect", "--format", "{{json .}}", image))
        created = docker_time(metadata["Created"])
        labels = metadata["Config"].get("Labels") or {}
        if labels.get(OWNER_LABEL) != owner or created is None or created >= cutoff or docker_output(
                "ps", "--all", "--quiet", "--filter", f"ancestor={image}"):
            continue
        print(f"Removing abandoned Revue E2E image {image}", flush=True)
        cleanup = docker("image", "rm", "--no-prune", image, timeout=30)
        status = status or cleanup.returncode
    return status


def owned_test_data_volumes(owner, *, dangling=False):
    only_dangling = ("--filter", "dangling=true") if dangling else ()
    candidates = docker_output("volume", "ls", *only_dangling, "--filter", f"label={OWNER_LABEL}={owner}",
                               "--format", "{{.Name}}")
    for volume in candidates.splitlines():
        match = TEST_DATA_VOLUME.fullmatch(volume)
        if not match:
            continue
        metadata = json.loads(docker_output("volume", "inspect", "--format", "{{json .}}", volume))
        labels = metadata.get("Labels") or {}
        if (labels.get(OWNER_LABEL) == owner and labels.get(COMPOSE_PROJECT_LABEL) == match[1]
                and labels.get("com.docker.compose.volume") == "data"):
            yield volume, match[1], metadata


def prune_stopped_test_stacks(owner, now):
    status = 0
    # Only a test stack's data volume carries the owner label (frontend/e2e/compose.yaml); its containers don't.
    for _volume, project, _metadata in owned_test_data_volumes(owner):
        containers = containers_in_stack(project)
        if not containers:
            continue
        stack = stack_from_containers(project, containers)
        if stack.running or now - stack.stopped_since < STOPPED_TEST_STACK_LIFETIME:
            continue
        print(f"Removing abandoned Revue E2E stack {project}, stopped since {stack.stopped_since:%Y-%m-%d %H:%M} UTC",
              flush=True)
        status = remove_test_stack(project, STOPPED_TEST_STACK_REMOVAL_TIMEOUT) or status
    return status


def containers_in_stack(project):
    ids = docker_output("ps", "--all", "--quiet", "--no-trunc", "--filter",
                        f"label={COMPOSE_PROJECT_LABEL}={project}").split()
    return json.loads(docker_output("container", "inspect", *ids)) if ids else []


def prune_idle_volumes(owner, cutoff):
    status = 0
    for volume, _project, metadata in owned_test_data_volumes(owner, dangling=True):
        try:
            created = datetime.datetime.fromisoformat(metadata["CreatedAt"].replace("Z", "+00:00"))
        except (KeyError, AttributeError, ValueError):
            continue
        if created.tzinfo is None or created >= cutoff:
            continue
        print(f"Removing abandoned Revue E2E volume {volume}", flush=True)
        cleanup = docker("volume", "rm", volume, timeout=30)
        status = status or cleanup.returncode
    return status


def prune_old_cache():
    containers = docker_output("ps", "--format", "{{.Names}}").splitlines()
    if any(name.startswith(("revue-e2e-", "revue-sonar-", "testcontainers-ryuk-")) for name in containers):
        print("Docker tests or analysis are active. Skipping build cache cleanup.")
        return 0
    statuses = docker_output("buildx", "history", "ls", "--builder", "default", "--format", "{{.Status}}")
    if any(status in {"Running", "Started", "Active"} for status in statuses.splitlines()):
        print("A Docker build is active. Skipping build cache cleanup.")
        return 0
    # BuildKit applies the target to private cache. Buildx reports private and shared bytes separately.
    return docker("buildx", "prune", "--builder", "default", "--force",
                  "--filter", "until=24h", "--filter", "type!=exec.cachemount",
                  "--max-used-space", "20GiB", "--reserved-space", "12GiB", timeout=240).returncode


def wait(command, *, timeout=None, **options):
    with process_group(command, grace_seconds=10, **options) as process:
        status = process.wait(timeout=timeout)
    return status if status >= 0 else 128 - status


def build(image):
    try:
        return wait(("docker", "buildx", "build", "--load", "--progress=plain", "--label",
                     f"{OWNER_LABEL}={owner_id()}", "--tag", image, "."), cwd=ROOT, timeout=BUILD_TIMEOUT)
    except subprocess.TimeoutExpired:
        print(f"Temporary Revue E2E image build timed out after {BUILD_TIMEOUT} seconds.", file=sys.stderr)
        return 124


def remove_run_image(image, built):
    try:
        if not built and not docker_output("image", "ls", "--filter", f"reference={image}", "--quiet", timeout=8):
            return 0
        with contextlib.suppress(OSError):
            print(f"Removing temporary Revue E2E image {image}", flush=True)
        cleanup = docker("image", "rm", "--no-prune", image, capture_output=True, timeout=8)
        with contextlib.suppress(OSError):
            print(cleanup.stderr, end="", file=sys.stderr, flush=True)
            print(cleanup.stdout, end="", flush=True)
        return cleanup.returncode
    except (OSError, subprocess.SubprocessError) as error:
        report_cleanup_problem(f"Unable to clean up {image}: {error}")
        return 1


def run_tests(command, image, **environment):
    return wait(command, stop_signal=signal.SIGINT,
                env={**os.environ, "REVUE_APP_IMAGE": image, "REVUE_E2E_RUN_IMAGE": image,
                     "REVUE_E2E_OWNER": owner_id(), **environment})


def run_tests_on_prebuilt_image(command, image):
    with image_lease(fcntl.LOCK_SH):
        if not is_playwright_test(command):
            return run_tests(command, image)
        try:
            return run_tests(command, image, REVUE_E2E_RUNNER_REMOVES_STACKS="1")
        finally:
            with defer_signals():
                remove_stacks_left_on(image)


def report_cleanup_problem(message):
    with contextlib.suppress(OSError):
        print(message, file=sys.stderr, flush=True)


def remove_stacks_left_on(image):
    try:
        projects = docker_output("ps", "--all", "--filter", f"ancestor={image}", "--format",
                                 '{{.Label "com.docker.compose.project"}}', timeout=STACK_CLEANUP_TIMEOUT).split()
    except CLEANUP_ERRORS as error:
        report_cleanup_problem(f"Unable to look for test stacks on {image}: {error}")
        return
    for project in sorted(set(filter(TEST_STACK_NAME.fullmatch, projects))):
        with contextlib.suppress(OSError):
            print(f"Removing test stack {project}", flush=True)
        remove_test_stack(project, STACK_CLEANUP_TIMEOUT)


def remove_test_stack(project, timeout):
    try:
        removal = docker("compose", "--project-name", project, "down", "--volumes", "--timeout", "0",
                         capture_output=True, timeout=timeout)
    except CLEANUP_ERRORS as error:
        report_cleanup_problem(f"Unable to remove test stack {project}: {error}")
        return 1
    if removal.returncode != 0:
        report_cleanup_problem(f"Unable to remove test stack {project}: {removal.stderr.strip()}")
    return removal.returncode


def run(command):
    with image_lease(fcntl.LOCK_SH):
        image = f"revue-e2e-app:run-{uuid.uuid4()}"
        status = 1
        built = False
        tests_finished = False
        try:
            print(f"Building temporary Revue E2E image {image}", flush=True)
            status = build(image)
            if status == 0:
                built = True
                status = run_tests(command, image)
                tests_finished = True
        finally:
            with defer_signals():
                if built and not tests_finished:
                    remove_stacks_left_on(image)
                cleanup_status = remove_run_image(image, built)
        return status or cleanup_status


def is_playwright_test(command):
    return Path(command[0]).name == "playwright" and command[1:2] == ["test"]


def playwright_test_options(command):
    return command[2:] if is_playwright_test(command) else []


def probe_playwright(options):
    try:
        return subprocess.run(("node", "-e", PLAYWRIGHT_PROBE, "--", *options), cwd=ROOT / "frontend",
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, timeout=10)
    except (OSError, subprocess.TimeoutExpired):
        return None


def information_only(command):
    options = playwright_test_options(command)
    if not any(option in INFORMATION_FLAGS or SHORT_INFORMATION_FLAG.match(option) for option in options):
        return False
    probe = probe_playwright(options)
    return probe is not None and probe.returncode == 0


def uses_several_workers(command):
    options = playwright_test_options(command)
    if not any(WORKERS_FLAG.match(option) for option in options):
        return False
    probe = probe_playwright(options)
    return probe is None or probe.stdout.strip() not in ("", "1")


def browser_test_turn(command):
    """Each browser worker runs its own app and database, so only a run with several of them waits for its turn."""
    return heavy_check_turn() if uses_several_workers(command) else contextlib.nullcontext()


def checked_prebuilt_image():
    image = os.environ.get("REVUE_APP_IMAGE")
    if not image or os.environ.get("GITHUB_ACTIONS") == "true":
        return image
    if image == os.environ.get("REVUE_E2E_RUN_IMAGE") and OWNED_TAG.fullmatch(image):
        return image
    raise SystemExit("Unset REVUE_APP_IMAGE for local browser tests. The Revue runner builds and removes its own image.")


def main(command):
    if command == ["--prune"]:
        return prune()
    if command == ["--check-prebuilt-image"]:
        checked_prebuilt_image()
        return 0
    if not command:
        raise SystemExit("Usage: run-e2e.py COMMAND [ARG ...] or run-e2e.py --prune")
    if shutil.which(command[0]) is None:
        print(f"E2E command not found: {command[0]}", file=sys.stderr)
        return 127
    if information_only(command):
        os.execvp(command[0], command)
    image = checked_prebuilt_image()
    if image and image == os.environ.get("REVUE_E2E_RUN_IMAGE"):
        # The outer runner must stop this process group before releasing the image.
        os.execvp(command[0], command)
    exit_on_stop_signals()
    with browser_test_turn(command):
        if image:
            return run_tests_on_prebuilt_image(command, image)
        return run(command)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
