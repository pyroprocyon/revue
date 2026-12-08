#!/usr/bin/env python3
import argparse
import fcntl
import http.cookiejar
import ipaddress
import json
from pathlib import Path
import re
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

from local_docker import (OWNER_LABEL, PHONE_CA_VOLUME, STACK_LABEL, STACK_STATE, STOPPED_STACK_LIFETIME, docker,
                          docker_output, image_lease, owner_id, remove_stack, stacks, use_local_engine)

ROOT = Path(__file__).resolve().parents[1]
BASE_COMPOSE = ROOT / "frontend/e2e/compose.yaml"
PREVIEW_NAME = re.compile(r"[a-z0-9][a-z0-9-]{2,30}")
PROJECT_PREFIX = "revue-preview-"
CADDY_IMAGE = "caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0"
PHONE_PORT = 8443
BUILD_TIMEOUT = 600
READY_TIMEOUT = 120
STACK_LABELS = "    labels: *stack-labels"


def preview_name(value):
    if not PREVIEW_NAME.fullmatch(value):
        raise argparse.ArgumentTypeError("use 3-31 lowercase letters, digits or hyphens, starting with a letter or digit")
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


def overlay(project, image, owner, *, port=None, phone=None, caddyfile=None):
    labels = (f"      {OWNER_LABEL}: {yaml_string(owner)}\n"
              f"      {STACK_LABEL}: {yaml_string(project)}\n")
    lines = [f"name: {yaml_string(project)}", "services:",
             "  db:", "    labels: &stack-labels", labels.rstrip("\n"),
             "  publisher:", f"    image: {yaml_string(image)}", STACK_LABELS,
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


def register_learner(origin, username, password, invite_code):
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    token = wait_until_ready(opener, origin)
    headers = {token["headerName"]: token["token"]}
    for path, form in (("/api/v1/auth/invite", {"code": invite_code}),
                       ("/api/v1/auth/register", {"username": username, "password": password})):
        request = urllib.request.Request(origin + path, data=urllib.parse.urlencode(form).encode(), headers=headers)
        opener.open(request, timeout=30).close()


def start(name, port, phone):
    project = PROJECT_PREFIX + name
    image = f"revue-preview:{name}"
    state = STACK_STATE / project
    with image_lease(fcntl.LOCK_SH):
        owner = owner_id()
        state.mkdir(mode=0o700, parents=True, exist_ok=True)
        settings = read_settings(state / ".env")
        if phone:
            write_private(state / "Caddyfile", caddyfile(phone))
            if docker("volume", "inspect", PHONE_CA_VOLUME, capture_output=True, timeout=30).returncode != 0:
                docker_output("volume", "create", PHONE_CA_VOLUME)
                print(f"Created a new phone CA in {PHONE_CA_VOLUME}. Install its root certificate on the phone.")
        write_private(state / "compose.yaml", overlay(project, image, owner, port=port, phone=phone,
                                                      caddyfile=state / "Caddyfile"))
        previous = image_id(image)
        print(f"Building {image} from {ROOT}", flush=True)
        build = docker("buildx", "build", "--load", "--label", f"{OWNER_LABEL}={owner}",
                       "--label", f"{STACK_LABEL}={project}", "--tag", image, ".", cwd=ROOT, timeout=BUILD_TIMEOUT)
        if build.returncode != 0:
            return build.returncode
        started = compose(project, state, "up", "--no-build", "--detach", "--wait", "--wait-timeout",
                          str(READY_TIMEOUT), timeout=READY_TIMEOUT + 60)
        if started.returncode != 0:
            return started.returncode
        if previous and previous != image_id(image):
            docker("image", "rm", "--no-prune", previous, capture_output=True, timeout=60)
        address = compose(project, state, "port", "app", "8080", capture_output=True, check=True,
                          timeout=30).stdout.strip()
        host, _, published_port = address.rpartition(":")
        if host != "127.0.0.1" or not published_port.isdigit():
            raise SystemExit(f"The preview app must publish only on 127.0.0.1, not {address}.")
        origin = f"http://127.0.0.1:{published_port}"
        password_file = state / "learner-password"
        if not password_file.exists():
            password = secrets.token_urlsafe(12)
            try:
                register_learner(origin, name, password, settings["REVUE_E2E_PILOT_INVITE_CODE"])
            except urllib.error.HTTPError as error:
                raise SystemExit(f"Signing up the learner {name} failed with HTTP {error.code}.") from error
            write_private(password_file, password + "\n")
    print(f"Preview {project} is running.")
    print(f"  Desktop: {origin}")
    if phone:
        print(f"  Phone:   https://{phone}:{PHONE_PORT}")
    print(f"  Learner: {name} / {password_file.read_text().strip()}")
    print(f"Hourly cleanup removes it {STOPPED_STACK_LIFETIME.days} days after it stops. "
          f"`scripts/preview.py stop {name}` removes it now.")
    return 0


def stop(name):
    project = PROJECT_PREFIX + name
    with image_lease(fcntl.LOCK_SH):
        owner = owner_id()
        stack = stacks(owner).get(project)
        if stack is None and not (STACK_STATE / project).exists():
            print(f"No preview named {name}.")
            return 1
        status = remove_stack(project, owner, stack.containers if stack else (), force=True)
    print(f"Removed preview {project}." if status == 0 else f"Some parts of {project} could not be removed.")
    return status


def show():
    found = sorted(stacks(owner_id()).values(), key=lambda stack: stack.name)
    for stack in found:
        if stack.running:
            print(f"{stack.name}  running")
        else:
            removal = stack.stopped_since + STOPPED_STACK_LIFETIME
            print(f"{stack.name}  stopped since {stack.stopped_since:%Y-%m-%d %H:%M} UTC, "
                  f"removed after {removal:%Y-%m-%d %H:%M} UTC")
    if not found:
        print("No labelled Revue stacks.")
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
    if arguments.command == "start":
        return start(arguments.name, arguments.port, arguments.phone)
    if arguments.command == "stop":
        return stop(arguments.name)
    return show()


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
