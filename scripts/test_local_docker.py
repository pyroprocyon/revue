from contextlib import redirect_stderr, redirect_stdout
import datetime
import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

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
    def __init__(self, containers=(), images=None, volumes=None, networks=None, referenced=()):
        self.containers = {item["Id"]: item for item in containers}
        self.images = images or {}
        self.volumes = volumes or {}
        self.networks = networks or {}
        self.referenced = set(referenced)
        self.calls = []

    def __call__(self, *args, **_options):
        self.calls.append(list(args))
        return subprocess.CompletedProcess(args, 0, self.answer(list(args)), "")

    def answer(self, args):
        label_filter = {arg.removeprefix("label=") for arg in args if arg.startswith("label=")}
        if args[:2] == ["ps", "--all"]:
            ancestor = next((arg.removeprefix("ancestor=") for arg in args if arg.startswith("ancestor=")), None)
            if ancestor:
                return "some-container" if ancestor in self.referenced else ""
            return "\n".join(self.containers)
        if args[:2] == ["container", "inspect"]:
            return json.dumps([self.containers[identifier] for identifier in args[2:]])
        if args[:2] == ["image", "ls"]:
            return "\n".join(identifier for identifier, image in self.images.items()
                             if self.matches(image["Config"]["Labels"], label_filter))
        if args[:2] == ["image", "inspect"]:
            if "--format" in args:
                return json.dumps(self.images[args[-1]])
            return json.dumps([self.images[identifier] for identifier in args[2:]])
        if args[:2] == ["volume", "ls"]:
            return "\n".join(name for name, labels in self.volumes.items() if self.matches(labels, label_filter))
        if args[:2] == ["network", "ls"]:
            return "\n".join(name for name, labels in self.networks.items() if self.matches(labels, label_filter))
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
        fake = FakeDocker(containers=[container("db1", stack)])

        def failing(*args, **options):
            result = fake(*args, **options)
            return subprocess.CompletedProcess(args, 1 if args[0] == "rm" else 0, result.stdout, "")

        with redirect_stdout(io.StringIO()):
            self.assertEqual(self.sweep(failing), 1)
        self.assertTrue((local_docker.STACK_STATE / stack).exists())

    def test_explicit_stop_forces_running_containers(self):
        fake = FakeDocker(containers=[container("app1", "revue-preview-a", "running")])
        with patch.object(local_docker, "docker", fake):
            local_docker.remove_stack("revue-preview-a", OWNER, ("app1",), force=True)
        self.assertEqual(fake.removals(), [["rm", "--volumes", "--force", "app1"]])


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


class PreviewOverlayTests(unittest.TestCase):
    def test_every_resource_carries_the_owner_and_stack_labels(self):
        if shutil.which("docker") is None or subprocess.run(("docker", "compose", "version"),
                                                           capture_output=True).returncode != 0:
            self.skipTest("Merging the overlay requires Docker Compose")
        with tempfile.TemporaryDirectory() as temporary:
            state = Path(temporary)
            (state / ".env").write_text("REVUE_E2E_DB_PASSWORD=synthetic\nREVUE_E2E_PILOT_INVITE_CODE=synthetic\n")
            (state / "compose.yaml").write_text(preview.overlay(
                "revue-preview-demo", "revue-preview:demo", OWNER, port=4180, phone="192.0.2.10",
                caddyfile=state / "Caddyfile"))
            merged = json.loads(preview.compose("revue-preview-demo", state, "config", "--format", "json",
                                                capture_output=True, check=True, timeout=30).stdout)
        labels = stack_labels("revue-preview-demo")
        for name, service in merged["services"].items():
            with self.subTest(service=name):
                self.assertLessEqual(labels.items(), service["labels"].items())
        self.assertEqual([(port["host_ip"], port["published"]) for port in merged["services"]["app"]["ports"]],
                         [("127.0.0.1", "4180")])
        self.assertEqual(merged["services"]["https"]["ports"][0]["host_ip"], "192.0.2.10")
        self.assertEqual(merged["volumes"]["data"]["labels"], labels)
        self.assertEqual(merged["volumes"]["caddy-config"]["labels"], labels)
        self.assertEqual(merged["volumes"]["caddy-data"], {"name": local_docker.PHONE_CA_VOLUME, "external": True})
        self.assertEqual(merged["networks"]["default"]["labels"], labels)

    def test_desktop_preview_has_no_phone_proxy_or_forwarded_headers(self):
        text = preview.overlay("revue-preview-demo", "revue-preview:demo", OWNER)
        self.assertNotIn("https:", text)
        self.assertNotIn("SERVER_FORWARD_HEADERS_STRATEGY", text)
        self.assertNotIn("!override", text)

    def test_names_that_could_escape_the_state_folder_are_rejected(self):
        for name in ("../x", "ab", "Upper", "-lead", "a" * 32):
            with self.subTest(name=name), self.assertRaises(SystemExit), redirect_stderr(io.StringIO()):
                preview.main(["stop", name])


if __name__ == "__main__":
    unittest.main()
