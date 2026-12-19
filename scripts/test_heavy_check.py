import fcntl
import io
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

import heavy_check

SCRIPT = Path(__file__).with_name("heavy_check.py")
HANG_LIMIT_SECONDS = 60


def isolate_heavy_check_turn(test):
    """Keeps a test away from the real lock, which the quality gate running the test may hold."""
    directory = tempfile.TemporaryDirectory()
    test.addCleanup(directory.cleanup)
    for name in ("LOCK", "GATE_LOCK"):
        lock = patch.object(heavy_check, name, new=Path(directory.name) / name)
        lock.start()
        test.addCleanup(lock.stop)
    environment = patch.dict(os.environ)
    environment.start()
    test.addCleanup(environment.stop)
    os.environ.pop(heavy_check.TURN_HELD, None)


class HeavyCheckTurnTests(unittest.TestCase):
    def setUp(self):
        isolate_heavy_check_turn(self)
        printed = patch("sys.stdout", new_callable=io.StringIO)
        self.output = printed.start()
        self.addCleanup(printed.stop)
        self.elapsed = 0
        clock = patch.object(heavy_check, "time")
        self.time = clock.start()
        self.addCleanup(clock.stop)
        self.time.monotonic.side_effect = lambda: self.elapsed
        self.time.sleep.side_effect = self.pass_time

    def pass_time(self, seconds):
        self.elapsed += seconds

    def hold_turn_elsewhere(self):
        other = heavy_check.LOCK.open("w")
        self.addCleanup(other.close)
        fcntl.flock(other, fcntl.LOCK_EX)
        return other

    def turn_is_free(self):
        with heavy_check.LOCK.open("w") as probe:
            return heavy_check.locked(probe, fcntl.LOCK_EX)

    def test_holds_the_turn_until_the_check_ends_even_when_it_fails(self):
        def fail_during_the_turn():
            with heavy_check.heavy_check_turn():
                self.assertFalse(self.turn_is_free())
                raise RuntimeError("check failed")

        self.assertRaises(RuntimeError, fail_during_the_turn)
        self.assertTrue(self.turn_is_free())
        self.assertNotIn(heavy_check.TURN_HELD, os.environ)
        self.assertEqual(self.output.getvalue(), "")

    def test_waits_until_the_other_check_ends(self):
        other = self.hold_turn_elsewhere()

        def end_other_check_after_three_seconds(seconds):
            self.pass_time(seconds)
            if self.elapsed == 3:
                fcntl.flock(other, fcntl.LOCK_UN)

        self.time.sleep.side_effect = end_other_check_after_three_seconds
        with heavy_check.heavy_check_turn():
            self.assertEqual(self.elapsed, 3)
            self.assertFalse(self.turn_is_free())
        self.assertIn("Waiting for up to 5 minutes", self.output.getvalue())
        self.assertNotIn("Starting beside it", self.output.getvalue())

    def test_starts_beside_the_other_check_after_the_longest_wait(self):
        self.hold_turn_elsewhere()
        with heavy_check.heavy_check_turn():
            self.assertEqual(self.elapsed, heavy_check.LONGEST_WAIT_SECONDS)
        self.assertIn("Starting beside it", self.output.getvalue())

    def test_waits_for_a_gate_that_holds_only_the_gate_lock(self):
        with heavy_check.GATE_LOCK.open("w") as gate_lock:
            fcntl.flock(gate_lock, fcntl.LOCK_EX)
            with heavy_check.heavy_check_turn(holds_gate_lock=True):
                self.assertEqual(self.elapsed, 0)
            with heavy_check.heavy_check_turn():
                self.assertEqual(self.elapsed, heavy_check.LONGEST_WAIT_SECONDS)
                self.assertFalse(self.turn_is_free())

    def test_a_check_started_by_the_turn_holder_does_not_wait_for_it(self):
        with heavy_check.heavy_check_turn():
            with heavy_check.heavy_check_turn():
                pass
            self.assertFalse(self.turn_is_free())
        self.time.sleep.assert_not_called()


SCAN_THAT_LEAVES_A_CHILD = """trap 'echo cleaned up; exit' TERM
{python} -c 'import os; os.read({child_input}, 1)' &
echo $$
wait"""


class CommandTests(unittest.TestCase):
    def setUp(self):
        home = tempfile.TemporaryDirectory()
        self.addCleanup(home.cleanup)
        self.lock = Path(home.name) / ".cache/revue/heavy-check.lock"
        self.environment = {**os.environ, "HOME": home.name}
        self.environment.pop(heavy_check.TURN_HELD, None)

    def run_command(self, *command):
        return subprocess.run((sys.executable, SCRIPT, *command), env=self.environment, capture_output=True, text=True)

    def test_command_runs_under_the_turn_and_keeps_its_exit_status(self):
        report_turn = f"import os, sys; print(os.environ.get('{heavy_check.TURN_HELD}')); sys.exit(17)"
        result = self.run_command(sys.executable, "-c", report_turn)
        self.assertEqual((result.returncode, result.stdout), (17, "1\n"), result.stderr)

    def test_missing_command_fails_before_taking_a_turn(self):
        for command, message in (((), "Usage"), (("missing-scan",), "Command not found: missing-scan")):
            with self.subTest(command=command):
                result = self.run_command(*command)
                self.assertEqual(result.returncode, 1)
                self.assertIn(message, result.stderr)
        self.assertFalse(self.lock.exists())

    def test_stopped_command_cleans_up_and_holds_the_turn_until_its_children_end(self):
        child_input, end_child = os.pipe()
        command = SCAN_THAT_LEAVES_A_CHILD.format(python=sys.executable, child_input=child_input)
        scan = subprocess.Popen((sys.executable, SCRIPT, "bash", "-c", command), env=self.environment,
                                stdout=subprocess.PIPE, text=True, pass_fds=(child_input,))
        self.addCleanup(scan.stdout.close)
        os.close(child_input)
        self.assertEqual(int(scan.stdout.readline()), scan.pid)

        scan.terminate()
        self.assertEqual(scan.stdout.readline(), "cleaned up\n")
        scan.wait(timeout=HANG_LIMIT_SECONDS)
        with self.lock.open("w") as probe:
            self.assertFalse(heavy_check.locked(probe, fcntl.LOCK_EX))
            os.close(end_child)
            deadline = time.monotonic() + HANG_LIMIT_SECONDS
            while not heavy_check.locked(probe, fcntl.LOCK_EX):
                self.assertLess(time.monotonic(), deadline, "the turn was never released")
                time.sleep(0.01)


if __name__ == "__main__":
    unittest.main()
