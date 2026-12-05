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
import tempfile
import uuid

from process_control import defer_signals, process_group

ROOT = Path(__file__).resolve().parents[1]
CACHE = Path.home() / ".cache/revue"
OWNER_LABEL = "com.revuetayo.e2e.owner"
OWNED_TAG = re.compile(r"revue-e2e-app:run-[0-9a-f-]{36}")
TEST_DATA_VOLUME = re.compile(r"(revue-e2e-(?:chromium|firefox|webkit)-[0-9a-f]{8}-[0-9a-f]{3})_data")
BUILD_TIMEOUT = 600
INFORMATION_FLAGS = {"--list", "--help", "--version"}
SHORT_INFORMATION_FLAG = re.compile(r"^-[^-]*[hV]")
PLAYWRIGHT_INFORMATION_PROBE = """
const { program } = require('playwright/lib/program');
const test = program.commands.find(command => command.name() === 'test');
// Reuse the pinned CLI parser. Replace the action so this never runs a test.
test.action((_, options) => {
    const { list, ui, uiHost, uiPort } = options;
    process.exitCode = list && !ui && !uiHost && !uiPort && !process.env.PWTEST_WATCH ? 0 : 1;
});
process.exitCode = 1;
program.parse(['test', ...process.argv.slice(1)], { from: 'user' });
"""


@contextlib.contextmanager
def image_lease(mode):
    CACHE.mkdir(parents=True, exist_ok=True)
    with (CACHE / "e2e-images.lock").open("a") as lock:
        fcntl.flock(lock, mode)
        yield


def docker(*args, **options):
    return subprocess.run(("docker", *args), **options, text=True)


def owner_id():
    path = CACHE / "e2e-image-owner"
    if not path.exists():
        with tempfile.NamedTemporaryFile(mode="w", dir=CACHE) as candidate:
            candidate.write(uuid.uuid4().hex)
            candidate.flush()
            with contextlib.suppress(FileExistsError):
                os.link(candidate.name, path)
    return uuid.UUID(hex=path.read_text().strip()).hex


def docker_output(*args, timeout=30):
    return docker(*args, capture_output=True, check=True, timeout=timeout).stdout.strip()


def prune():
    os.environ.pop("DOCKER_HOST", None)
    os.environ["DOCKER_CONTEXT"] = "default"
    try:
        with image_lease(fcntl.LOCK_EX | fcntl.LOCK_NB):
            owner = owner_id()
            cutoff = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0) - datetime.timedelta(days=1)
            image_status = prune_idle_images(owner, cutoff)
            volume_status = prune_idle_volumes(owner, cutoff)
            cache_status = prune_old_cache()
            return image_status or volume_status or cache_status
    except BlockingIOError:
        print("Revue E2E is active. Skipping Docker cleanup.")
        return 0


def prune_idle_images(owner, cutoff):
    label = f"{OWNER_LABEL}={owner}"
    candidates = docker_output("image", "ls", "--filter", f"label={label}",
                               "--filter", "reference=revue-e2e-app:run-*", "--format", "{{.Repository}}:{{.Tag}}")
    status = 0
    for image in candidates.splitlines():
        if not OWNED_TAG.fullmatch(image):
            continue
        metadata = json.loads(docker_output("image", "inspect", "--format", "{{json .}}", image))
        timestamp = re.sub(r"\.\d+", "", metadata["Created"]).replace("Z", "+00:00")
        created = datetime.datetime.fromisoformat(timestamp)
        labels = metadata["Config"].get("Labels") or {}
        if labels.get(OWNER_LABEL) != owner or created >= cutoff or docker_output(
                "ps", "--all", "--quiet", "--filter", f"ancestor={image}"):
            continue
        print(f"Removing abandoned Revue E2E image {image}", flush=True)
        cleanup = docker("image", "rm", "--no-prune", image, timeout=30)
        status = status or cleanup.returncode
    return status


def prune_idle_volumes(owner, cutoff):
    label = f"{OWNER_LABEL}={owner}"
    candidates = docker_output("volume", "ls", "--filter", "dangling=true", "--filter", f"label={label}",
                               "--format", "{{.Name}}")
    status = 0
    for volume in candidates.splitlines():
        match = TEST_DATA_VOLUME.fullmatch(volume)
        if not match:
            continue
        metadata = json.loads(docker_output("volume", "inspect", "--format", "{{json .}}", volume))
        labels = metadata.get("Labels") or {}
        if (labels.get(OWNER_LABEL) != owner or labels.get("com.docker.compose.project") != match[1]
                or labels.get("com.docker.compose.volume") != "data"):
            continue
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
        with contextlib.suppress(BrokenPipeError):
            print(f"Removing temporary Revue E2E image {image}", flush=True)
        cleanup = docker("image", "rm", "--no-prune", image, capture_output=True, timeout=8)
        with contextlib.suppress(BrokenPipeError):
            print(cleanup.stderr, end="", file=sys.stderr, flush=True)
            print(cleanup.stdout, end="", flush=True)
        return cleanup.returncode
    except (OSError, subprocess.SubprocessError) as error:
        print(f"Unable to clean up {image}: {error}", file=sys.stderr)
        return 1


def run_tests(command, image):
    return wait(command, stop_signal=signal.SIGINT,
                env={**os.environ, "REVUE_APP_IMAGE": image, "REVUE_E2E_RUN_IMAGE": image,
                     "REVUE_E2E_OWNER": owner_id()})


def run(command):
    with image_lease(fcntl.LOCK_SH):
        image = f"revue-e2e-app:run-{uuid.uuid4()}"
        status = 1
        built = False
        try:
            print(f"Building temporary Revue E2E image {image}", flush=True)
            status = build(image)
            if status == 0:
                built = True
                status = run_tests(command, image)
        finally:
            with defer_signals():
                cleanup_status = remove_run_image(image, built)
        return status or cleanup_status


def stop_on_signal(signum, _frame):
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    raise SystemExit(128 + signum)


def information_only(command):
    if Path(command[0]).name != "playwright" or command[1:2] != ["test"]:
        return False
    options = command[2:]
    if not any(option in INFORMATION_FLAGS or SHORT_INFORMATION_FLAG.match(option) for option in options):
        return False
    try:
        probe = subprocess.run(("node", "-e", PLAYWRIGHT_INFORMATION_PROBE, "--", *options),
                               cwd=ROOT / "frontend", stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
    except (OSError, subprocess.TimeoutExpired):
        return False
    return probe.returncode == 0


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
    signal.signal(signal.SIGTERM, stop_on_signal)
    signal.signal(signal.SIGINT, stop_on_signal)
    if image:
        with image_lease(fcntl.LOCK_SH):
            return run_tests(command, image)
    return run(command)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
