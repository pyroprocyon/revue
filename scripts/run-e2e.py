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
OWNED_TAG = re.compile(r"revue-e2e-app:run-[0-9a-f-]{36}")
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


def owner_label():
    path = CACHE / "e2e-image-owner"
    if not path.exists():
        with tempfile.NamedTemporaryFile(mode="w", dir=CACHE) as candidate:
            candidate.write(uuid.uuid4().hex)
            candidate.flush()
            with contextlib.suppress(FileExistsError):
                os.link(candidate.name, path)
    owner = uuid.UUID(hex=path.read_text().strip()).hex
    return f"com.revuetayo.e2e.owner={owner}"


def docker_output(*args, timeout=30):
    return docker(*args, capture_output=True, check=True, timeout=timeout).stdout.strip()


def prune():
    os.environ.pop("DOCKER_HOST", None)
    os.environ["DOCKER_CONTEXT"] = "default"
    try:
        with image_lease(fcntl.LOCK_EX | fcntl.LOCK_NB):
            image_status = prune_idle_images()
            cache_status = prune_old_cache()
            return image_status or cache_status
    except BlockingIOError:
        print("Revue E2E is using a temporary image. Skipping image cleanup.")
        return 0


def prune_idle_images():
    label = owner_label()
    key, value = label.split("=", 1)
    cutoff = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0) - datetime.timedelta(days=1)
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
        if labels.get(key) != value or created >= cutoff or docker_output(
                "ps", "--all", "--quiet", "--filter", f"ancestor={image}"):
            continue
        print(f"Removing abandoned Revue E2E image {image}", flush=True)
        cleanup = docker("image", "rm", "--no-prune", image, timeout=30)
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
    return docker("buildx", "prune", "--builder", "default", "--force",
                  "--filter", "until=24h", "--filter", "type!=exec.cachemount",
                  "--max-used-space", "20GB", "--reserved-space", "12GB", timeout=240).returncode


def wait(command, *, timeout=None, **options):
    with process_group(command, grace_seconds=10, **options) as process:
        status = process.wait(timeout=timeout)
    return status if status >= 0 else 128 - status


def build(image):
    try:
        return wait(("docker", "buildx", "build", "--load", "--progress=plain", "--label",
                     owner_label(), "--tag", image, "."), cwd=ROOT, timeout=BUILD_TIMEOUT)
    except subprocess.TimeoutExpired:
        print(f"Temporary Revue E2E image build timed out after {BUILD_TIMEOUT} seconds.", file=sys.stderr)
        return 124


def remove_run_image(image, built):
    try:
        if not built and not docker_output("image", "ls", "--filter", f"reference={image}", "--quiet", timeout=8):
            return 0
        print(f"Removing temporary Revue E2E image {image}", flush=True)
        return docker("image", "rm", "--no-prune", image, timeout=8).returncode
    except (OSError, subprocess.SubprocessError) as error:
        print(f"Unable to clean up {image}: {error}", file=sys.stderr)
        return 1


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
                status = wait(command, stop_signal=signal.SIGINT, env={**os.environ, "REVUE_APP_IMAGE": image})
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


def main(command):
    if command == ["--prune"]:
        return prune()
    if not command:
        raise SystemExit("Usage: run-e2e.py COMMAND [ARG ...] or run-e2e.py --prune")
    if shutil.which(command[0]) is None:
        print(f"E2E command not found: {command[0]}", file=sys.stderr)
        return 127
    if information_only(command):
        os.execvp(command[0], command)
    signal.signal(signal.SIGTERM, stop_on_signal)
    signal.signal(signal.SIGINT, stop_on_signal)
    if os.environ.get("REVUE_APP_IMAGE"):
        with image_lease(fcntl.LOCK_SH):
            return wait(command, stop_signal=signal.SIGINT)
    return run(command)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
