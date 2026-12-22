from contextlib import nullcontext, redirect_stderr, redirect_stdout
import datetime
import io
import json
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import local_docker  # noqa: E402
import preview  # noqa: E402

OWNER = "c9ba8f8d99484fb98773cfcf3572705c"
NOW = datetime.datetime(2026, 12, 8, 12, tzinfo=datetime.timezone.utc)
NEVER_FINISHED = "0001-01-01T00:00:00Z"


def timestamp(age):
    return (NOW - age).strftime("%Y-%m-%dT%H:%M:%S.123456789Z")


def container(identifier, stack, status="exited", stopped=datetime.timedelta(days=4), *, owner=OWNER,
              project=None, created=datetime.timedelta(days=10)):
    return {"Id": identifier, "Created": timestamp(created),
            "State": {"Status": status, "FinishedAt": NEVER_FINISHED if stopped is None else timestamp(stopped)},
            "Config": {"Labels": {local_docker.OWNER_LABEL: owner, local_docker.STACK_LABEL: stack,
                                  local_docker.COMPOSE_PROJECT_LABEL: project or stack}}}


class FakeDocker:
    def __init__(self, containers=(), images=None, volumes=None, networks=None, referenced=(), running_ports=(),
                 inspect_fails=False):
        self.containers = {item["Id"]: item for item in containers}
        self.running_ports = running_ports
        self.inspect_fails = inspect_fails
        self.images = images or {}
        self.volumes = volumes or {}
        self.networks = networks or {}
        self.referenced = set(referenced)
        self.calls = []

    def __call__(self, *args, **_options):
        self.calls.append(list(args))
        failed = self.inspect_fails and args[:2] == ("container", "inspect")
        return subprocess.CompletedProcess(args, 1 if failed else 0, "" if failed else self.answer(list(args)), "")

    def answer(self, args):
        label_filter = {arg.removeprefix("label=") for arg in args if arg.startswith("label=")}
        if args[:2] == ["ps", "--all"]:
            ancestor = next((arg.removeprefix("ancestor=") for arg in args if arg.startswith("ancestor=")), None)
            if ancestor:
                return "some-container" if ancestor in self.referenced else ""
            return "\n".join(identifier for identifier, item in self.containers.items()
                             if self.matches(item["Config"]["Labels"], label_filter))
        if args[:2] == ["container", "inspect"]:
            return json.dumps([self.containers[identifier] for identifier in args[2:]])
        if args[:2] == ["image", "ls"]:
            return "\n".join(identifier for identifier, image in self.images.items()
                             if self.matches(image["Config"]["Labels"], label_filter))
        if args[:2] == ["image", "inspect"]:
            if "--format" in args:
                return json.dumps(self.images[args[-1]])
            return json.dumps([self.images[identifier] for identifier in args[2:]])
        if args[:2] == ["ps", "--format"]:
            return "\n".join("\t".join(row) for row in self.running_ports)
        if args[:2] in (["volume", "ls"], ["network", "ls"]):
            resources = self.volumes if args[0] == "volume" else self.networks
            matching = {name: labels for name, labels in resources.items() if self.matches(labels, label_filter)}
            if "--format" in args:
                return "\n".join(labels[local_docker.STACK_LABEL] for labels in matching.values())
            return "\n".join(matching)
        return ""

    @staticmethod
    def matches(labels, label_filter):
        for wanted in label_filter:
            key, _, value = wanted.partition("=")
            if key not in labels or (value and labels[key] != value):
                return False
        return True

    def removals(self):
        return [call for call in self.calls if call[0] == "rm" or call[1:2] == ["rm"]]


def stack_labels(stack, owner=OWNER):
    return {local_docker.OWNER_LABEL: owner, local_docker.STACK_LABEL: stack}


def image(identifier, stack, age=datetime.timedelta(days=5), tags=None, owner=OWNER):
    return {"Id": identifier, "Created": timestamp(age), "RepoTags": tags or [],
            "Config": {"Labels": stack_labels(stack, owner)}}


class StackSweepTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        state = patch.object(local_docker, "STACK_STATE", Path(temporary.name))
        state.start()
        self.addCleanup(state.stop)

    def sweep(self, fake):
        with patch.object(local_docker, "docker", fake), redirect_stdout(io.StringIO()):
            return local_docker.prune_stopped_stacks(OWNER, NOW)

    def test_removes_a_stack_stopped_for_three_days_with_its_data_and_state(self):
        stack = "revue-preview-moonlit"
        state = local_docker.STACK_STATE / stack
        state.mkdir()
        (state / ".env").write_text("REVUE_E2E_DB_PASSWORD=synthetic\n")
        fake = FakeDocker(
            containers=[container("db1", stack), container("app1", stack, stopped=datetime.timedelta(days=3))],
            images={"sha256:a": image("sha256:a", stack, tags=["revue-preview:moonlit"])},
            volumes={f"{stack}_data": stack_labels(stack), local_docker.PHONE_CA_VOLUME: stack_labels(stack),
                     "revue-preview-other_data": stack_labels("revue-preview-other")},
            networks={f"{stack}_default": stack_labels(stack)})
        self.assertEqual(self.sweep(fake), 0)
        self.assertEqual(fake.removals(), [
            ["rm", "--volumes", "db1", "app1"],
            ["volume", "rm", f"{stack}_data"],
            ["network", "rm", f"{stack}_default"],
            ["image", "rm", "--no-prune", "revue-preview:moonlit"],
        ])
        self.assertFalse(state.exists())

    def test_keeps_running_and_recently_stopped_stacks(self):
        for containers in ([container("db1", "revue-preview-a"), container("app1", "revue-preview-a", "running")],
                           [container("db1", "revue-preview-a", "paused")],
                           [container("db1", "revue-preview-a"),
                            container("app1", "revue-preview-a", stopped=datetime.timedelta(days=2, hours=23))]):
            with self.subTest(states=[item["State"]["Status"] for item in containers]):
                fake = FakeDocker(containers=containers)
                self.assertEqual(self.sweep(fake), 0)
                self.assertEqual(fake.removals(), [])

    def test_a_container_that_never_started_counts_from_its_creation(self):
        for created, removed in ((datetime.timedelta(days=4), True), (datetime.timedelta(hours=1), False)):
            with self.subTest(created=created):
                fake = FakeDocker(containers=[container("db1", "revue-preview-a", "created", None, created=created)])
                self.sweep(fake)
                self.assertEqual(bool(fake.removals()), removed)

    def test_ignores_foreign_and_mislabelled_containers(self):
        fake = FakeDocker(containers=[
            container("foreign", "revue-preview-a", owner="another-owner"),
            container("mismatch", "revue-preview-b", project="revue-preview-c"),
            container("unsafe", "../outside"),
        ])
        self.assertEqual(self.sweep(fake), 0)
        self.assertEqual(fake.removals(), [])

    def test_failed_removal_keeps_the_stack_state(self):
        stack = "revue-preview-a"
        (local_docker.STACK_STATE / stack).mkdir()
        fake = FakeDocker(containers=[container("db1", stack)], volumes={f"{stack}_data": stack_labels(stack)},
                          networks={f"{stack}_default": stack_labels(stack)},
                          images={"sha256:a": image("sha256:a", stack, tags=["revue-preview:a"])})

        def failing(*args, **options):
            result = fake(*args, **options)
            return subprocess.CompletedProcess(args, 1 if args[0] == "rm" else 0, result.stdout, "")

        with redirect_stdout(io.StringIO()):
            self.assertEqual(self.sweep(failing), 1)
        self.assertTrue((local_docker.STACK_STATE / stack).exists())
        self.assertEqual(fake.removals(), [["rm", "--volumes", "db1"]])

    def test_explicit_stop_forces_running_containers(self):
        fake = FakeDocker(containers=[container("app1", "revue-preview-a", "running")])
        with patch.object(local_docker, "docker", fake):
            local_docker.remove_stack("revue-preview-a", OWNER, ("app1",), force=True)
        self.assertEqual(fake.removals(), [["rm", "--volumes", "--force", "app1"]])


    def test_inspect_failure_is_an_error_not_an_empty_list(self):
        fake = FakeDocker(containers=[container("db1", "revue-preview-a")], inspect_fails=True)
        with patch.object(local_docker, "docker", fake), self.assertRaises(RuntimeError):
            local_docker.stacks(OWNER)


class LeftoverStackTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        for name, value in (("STACK_STATE", root / "stacks"), ("CACHE", root / "cache")):
            patcher = patch.object(local_docker, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def sweep(self, fake, now):
        with patch.object(local_docker, "docker", fake), redirect_stdout(io.StringIO()):
            return local_docker.prune_leftover_stacks(OWNER, now)

    def test_volumes_left_without_containers_go_three_days_after_the_sweep_notices(self):
        stack = "revue-preview-a"
        fake = FakeDocker(volumes={f"{stack}_data": stack_labels(stack),
                                   "revue-preview-foreign_data": stack_labels("revue-preview-foreign", "another")},
                          networks={f"{stack}_default": stack_labels(stack)})
        self.assertEqual(self.sweep(fake, NOW), 0)
        self.assertEqual(fake.removals(), [])
        self.assertEqual(self.sweep(fake, NOW + datetime.timedelta(days=2, hours=23)), 0)
        self.assertEqual(fake.removals(), [])
        self.assertEqual(self.sweep(fake, NOW + datetime.timedelta(days=3)), 0)
        self.assertEqual(fake.removals(), [["volume", "rm", f"{stack}_data"], ["network", "rm", f"{stack}_default"]])
        self.assertEqual(local_docker.read_leftover_marks(), {})

    def test_a_state_folder_alone_is_removed_after_three_days(self):
        state = local_docker.STACK_STATE / "revue-preview-a"
        state.mkdir(parents=True)
        self.sweep(FakeDocker(), NOW)
        self.assertTrue(state.exists())
        self.sweep(FakeDocker(), NOW + datetime.timedelta(days=3))
        self.assertFalse(state.exists())

    def test_a_stack_that_gets_containers_again_loses_its_mark(self):
        stack = "revue-preview-a"
        volumes = {f"{stack}_data": stack_labels(stack)}
        self.sweep(FakeDocker(volumes=volumes), NOW)
        restarted = FakeDocker(containers=[container("db1", stack, "running")], volumes=volumes)
        self.sweep(restarted, NOW + datetime.timedelta(days=1))
        self.assertEqual(local_docker.read_leftover_marks(), {})
        fake = FakeDocker(volumes=volumes)
        self.sweep(fake, NOW + datetime.timedelta(days=3))
        self.assertEqual(fake.removals(), [])

    def test_unreadable_marks_start_the_wait_again(self):
        local_docker.CACHE.mkdir(parents=True)
        local_docker.leftover_marks_path().write_text("[not json")
        fake = FakeDocker(volumes={"revue-preview-a_data": stack_labels("revue-preview-a")})
        self.sweep(fake, NOW)
        self.assertEqual(fake.removals(), [])
        self.assertEqual(local_docker.read_leftover_marks(), {"revue-preview-a": NOW})


    def test_a_running_stack_from_a_former_owner_id_keeps_its_state(self):
        stack = "revue-preview-a"
        state = local_docker.STACK_STATE / stack
        state.mkdir(parents=True)
        fake = FakeDocker(containers=[container("app1", stack, "running", owner="former-owner")])
        self.sweep(fake, NOW)
        self.sweep(fake, NOW + datetime.timedelta(days=4))
        self.assertTrue(state.exists())
        self.assertEqual(fake.removals(), [])

    def test_a_mark_without_a_time_zone_is_ignored(self):
        local_docker.CACHE.mkdir(parents=True)
        local_docker.leftover_marks_path().write_text('{"revue-preview-a": "2026-12-01T00:00:00"}')
        self.assertEqual(local_docker.read_leftover_marks(), {})

    def test_starting_a_preview_forgets_its_mark(self):
        self.sweep(FakeDocker(volumes={"revue-preview-a_data": stack_labels("revue-preview-a")}), NOW)
        local_docker.forget_leftover("revue-preview-a")
        self.assertEqual(local_docker.read_leftover_marks(), {})


class StackImageSweepTests(unittest.TestCase):
    def test_removes_only_old_unused_images_of_this_owner(self):
        fake = FakeDocker(images={
            "sha256:old": image("sha256:old", "revue-preview-a", tags=["revue-preview:a"]),
            "sha256:dangling": image("sha256:dangling", "revue-preview-a"),
            "sha256:fresh": image("sha256:fresh", "revue-preview-b", age=datetime.timedelta(days=2)),
            "sha256:used": image("sha256:used", "revue-preview-c"),
            "sha256:foreign": image("sha256:foreign", "revue-preview-d", owner="another-owner"),
        }, referenced={"sha256:used"})
        with patch.object(local_docker, "docker", fake), redirect_stdout(io.StringIO()):
            self.assertEqual(local_docker.prune_unused_stack_images(OWNER, NOW), 0)
        self.assertEqual(fake.removals(), [["image", "rm", "--no-prune", "sha256:dangling"],
                                           ["image", "rm", "--no-prune", "revue-preview:a"]])


class PreviewStartTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        for target, name, value in ((local_docker, "STACK_STATE", root / "stacks"), (local_docker, "CACHE", root),
                                    (preview, "owner_id", lambda: OWNER),
                                    (preview, "image_lease", lambda _mode: nullcontext()),
                                    (preview, "preview_lock", lambda _name: nullcontext())):
            patcher = patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def start_failing(self, fake):
        discard = Mock()
        with patch.object(local_docker, "docker", fake), patch.object(preview, "discard", discard), \
                patch.object(preview, "launch", side_effect=SystemExit(1)), self.assertRaises(SystemExit):
            preview.start("demo", None, None)
        return discard

    def test_start_names_the_password_file_without_printing_the_password(self):
        state = local_docker.STACK_STATE / "revue-preview-demo"
        state.mkdir(parents=True)
        (state / "learner-password").write_text("synthetic-password\n")
        output = io.StringIO()
        with patch.object(local_docker, "docker", FakeDocker()), patch.object(preview, "STACK_STATE", state.parent), \
                patch.object(preview, "launch", return_value=("http://127.0.0.1:4180", "http://127.0.0.1:4181")), \
                redirect_stdout(output):
            self.assertEqual(preview.start("demo", None, None), 0)
        self.assertIn(str(state / "learner-password"), output.getvalue())
        self.assertIn("http://127.0.0.1:4181", output.getvalue())
        self.assertNotIn("synthetic-password", output.getvalue())

    def test_a_failed_first_start_removes_what_it_created(self):
        self.start_failing(FakeDocker()).assert_called_once_with("revue-preview-demo", OWNER)

    def test_a_failed_refresh_keeps_the_existing_database_and_containers(self):
        stack = "revue-preview-demo"
        for fake in (FakeDocker(volumes={f"{stack}_data": stack_labels(stack)}),
                     FakeDocker(containers=[container("db1", stack)])):
            with self.subTest(fake=fake):
                self.start_failing(fake).assert_not_called()

    def test_discard_force_removes_the_unfinished_stack(self):
        fake = FakeDocker(containers=[container("db1", "revue-preview-demo", "running")])
        with patch.object(local_docker, "docker", fake), redirect_stderr(io.StringIO()):
            preview.discard("revue-preview-demo", OWNER)
        self.assertEqual(fake.removals(), [["rm", "--volumes", "--force", "db1"]])

    def test_discard_still_removes_the_stack_after_the_terminal_closed(self):
        fake = FakeDocker(containers=[container("db1", "revue-preview-demo", "running")])
        closed = Mock()
        closed.write.side_effect = OSError(5, "Input/output error")
        with patch.object(local_docker, "docker", fake), patch.object(sys, "stderr", closed):
            preview.discard("revue-preview-demo", OWNER)
        self.assertEqual(fake.removals(), [["rm", "--volumes", "--force", "db1"]])

    def test_stopping_an_unknown_preview_changes_nothing(self):
        fake = FakeDocker()
        with patch.object(local_docker, "docker", fake), redirect_stdout(io.StringIO()):
            self.assertEqual(preview.stop("demo"), 1)
        self.assertEqual(fake.removals(), [])


class PreviewPortTests(unittest.TestCase):
    def desktop_port(self, running_address, choices=(), **options):
        with patch.object(preview, "published_address", return_value=running_address), \
                patch.object(preview.secrets, "choice", side_effect=choices) as choice:
            return preview.desktop_port("revue-preview-demo", Path("unused"), **options), choice.call_count

    def held_and_free_ports(self):
        held = socket.socket()
        self.addCleanup(held.close)
        for port in preview.DESKTOP_PORTS:
            try:
                held.bind(("127.0.0.1", port))
                break
            except OSError:
                continue
        held_port = held.getsockname()[1]
        free = next(port for port in preview.DESKTOP_PORTS if port != held_port and preview.port_is_free(port))
        return held_port, free

    def test_a_requested_port_is_used_as_given(self):
        with patch.object(preview, "published_address") as running:
            self.assertEqual(preview.desktop_port("revue-preview-demo", Path("unused"), 4180), 4180)
        running.assert_not_called()

    def test_a_refresh_keeps_the_running_preview_port(self):
        self.assertEqual(self.desktop_port("127.0.0.1:23456"), (23456, 0))

    def test_a_port_docker_chose_is_replaced_by_a_free_one(self):
        _, free = self.held_and_free_ports()
        for running_address in ("127.0.0.1:63100", ""):
            with self.subTest(running_address=running_address):
                self.assertEqual(self.desktop_port(running_address, [free]), (free, 1))

    def test_a_port_already_held_on_loopback_is_skipped(self):
        held, free = self.held_and_free_ports()
        self.assertFalse(preview.port_is_free(held))
        self.assertEqual(self.desktop_port("", [held, free]), (free, 2))

    def test_the_inbox_never_takes_the_port_chosen_for_the_app(self):
        _, free = self.held_and_free_ports()
        other = next(port for port in preview.DESKTOP_PORTS if port > free and preview.port_is_free(port))
        self.assertEqual(self.desktop_port("", [free, other], service="inbox", taken=(free,)), (other, 2))
        self.assertEqual(self.desktop_port(f"127.0.0.1:{free}", [other], service="inbox", taken=(free,)), (other, 1))

    def test_a_service_open_beyond_this_computer_stops_the_preview(self):
        for address in ("0.0.0.0:23456", ""):
            with self.subTest(address=address), patch.object(preview, "published_address", return_value=address), \
                    self.assertRaisesRegex(SystemExit, "inbox must publish only on 127.0.0.1"):
                preview.loopback_origin("revue-preview-demo", Path("unused"), "inbox", preview.INBOX_PORT)


class PreviewOverlayTests(unittest.TestCase):
    def test_every_resource_carries_the_owner_and_stack_labels(self):
        if shutil.which("docker") is None or subprocess.run(("docker", "compose", "version"),
                                                           capture_output=True).returncode != 0:
            self.skipTest("Merging the overlay requires Docker Compose")
        with tempfile.TemporaryDirectory() as temporary:
            state = Path(temporary)
            (state / ".env").write_text("REVUE_E2E_DB_PASSWORD=synthetic\nREVUE_E2E_PILOT_INVITE_CODE=synthetic\n")
            (state / "compose.yaml").write_text(preview.overlay(
                "revue-preview-demo", "revue-preview:demo", OWNER, inbox_port=4181, port=4180, phone="192.0.2.10",
                caddyfile=state / "Caddyfile"))
            merged = json.loads(preview.compose("revue-preview-demo", state, "config", "--format", "json",
                                                capture_output=True, check=True, timeout=30).stdout)
        labels = stack_labels("revue-preview-demo")
        for name, service in merged["services"].items():
            with self.subTest(service=name):
                self.assertLessEqual(labels.items(), service["labels"].items())
        self.assertEqual([(port["host_ip"], port["published"]) for port in merged["services"]["app"]["ports"]],
                         [("127.0.0.1", "4180")])
        self.assertEqual([(port["host_ip"], port["published"]) for port in merged["services"]["inbox"]["ports"]],
                         [("127.0.0.1", "4181")])
        self.assertEqual(merged["services"]["app"]["environment"]["REVUE_EMAIL_API_URL"], "http://inbox:8025")
        self.assertEqual(merged["services"]["https"]["ports"][0]["host_ip"], "192.0.2.10")
        self.assertEqual(merged["volumes"]["data"]["labels"], labels)
        self.assertEqual(merged["volumes"]["caddy-config"]["labels"], labels)
        self.assertEqual(merged["volumes"]["caddy-data"], {"name": local_docker.PHONE_CA_VOLUME, "external": True})
        self.assertEqual(merged["networks"]["default"]["labels"], labels)

    def test_desktop_preview_has_no_phone_proxy_or_forwarded_headers(self):
        text = preview.overlay("revue-preview-demo", "revue-preview:demo", OWNER, inbox_port=4181)
        self.assertNotIn("https:", text)
        self.assertNotIn("SERVER_FORWARD_HEADERS_STRATEGY", text)
        self.assertNotIn("!override", text)

    def test_phone_port_holders_ignore_this_preview_and_other_ports(self):
        fake = FakeDocker(running_ports=[
            ("revue-preview-demo", "revue-preview-demo-https-1", "192.0.2.10:8443->8443/tcp"),
            ("revue-moonlit-preview", "revue-moonlit-preview-https-1", "192.0.2.10:8443->8443/tcp"),
            ("", "hand-started", "0.0.0.0:8443->8443/tcp, [::]:8443->8443/tcp"),
            ("revue-recovery-preview", "revue-recovery-preview-https-1", "192.0.2.10:8444->8444/tcp"),
            ("", "other-lan", "10.0.0.0:8443->8443/tcp"),
            ("revue-preview-demo-two", "revue-preview-demo-two-app-1", "127.0.0.1:18443->8080/tcp"),
        ])
        with patch.object(local_docker, "docker", fake):
            self.assertEqual(preview.phone_port_holders("revue-preview-demo", "192.0.2.10"),
                             ["revue-moonlit-preview-https-1", "hand-started"])

    def test_names_that_could_escape_the_state_folder_are_rejected(self):
        for name in ("../x", "ab", "Upper", "-lead", "a" * 32):
            with self.subTest(name=name), self.assertRaises(SystemExit), redirect_stderr(io.StringIO()):
                preview.main(["stop", name])


if __name__ == "__main__":
    unittest.main()
