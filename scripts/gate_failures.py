"""Remembers the tests that failed in a stopped quality gate, so a later gate in any checkout shows them again."""

from collections import Counter
import contextlib
from dataclasses import asdict, dataclass
import datetime
import json
import os
import subprocess
from xml.etree import ElementTree

from local_docker import CACHE

RECORD = CACHE / "gate-failures.jsonl"
REMEMBERED_DAYS = 30
# One shared cause, such as a broken database, fails many tests at once. Recording them would blame each test for it.
# The browser tests stop at their first failure, so this limit does not cover them.
MOST_SEPARATE_FAILURES = 20
LONGEST_ERROR = 200
# playwright.config.ts and vite.config.ts write the first two reports. Maven writes the third without configuration.
JUNIT_REPORTS = {
    "browser": "frontend/test-results/junit.xml",
    "unit": "frontend/node_modules/.vitest/junit.xml",
    "backend": "backend/target/surefire-reports/TEST-*.xml",
}


@dataclass(frozen=True)
class FailedTest:
    step: str
    name: str
    error: str


@dataclass(frozen=True)
class RecordedFailure(FailedTest):
    time: str
    branch: str
    commit: str

    def short_time(self):
        return datetime.datetime.fromisoformat(self.time).strftime("%b %-d %H:%M")


@contextlib.contextmanager
def remember_failed_tests(checkout, gate_started):
    """Records the tests that failed since the gate started, and adds their history to the error that stops the gate.

    Use it inside the blocks that stop the other steps. A stop signal also ends the Docker command that a browser test
    waits for, and Playwright then reports that test as failed.
    """
    try:
        yield
    except Exception as error:
        history = record_failed_tests(checkout, gate_started)
        if history:
            error.add_note(history)
        raise


def record_failed_tests(checkout, gate_started):
    failed_tests = find_failed_tests(checkout, gate_started)
    if not failed_tests:
        return None
    if len(failed_tests) > MOST_SEPARATE_FAILURES:
        return f"{len(failed_tests)} tests failed together, so look for one shared cause. None was recorded."
    now = datetime.datetime.now().astimezone()
    commit = git(checkout, "rev-parse", "--short", "HEAD")
    branch = git(checkout, "branch", "--show-current") or f"detached HEAD at {commit}"
    earlier_failures = read_record(now)
    time = now.isoformat(timespec="seconds")
    new_failures = [RecordedFailure(**asdict(test), time=time, branch=branch, commit=commit) for test in failed_tests]
    save_record(earlier_failures + new_failures)
    descriptions = [describe(failure, earlier_failures) for failure in new_failures]
    return "\n".join(("Tests that failed in this gate:", *descriptions, f"The record is {RECORD}"))


def git(checkout, *args):
    return subprocess.check_output(("git", *args), cwd=checkout, text=True).strip()


def find_failed_tests(checkout, gate_started):
    failed_tests = []
    for step, pattern in JUNIT_REPORTS.items():
        for report in sorted(checkout.glob(pattern)):
            if report.stat().st_mtime < gate_started:
                continue
            try:
                failed_tests += read_junit_report(step, report)
            except ElementTree.ParseError:
                print(f"The {step} tests had not finished their report, so it was not read.", flush=True)
    return failed_tests


def read_junit_report(step, report):
    failed_tests = []
    for test in ElementTree.parse(report).iter("testcase"):
        problems = test.findall("failure") + test.findall("error")
        if problems:
            name = f"{test.get('classname')} › {test.get('name')}"
            failed_tests.append(FailedTest(step, name, first_error_line(problems[0])))
    return failed_tests


def first_error_line(problem):
    message = problem.get("message") or problem.text or ""
    lines = message.strip().splitlines() or ["no error message"]
    return lines[0].strip()[:LONGEST_ERROR]


def read_record(now):
    oldest = now - datetime.timedelta(days=REMEMBERED_DAYS)
    try:
        lines = RECORD.read_text(errors="replace").splitlines()
    except FileNotFoundError:
        return []
    except OSError as error:
        print(f"Cannot read earlier failures: {error}", flush=True)
        return []
    failures = []
    for line in lines:
        try:
            failure = RecordedFailure(**json.loads(line))
            if datetime.datetime.fromisoformat(failure.time) >= oldest:
                failures.append(failure)
        except (TypeError, ValueError):
            print("Dropped a damaged line from the record of earlier failures.", flush=True)
    return failures


def save_record(failures):
    unfinished = RECORD.with_suffix(".tmp")
    try:
        RECORD.parent.mkdir(parents=True, exist_ok=True)
        unfinished.write_text("".join(json.dumps(asdict(failure)) + "\n" for failure in failures))
        os.replace(unfinished, RECORD)
    except OSError as error:
        print(f"Cannot save these failures: {error}", flush=True)


def describe(failure, earlier_failures):
    earlier = [old for old in earlier_failures if (old.step, old.name) == (failure.step, failure.name)]
    lines = [f"- {failure.step}: {failure.name}", f"  {failure.error}"]
    if not earlier:
        lines.append(f"  No earlier failure recorded in the last {REMEMBERED_DAYS} days.")
        return "\n".join(lines)
    branches = Counter(old.branch for old in earlier)
    places = ", ".join(f"{count} on {'this branch' if branch == failure.branch else branch}"
                       for branch, count in branches.most_common())
    first_and_last = dict.fromkeys((earlier[0].short_time(), earlier[-1].short_time()))
    lines.append(f"  Failed before: {places} ({' to '.join(first_and_last)}). Last error: {earlier[-1].error}")
    if set(branches) - {failure.branch}:
        lines.append("  It also failed on other branches, so check the test itself before you blame this change or a "
                     "busy computer.")
    return "\n".join(lines)
