import contextlib
from dataclasses import dataclass
import datetime
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import uuid

CACHE = Path.home() / ".cache/revue"
STACK_STATE = Path.home() / ".local/share/revue-stacks"
OWNER_LABEL = "com.revuetayo.e2e.owner"
STACK_LABEL = "com.revuetayo.temporary-stack"
COMPOSE_PROJECT_LABEL = "com.docker.compose.project"
PHONE_CA_VOLUME = "revue-preview-caddy-data"
STACK_NAME = re.compile(r"[a-z0-9][a-z0-9_-]{0,62}")
STOPPED_STATES = {"created", "exited", "dead"}
STOPPED_STACK_LIFETIME = datetime.timedelta(days=3)


@dataclass(frozen=True)
class Stack:
    name: str
    running: bool
    stopped_since: datetime.datetime
    containers: tuple


def use_local_engine():
    os.environ.pop("DOCKER_HOST", None)
    os.environ["DOCKER_CONTEXT"] = "default"


@contextlib.contextmanager
def image_lease(mode):
    CACHE.mkdir(parents=True, exist_ok=True)
    with (CACHE / "e2e-images.lock").open("a") as lock:
        fcntl.flock(lock, mode)
        yield


def docker(*args, **options):
    return subprocess.run(("docker", *args), **options, text=True)


def docker_output(*args, timeout=30):
    return docker(*args, capture_output=True, check=True, timeout=timeout).stdout.strip()


def owner_id():
    path = CACHE / "e2e-image-owner"
    if not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(mode="w", dir=CACHE) as candidate:
            candidate.write(uuid.uuid4().hex)
            candidate.flush()
            with contextlib.suppress(FileExistsError):
                os.link(candidate.name, path)
    return uuid.UUID(hex=path.read_text().strip()).hex


def docker_time(value):
    # Docker reports FinishedAt as year 1 for a container that never started.
    if not value or value.startswith("0001-01-01"):
        return None
    return datetime.datetime.fromisoformat(re.sub(r"\.\d+", "", value).replace("Z", "+00:00"))


def owned_filters(owner, stack=None):
    return ("--filter", f"label={OWNER_LABEL}={owner}",
            "--filter", f"label={STACK_LABEL}={stack}" if stack else f"label={STACK_LABEL}")


def stacks(owner):
    ids = docker_output("ps", "--all", "--quiet", "--no-trunc", *owned_filters(owner)).split()
    if not ids:
        return {}
    inspected = docker("container", "inspect", *ids, capture_output=True, timeout=30)
    if inspected.returncode != 0:
        return {}
    members = {}
    for container in json.loads(inspected.stdout):
        labels = container["Config"].get("Labels") or {}
        name = labels.get(STACK_LABEL, "")
        if (labels.get(OWNER_LABEL) == owner and labels.get(COMPOSE_PROJECT_LABEL) == name
                and STACK_NAME.fullmatch(name)):
            members.setdefault(name, []).append(container)
    return {name: Stack(name=name,
                        running=any(container["State"]["Status"] not in STOPPED_STATES for container in containers),
                        stopped_since=max(docker_time(container["State"].get("FinishedAt"))
                                          or docker_time(container["Created"]) for container in containers),
                        containers=tuple(container["Id"] for container in containers))
            for name, containers in members.items()}


def remove_images(images):
    status = 0
    for image in json.loads(docker_output("image", "inspect", *images)):
        removal = docker("image", "rm", "--no-prune", *(image.get("RepoTags") or [image["Id"]]), timeout=60)
        status = status or removal.returncode
    return status


def remove_stack(name, owner, containers, *, force=False):
    if not STACK_NAME.fullmatch(name):
        raise ValueError(f"Not a Revue stack name: {name!r}")
    statuses = []
    if containers:
        statuses.append(docker("rm", "--volumes", *(["--force"] if force else []), *containers,
                               timeout=120).returncode)
    volumes = [volume for volume in docker_output("volume", "ls", "--quiet", *owned_filters(owner, name)).split()
               if volume != PHONE_CA_VOLUME]
    if volumes:
        statuses.append(docker("volume", "rm", *volumes, timeout=60).returncode)
    networks = docker_output("network", "ls", "--quiet", *owned_filters(owner, name)).split()
    if networks:
        statuses.append(docker("network", "rm", *networks, timeout=60).returncode)
    images = sorted(set(docker_output("image", "ls", "--quiet", "--no-trunc", *owned_filters(owner, name)).split()))
    if images:
        statuses.append(remove_images(images))
    status = next((status for status in statuses if status), 0)
    if status == 0:
        shutil.rmtree(STACK_STATE / name, ignore_errors=True)
    return status


def prune_stopped_stacks(owner, now):
    status = 0
    for stack in sorted(stacks(owner).values(), key=lambda stack: stack.name):
        if stack.running or now - stack.stopped_since < STOPPED_STACK_LIFETIME:
            continue
        print(f"Removing Revue stack {stack.name}, stopped since {stack.stopped_since:%Y-%m-%d %H:%M} UTC",
              flush=True)
        status = remove_stack(stack.name, owner, stack.containers) or status
    return status


def prune_unused_stack_images(owner, now):
    status = 0
    for image in sorted(set(docker_output("image", "ls", "--quiet", "--no-trunc", *owned_filters(owner)).split())):
        metadata = json.loads(docker_output("image", "inspect", "--format", "{{json .}}", image))
        labels = metadata["Config"].get("Labels") or {}
        created = docker_time(metadata["Created"])
        if (labels.get(OWNER_LABEL) != owner or created is None or now - created < STOPPED_STACK_LIFETIME
                or docker_output("ps", "--all", "--quiet", "--filter", f"ancestor={image}")):
            continue
        print(f"Removing unused Revue stack image {', '.join(metadata.get('RepoTags') or [image])}", flush=True)
        status = remove_images([image]) or status
    return status
