#!/usr/bin/env python3
import argparse
import contextlib
import fcntl
import http.cookiejar
from http import HTTPStatus
import ipaddress
import json
from pathlib import Path
import re
import secrets
import signal
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

from local_docker import (CACHE, COMPOSE_PROJECT_LABEL, OWNER_LABEL, PHONE_CA_VOLUME, STACK_LABEL, STACK_STATE,
                          STOPPED_STACK_LIFETIME, docker, docker_output, forget_leftover, image_lease, leftover_stacks,
                          owned_filters, owner_id, remove_stack, stack_names, stacks, use_local_engine)

ROOT = Path(__file__).resolve().parents[1]
BASE_COMPOSE = ROOT / "frontend/e2e/compose.yaml"
PREVIEW_NAME = re.compile(r"[a-z0-9][a-z0-9-]{2,30}")
PROJECT_PREFIX = "revue-preview-"
CADDY_IMAGE = "caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0"
PHONE_PORT = 8443
INBOX_PORT = 8025
BUILD_TIMEOUT = 600
READY_TIMEOUT = 120
STACK_LABELS = "    labels: *stack-labels"
CLEANUP_HELPER = Path.home() / ".local/lib/revue-e2e"
CLEANUP_HELPER_FILES = ("run-e2e.py", "heavy_check.py", "local_docker.py", "process_control.py")
# Docker Desktop picks published ports in a range that overlaps the one WSL gives outgoing connections, and it reports
# a port even when that port was already taken in WSL, so nothing answers there (frontend/e2e/fixtures.ts records the
# ports seen). Outgoing connections never take a port below 32768.
DESKTOP_PORTS = range(20000, 32768)
FREE_PORT_TRIES = 20


def preview_name(value):
    if not PREVIEW_NAME.fullmatch(value):
        raise argparse.ArgumentTypeError(
            "use 3-31 lowercase letters, digits or hyphens, starting with a letter or digit")
    return value


def host_port(value):
    port = int(value)
    if not 1024 <= port <= 65535:
        raise argparse.ArgumentTypeError("use a port from 1024 to 65535")
    return port


def lan_address(value):
    return str(ipaddress.IPv4Address(value))


def yaml_string(value):
    return json.dumps(str(value))


def overlay(project, image, owner, *, inbox_port, port=None, phone=None, caddyfile=None):
    labels = (f"      {OWNER_LABEL}: {yaml_string(owner)}\n"
              f"      {STACK_LABEL}: {yaml_string(project)}\n")
    lines = [f"name: {yaml_string(project)}", "services:",
             "  db:", "    labels: &stack-labels", labels.rstrip("\n"),
             "  app-role:", STACK_LABELS,
             "  publisher:", f"    image: {yaml_string(image)}", STACK_LABELS,
             "  inbox:", STACK_LABELS, "    ports:", f"      - {yaml_string(f'127.0.0.1:{inbox_port}:{INBOX_PORT}')}",
             "  app:", f"    image: {yaml_string(image)}", STACK_LABELS]
    if phone:
        lines += ["    environment:", "      SERVER_FORWARD_HEADERS_STRATEGY: framework"]
    if port:
        lines += ["    ports: !override", f"      - {yaml_string(f'127.0.0.1:{port}:8080')}"]
    if phone:
        lines += ["  https:", f"    image: {yaml_string(CADDY_IMAGE)}", STACK_LABELS,
                  "    depends_on:", "      app:", "        condition: service_started",
                  "    ports:", f"      - {yaml_string(f'{phone}:{PHONE_PORT}:{PHONE_PORT}')}",
                  "    volumes:", f"      - {yaml_string(f'{caddyfile}:/etc/caddy/Caddyfile:ro')}",
                  "      - caddy-data:/data", "      - caddy-config:/config"]
    lines += ["volumes:", "  data:", STACK_LABELS]
    if phone:
        lines += ["  caddy-config:", STACK_LABELS,
                  "  caddy-data:", "    external: true", f"    name: {PHONE_CA_VOLUME}"]
    lines += ["networks:", "  default:", STACK_LABELS]
    return "\n".join(lines) + "\n"


def caddyfile(phone):
    return (f"{{\n\tauto_https disable_redirects\n\tskip_install_trust\n\tdefault_sni {phone}\n"
            f"\tservers {{\n\t\tprotocols h1 h2\n\t}}\n}}\n\n"
            f"https://{phone}:{PHONE_PORT} {{\n\ttls internal\n\treverse_proxy app:8080\n}}\n")


def write_private(path, text):
    path.touch(mode=0o600, exist_ok=True)
    path.chmod(0o600)
    path.write_text(text)


def read_settings(path):
    if not path.exists():
        write_private(path, f"REVUE_E2E_DB_PASSWORD={secrets.token_urlsafe(32)}\n"
                            f"REVUE_E2E_PILOT_INVITE_CODE={secrets.token_urlsafe(16)}\n")
    entries = (line.partition("=") for line in path.read_text().splitlines())
    return {key: value for key, separator, value in entries if separator}


def compose(project, state, *args, **options):
    return docker("compose", "--project-name", project, "--env-file", str(state / ".env"),
                  "--file", str(BASE_COMPOSE), "--file", str(state / "compose.yaml"), *args, cwd=ROOT, **options)


def image_id(image):
    found = docker("image", "inspect", "--format", "{{.Id}}", image, capture_output=True, timeout=30)
    return found.stdout.strip() if found.returncode == 0 else None


def wait_until_ready(opener, origin):
    deadline = time.monotonic() + READY_TIMEOUT
    while True:
        try:
            with opener.open(f"{origin}/api/v1/auth/csrf", timeout=5) as response:
                return json.load(response)
        except OSError:
            if time.monotonic() > deadline:
                raise SystemExit(f"The preview at {origin} did not answer within {READY_TIMEOUT} seconds.")
            time.sleep(2)


def csrf_headers(opener, origin):
    token = wait_until_ready(opener, origin)
    return {token["headerName"]: token["token"]}


def post_form(opener, origin, path, form, headers):
    request = urllib.request.Request(origin + path, data=urllib.parse.urlencode(form).encode(), headers=headers)
    opener.open(request, timeout=30).close()


def ensure_learner(origin, username, password, invite_code):
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    credentials = {"username": username, "password": password}
    try:
        post_form(opener, origin, "/api/v1/auth/login", credentials, csrf_headers(opener, origin))
        return
    except urllib.error.HTTPError as error:
        if error.code != HTTPStatus.UNAUTHORIZED:
            raise
    headers = csrf_headers(opener, origin)
    post_form(opener, origin, "/api/v1/auth/invite", {"code": invite_code}, headers)
    post_form(opener, origin, "/api/v1/auth/register", credentials, headers)


def learner_password(path):
    if not path.exists():
        write_private(path, secrets.token_urlsafe(12) + "\n")
    return path.read_text().strip()


def published_address(project, state, service, port):
    found = compose(project, state, "port", service, str(port), capture_output=True, timeout=30)
    return found.stdout.strip() if found.returncode == 0 else ""


def port_is_free(port):
    with socket.socket() as probe:
        try:
            probe.bind(("127.0.0.1", port))
        except OSError:
            return False
    return True


def loopback_origin(project, state, service, port):
    address = published_address(project, state, service, port)
    host, _, published_port = address.rpartition(":")
    if host != "127.0.0.1" or not published_port.isdigit():
        raise SystemExit(f"The preview {service} must publish only on 127.0.0.1, not {address or 'nothing'}.")
    return f"http://127.0.0.1:{published_port}"


def desktop_port(project, state, requested=None, *, service="app", container_port=8080, taken=()):
    if requested:
        return requested
    running = published_address(project, state, service, container_port).rpartition(":")[2]
    if running.isdigit() and int(running) in DESKTOP_PORTS and int(running) not in taken:
        return int(running)
    for _ in range(FREE_PORT_TRIES):
        port = secrets.choice(DESKTOP_PORTS)
        if port not in taken and port_is_free(port):
            return port
    raise SystemExit(f"No free loopback port from {DESKTOP_PORTS.start} to {DESKTOP_PORTS.stop - 1}. "
                     "Pass one with --port.")


def phone_port_holders(project, phone):
    bindings = (f"{phone}:{PHONE_PORT}->", f"0.0.0.0:{PHONE_PORT}->", f"[::]:{PHONE_PORT}->", f":::{PHONE_PORT}->")
    rows = docker_output("ps", "--format", f'{{{{.Label "{COMPOSE_PROJECT_LABEL}"}}}}\t{{{{.Names}}}}\t{{{{.Ports}}}}')
    holders = []
    for row in rows.splitlines():
        holder_project, _, rest = row.partition("\t")
        name, _, ports = rest.partition("\t")
        if holder_project != project and any(published.startswith(bindings) for published in ports.split(", ")):
            holders.append(name)
    return holders


def cleanup_helper_is_current():
    return all((CLEANUP_HELPER / name).is_file()
               and (CLEANUP_HELPER / name).read_bytes() == (ROOT / "scripts" / name).read_bytes()
               for name in CLEANUP_HELPER_FILES)


def cleanup_note():
    if cleanup_helper_is_current():
        return f"Hourly cleanup removes it {STOPPED_STACK_LIFETIME.days} days after it stops."
    return (f"The hourly cleanup copy in {CLEANUP_HELPER} doesn't match this checkout, so it may miss this preview. "
            "Run `make install-cleanup-helper` from an up-to-date main checkout.")


def launch(name, project, owner, port, phone):
    image = f"revue-preview:{name}"
    state = STACK_STATE / project
    state.mkdir(mode=0o700, parents=True, exist_ok=True)
    settings = read_settings(state / ".env")
    port = desktop_port(project, state, port)
    inbox_port = desktop_port(project, state, service="inbox", container_port=INBOX_PORT, taken=(port,))
    if phone:
        write_private(state / "Caddyfile", caddyfile(phone))
        if docker("volume", "inspect", PHONE_CA_VOLUME, capture_output=True, timeout=30).returncode != 0:
            docker_output("volume", "create", PHONE_CA_VOLUME)
            print(f"Created a new phone CA in {PHONE_CA_VOLUME}. Install its root certificate on the phone.")
    write_private(state / "compose.yaml", overlay(project, image, owner, inbox_port=inbox_port, port=port,
                                                  phone=phone, caddyfile=state / "Caddyfile"))
    previous = image_id(image)
    print(f"Building {image} from {ROOT}", flush=True)
    build = docker("buildx", "build", "--load", "--label", f"{OWNER_LABEL}={owner}",
                   "--label", f"{STACK_LABEL}={project}", "--tag", image, ".", cwd=ROOT, timeout=BUILD_TIMEOUT)
    if build.returncode != 0:
        raise SystemExit(build.returncode)
    started = compose(project, state, "up", "--no-build", "--detach", "--wait", "--wait-timeout",
                      str(READY_TIMEOUT), timeout=READY_TIMEOUT + 60)
    if started.returncode != 0:
        raise SystemExit(started.returncode)
    if previous and previous != image_id(image):
        docker("image", "rm", "--no-prune", previous, capture_output=True, timeout=60)
    origin = loopback_origin(project, state, "app", 8080)
    inbox = loopback_origin(project, state, "inbox", INBOX_PORT)
    if phone and published_address(project, state, "https", PHONE_PORT) != f"{phone}:{PHONE_PORT}":
        raise SystemExit(f"Docker didn't publish {phone}:{PHONE_PORT} for the phone. Another container may hold it.")
    password = learner_password(state / "learner-password")
    try:
        ensure_learner(origin, name, password, settings["REVUE_E2E_PILOT_INVITE_CODE"])
    except urllib.error.HTTPError as error:
        if error.code == HTTPStatus.TOO_MANY_REQUESTS:
            raise SystemExit(
                "The preview is limiting sign-in attempts. Wait a minute, then run start again.") from error
        if error.code == HTTPStatus.CONFLICT:
            raise SystemExit(
                f"{name} can't sign in or sign up. Revue may reserve that username, so a new preview needs another "
                "name. In an older preview, its password changed or its account waits for deletion: "
                f"`scripts/preview.py stop {name}` resets the preview and its database.") from error
        raise SystemExit(f"Signing in or signing up {name} failed with HTTP {error.code}. "
                         f"`scripts/preview.py stop {name}` resets the preview and its database.") from error
    return origin, inbox


def discard(project, owner):
    with contextlib.suppress(OSError):
        print(f"Removing the unfinished preview {project}.", file=sys.stderr, flush=True)
    try:
        leftover = stacks(owner).get(project)
        remove_stack(project, owner, leftover.containers if leftover else (), force=True)
    except (OSError, RuntimeError, subprocess.SubprocessError) as error:
        with contextlib.suppress(OSError):
            print(f"Couldn't remove {project}: {error}", file=sys.stderr)


@contextlib.contextmanager
def preview_lock(name):
    locks = CACHE / "previews"
    locks.mkdir(parents=True, exist_ok=True)
    with (locks / f"{name}.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def stop_on_signal(signum, _frame):
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    signal.signal(signal.SIGHUP, signal.SIG_IGN)
    raise SystemExit(128 + signum)


def start(name, port, phone):
    project = PROJECT_PREFIX + name
    with preview_lock(name), image_lease(fcntl.LOCK_SH):
        owner = owner_id()
        forget_leftover(project)
        holders = phone_port_holders(project, phone) if phone else []
        if holders:
            raise SystemExit(f"Port {PHONE_PORT} on {phone} is in use by {', '.join(holders)}. Stop that first.")
        fresh = project not in stacks(owner) and not docker_output(
            "volume", "ls", "--quiet", *owned_filters(owner, project))
        try:
            origin, inbox = launch(name, project, owner, port, phone)
        except BaseException:
            if fresh:
                discard(project, owner)
            raise
    print(f"Preview {project} is running.")
    print(f"  Desktop: {origin}")
    print(f"  Inbox:   {inbox} (shows the emails that this preview would send)")
    if phone:
        print(f"  Phone:   https://{phone}:{PHONE_PORT}")
    print(f"  Learner: {name}, password saved in {STACK_STATE / project / 'learner-password'}")
    print(f"{cleanup_note()} `scripts/preview.py stop {name}` removes it now.")
    return 0


def stop(name):
    project = PROJECT_PREFIX + name
    with preview_lock(name), image_lease(fcntl.LOCK_SH):
        owner = owner_id()
        stack = stacks(owner).get(project)
        if (stack is None and project not in stack_names(owner)
                and not docker_output("image", "ls", "--quiet", *owned_filters(owner, project))):
            print(f"No preview named {name}.")
            return 1
        status = remove_stack(project, owner, stack.containers if stack else (), force=True)
    print(f"Removed preview {project}." if status == 0 else f"Some parts of {project} could not be removed.")
    return status


def show():
    owner = owner_id()
    found = sorted(stacks(owner).values(), key=lambda stack: stack.name)
    leftovers = sorted(leftover_stacks(owner).items())
    for stack in found:
        if stack.running:
            print(f"{stack.name}  running")
        else:
            removal = stack.stopped_since + STOPPED_STACK_LIFETIME
            print(f"{stack.name}  stopped since {stack.stopped_since:%Y-%m-%d %H:%M} UTC, "
                  f"removed after {removal:%Y-%m-%d %H:%M} UTC")
    for name, noticed in leftovers:
        removal = (f"removed after {noticed + STOPPED_STACK_LIFETIME:%Y-%m-%d %H:%M} UTC" if noticed
                   else f"removed {STOPPED_STACK_LIFETIME.days} days after the next hourly check")
        print(f"{name}  no containers left, {removal}")
    if not found and not leftovers:
        print("No labelled Revue stacks.")
    if not cleanup_helper_is_current():
        print(cleanup_note())
    return 0


def main(argv):
    parser = argparse.ArgumentParser(description="Run disposable branch previews that hourly cleanup can remove.")
    commands = parser.add_subparsers(dest="command", required=True)
    start_command = commands.add_parser("start", help="build the working tree and start or refresh a preview")
    start_command.add_argument("name", type=preview_name)
    start_command.add_argument("--port", type=host_port, help="loopback port for the desktop browser")
    start_command.add_argument("--phone", type=lan_address, metavar="LAN_ADDRESS",
                               help=f"also serve HTTPS on LAN_ADDRESS:{PHONE_PORT} with the shared phone CA")
    stop_command = commands.add_parser("stop", help="remove a preview, its database and its image")
    stop_command.add_argument("name", type=preview_name)
    commands.add_parser("list", help="list labelled stacks and when cleanup removes them")
    arguments = parser.parse_args(argv)
    use_local_engine()
    signal.signal(signal.SIGTERM, stop_on_signal)
    signal.signal(signal.SIGHUP, stop_on_signal)
    try:
        if arguments.command == "start":
            return start(arguments.name, arguments.port, arguments.phone)
        if arguments.command == "stop":
            return stop(arguments.name)
        return show()
    except subprocess.TimeoutExpired as error:
        raise SystemExit(f"Docker didn't finish within {error.timeout:.0f} seconds.") from error
    except subprocess.CalledProcessError as error:
        raise SystemExit(f"`{' '.join(error.cmd[:3])}` failed: {(error.stderr or '').strip()}") from error
    except RuntimeError as error:
        raise SystemExit(str(error)) from error


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
