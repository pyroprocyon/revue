import datetime
import io
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import gate_failures

GATE_STARTED = 1_000_000
PLAYWRIGHT_REPORT = """<testsuites><testsuite name="navigation.spec.ts">
<testcase name="phone navigation › opens every tab" classname="navigation.spec.ts" time="30.1">
<error message="Test timeout of 30000ms exceeded." type="Error"><![CDATA[  navigation.spec.ts:4:3 › opens]]></error>
</testcase>
<testcase name="phone navigation › shows its labels" classname="navigation.spec.ts" time="1.2"></testcase>
<testcase name="phone navigation › waits for the tablet" classname="navigation.spec.ts"><skipped></skipped></testcase>
</testsuite></testsuites>"""
VITEST_REPORT = """<?xml version="1.0" encoding="UTF-8" ?>
<testsuites name="vitest tests"><testsuite name="src/streak.test.ts">
<testcase classname="src/streak.test.ts" name="streak &gt; counts today" time="0.01">
<failure message="expected 1 to be 2 // Object.is equality" type="AssertionError">
AssertionError: expected 1 to be 2 // Object.is equality</failure>
<failure message="a second problem" type="AssertionError"></failure>
</testcase></testsuite></testsuites>"""
SUREFIRE_REPORT = """<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="com.revue.SignupTests">
<testcase name="limitsEachAddress" classname="com.revue.SignupTests" time="0.1">
<failure message="&#10;Expecting actual:&#10;  429" type="java.lang.AssertionError">stack</failure></testcase>
<testcase name="opensTheForm" classname="com.revue.SignupTests" time="0.1">
<error type="java.lang.NullPointerException">java.lang.NullPointerException
	at com.revue.Signup.open(Signup.java:12)</error></testcase>
</testsuite>"""


def isolate_failure_record(test):
    """Keeps a test away from this machine's own record of failed tests."""
    directory = tempfile.TemporaryDirectory()
    test.addCleanup(directory.cleanup)
    record = Path(directory.name) / "revue/gate-failures.jsonl"
    patcher = patch.object(gate_failures, "RECORD", new=record)
    patcher.start()
    test.addCleanup(patcher.stop)
    return record


def write_report(checkout, step, content, *, written=GATE_STARTED + 60):
    report = checkout / gate_failures.JUNIT_REPORTS[step].replace("*", "com.revue.SignupTests")
    report.parent.mkdir(parents=True, exist_ok=True)
    report.write_text(content)
    os.utime(report, (written, written))
    return report


class GateFailureTests(unittest.TestCase):
    def setUp(self):
        self.record = isolate_failure_record(self)
        self.checkout = self.create_checkout("feature/aces")

    def create_checkout(self, branch):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        for command in (("init", "--quiet", "--initial-branch", branch),
                        ("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--quiet",
                         "--allow-empty", "-m", "start")):
            subprocess.run(("git", *command), cwd=directory.name, check=True, capture_output=True)
        return Path(directory.name)

    def stop_gate(self, checkout, **reports):
        for step, content in reports.items():
            write_report(checkout, step, content)

        @gate_failures.remember_failed_tests(checkout, GATE_STARTED)
        def fail_a_step():
            raise RuntimeError("a step failed")

        with patch("sys.stdout", new_callable=io.StringIO) as printed, self.assertRaises(RuntimeError) as stopped:
            fail_a_step()
        return printed.getvalue() + "".join(getattr(stopped.exception, "__notes__", ()))

    def hours_ago(self, hours):
        time = datetime.datetime.now().astimezone() - datetime.timedelta(hours=hours)
        return time.isoformat(timespec="seconds")

    def shown(self, time):
        return datetime.datetime.fromisoformat(time).strftime("%b %-d %H:%M")

    def recorded(self):
        with patch("sys.stdout", new_callable=io.StringIO):
            return gate_failures.read_record(datetime.datetime.now().astimezone())

    def test_each_tool_reports_only_its_failed_tests_with_the_first_error_line(self):
        self.stop_gate(self.checkout, browser=PLAYWRIGHT_REPORT, unit=VITEST_REPORT, backend=SUREFIRE_REPORT)

        self.assertEqual([(failure.step, failure.name, failure.error) for failure in self.recorded()], [
            ("browser", "navigation.spec.ts › phone navigation › opens every tab",
             "Test timeout of 30000ms exceeded."),
            ("unit", "src/streak.test.ts › streak > counts today", "expected 1 to be 2 // Object.is equality"),
            ("backend", "com.revue.SignupTests › limitsEachAddress", "Expecting actual:"),
            ("backend", "com.revue.SignupTests › opensTheForm", "java.lang.NullPointerException"),
        ])
        commit = subprocess.check_output(("git", "rev-parse", "--short", "HEAD"), cwd=self.checkout, text=True).strip()
        self.assertEqual({(failure.branch, failure.commit) for failure in self.recorded()}, {("feature/aces", commit)})

    def test_reports_from_an_earlier_run_are_not_read(self):
        write_report(self.checkout, "backend", SUREFIRE_REPORT, written=GATE_STARTED - 1)
        self.assertEqual(self.stop_gate(self.checkout), "")
        self.assertFalse(self.record.exists())

    def test_an_earlier_failure_of_another_test_does_not_count(self):
        self.stop_gate(self.create_checkout("bugfix/email"), unit=VITEST_REPORT)
        printed = self.stop_gate(self.checkout, browser=PLAYWRIGHT_REPORT)
        self.assertIn("No earlier failure recorded in the last 30 days.", printed)
        self.assertNotIn("Failed before", printed)

    def test_a_repeat_in_another_checkout_shows_every_earlier_failure(self):
        self.stop_gate(self.checkout, browser=PLAYWRIGHT_REPORT)
        self.stop_gate(self.checkout, browser=PLAYWRIGHT_REPORT)
        refused = PLAYWRIGHT_REPORT.replace("Test timeout of 30000ms exceeded.", "Connection refused")
        self.stop_gate(self.create_checkout("bugfix/email"), browser=refused)
        first, *_, last = (failure.time for failure in self.recorded())
        two_hours_ago = self.hours_ago(2)
        self.record.write_text(self.record.read_text().replace(first, two_hours_ago, 1))
        times = f"{self.shown(two_hours_ago)} to {self.shown(last)}"
        printed = self.stop_gate(self.create_checkout("chore/cleanup"), browser=PLAYWRIGHT_REPORT)

        self.assertIn(f"Failed before: 2 on feature/aces, 1 on bugfix/email ({times}). "
                      "Last error: Connection refused\n  It also failed on other branches", printed)
        self.assertEqual(len(self.recorded()), 4)

    def test_two_detached_checkouts_count_as_different_places(self):
        first, second = self.create_checkout("main"), self.create_checkout("main")
        subprocess.run(("git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--quiet",
                        "--allow-empty", "-m", "another start"), cwd=second, check=True, capture_output=True)
        for checkout in (first, second):
            subprocess.run(("git", "checkout", "--quiet", "--detach"), cwd=checkout, check=True, capture_output=True)
        self.stop_gate(first, unit=VITEST_REPORT)
        self.assertIn("It also failed on other branches", self.stop_gate(second, unit=VITEST_REPORT))

    def test_a_repeat_on_the_same_branch_does_not_blame_the_test(self):
        self.stop_gate(self.checkout, unit=VITEST_REPORT)
        printed = self.stop_gate(self.checkout, unit=VITEST_REPORT)

        self.assertIn("Failed before: 1 on this branch (", printed)
        self.assertNotIn("other branches", printed)

    def test_failures_older_than_the_limit_are_dropped(self):
        self.stop_gate(self.checkout, unit=VITEST_REPORT)
        too_old = self.hours_ago(gate_failures.REMEMBERED_DAYS * 24 + 1)
        self.record.write_text(self.record.read_text().replace(self.recorded()[0].time, too_old))

        self.assertIn("No earlier failure", self.stop_gate(self.checkout, unit=VITEST_REPORT))
        self.assertEqual(len(self.record.read_text().splitlines()), 1)

    def test_damaged_lines_are_dropped_and_the_others_still_count(self):
        self.stop_gate(self.checkout, unit=VITEST_REPORT)
        whole = self.record.read_bytes()
        no_time_zone = whole.replace(self.recorded()[0].time.encode(), b"2026-12-24T09:00:00")
        for damage in (b"{\"time\": \"2026", b"\xff\xfe\x00", b"7", b"{}", b"null", no_time_zone.strip()):
            with self.subTest(damage=damage):
                self.record.write_bytes(damage + b"\n" + whole)
                printed = self.stop_gate(self.checkout, unit=VITEST_REPORT)
                self.assertIn("Dropped a damaged line", printed)
                self.assertIn("Failed before: 1 on this branch (", printed)
                self.assertEqual(len(self.recorded()), 2)

    def test_a_record_that_cannot_be_read_or_saved_is_only_reported(self):
        self.record.mkdir(parents=True)
        printed = self.stop_gate(self.checkout, unit=VITEST_REPORT)
        self.assertIn("Cannot read earlier failures", printed)
        self.assertIn("src/streak.test.ts › streak > counts today", printed)
        self.assertIn("Cannot save these failures", printed)

    def test_an_unfinished_report_does_not_hide_the_other_failures(self):
        printed = self.stop_gate(self.checkout, unit="", browser=PLAYWRIGHT_REPORT)
        self.assertIn("The unit tests had not finished their report", printed)
        self.assertEqual([failure.step for failure in self.recorded()], ["browser"])

    def test_many_failures_at_once_are_not_blamed_on_each_test(self):
        case = '<testcase classname="a" name="{}"><failure message="refused"/></testcase>'
        many = "".join(case.format(number) for number in range(gate_failures.MOST_SEPARATE_FAILURES + 1))
        printed = self.stop_gate(self.checkout, browser=f"<testsuites>{many}</testsuites>")
        self.assertIn("21 tests failed together", printed)
        self.assertFalse(self.record.exists())

    def test_the_test_tools_write_the_reports_the_gate_reads(self):
        frontend = Path(__file__).resolve().parents[1] / "frontend"
        for step, config in (("browser", "playwright.config.ts"), ("unit", "vite.config.ts")):
            with self.subTest(step=step):
                report = gate_failures.JUNIT_REPORTS[step].removeprefix("frontend/")
                self.assertIn(f"['junit', {{ outputFile: '{report}' }}]", (frontend / config).read_text())


if __name__ == "__main__":
    unittest.main()
