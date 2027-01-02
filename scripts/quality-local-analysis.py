#!/usr/bin/env python3
"""make quality-local: lint, unit tests, the main browser tests and both SonarQube analyses, under the checkout lock.

Only one checkout on the machine runs it at a time; a second one waits for its turn. It also takes turns with
separate SonarQube scans and with browser tests that use several workers, but waits for those only a few minutes.

The browser tests build their own app image from the working tree, so they run beside the checks instead of after
them. That image build is also the gate's type check and frontend production build. The SonarQube scanner and the
SonarQube for IDE scan start once lint, the backend's style checks and the unit and tooling tests have passed.
The browser tests are the critical student journeys and the spec files that differ from main. Hosted CI runs every
browser test and the backend tests on each pull request, and main accepts no change until they pass.
The tooling tests run only when a script, hook, workflow or build file differs from main. When Git cannot tell what
changed, they run with every browser test.
The first failed browser test stops the gate, like any other failed check.
When the gate stops, it records the tests that failed and shows when each one failed before, in any checkout.
Set REVUE_LOCAL_E2E_WORKERS to change the number of local browser test workers.
"""

import contextlib
import fcntl
import importlib.util
import os
from pathlib import Path
import re
import subprocess
import sys
import time

from gate_failures import remember_failed_tests
from heavy_check import GATE_LOCK, heavy_check_turn
from process_control import exit_on_stop_signals, process_group, run_stoppable

ROOT = Path(__file__).resolve().parents[1]
INSTALL = ("make", "frontend-install")
BROWSER_INSTALL = ("bash", "../scripts/with-node.sh", "npx", "--no-install", "playwright", "install", "--only-shell",
                   "chromium")
# Another `npm ci` would delete frontend/node_modules under the running browser tests.
WITHOUT_REINSTALL = ("make", "--old-file=frontend-install")
TOOLING_TEST = "tooling-test"
STUDENT_JOURNEY = "@student-journey"
BROWSER_SPEC = re.compile(r"frontend/e2e/([^/]+\.spec\.ts)")
# On December 27, 2026, unit tests that pass alone ran past their 5 s waits beside both analyses and the browser tests.
CHECKS_BEFORE_ANALYSIS = (*WITHOUT_REINSTALL, "lint", "backend-compile", "frontend-test", TOOLING_TEST)
# Hosted CI runs the tooling tests on every PR. Locally they only repeat main's result unless their inputs changed.
TOOLING_INPUT_FOLDERS = ("scripts/", ".githooks/", ".github/", "backend/config/release/")
TOOLING_INPUT_FILES = {"Makefile", "Dockerfile", ".dockerignore", "compose.yaml", "sonar-project.properties",
                       ".gitguardian.yaml", ".nvmrc", "frontend/package.json", "frontend/package-lock.json",
                       "frontend/playwright.config.ts", "frontend/vite.config.ts", "frontend/e2e/compose.yaml",
                       "frontend/e2e/app-role.sql", "frontend/e2e/build-test-image.ts", "frontend/e2e/fixtures.ts",
                       "frontend/e2e/fake-inbox.ts"}
IDE_SCAN = ("bash", "scripts/with-node.sh", "bash", "scripts/scan-sonar-ide.sh")
BROWSER_STOP_SECONDS = 60


def load_server_analysis():
    spec = importlib.util.spec_from_file_location("check_sonar", ROOT / "scripts/check-sonar.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


server_analysis = load_server_analysis()


def git_paths(*args):
    result = subprocess.run(("git", *args), cwd=ROOT, capture_output=True, text=True)
    return None if result.returncode else set(filter(None, result.stdout.split("\0")))


def paths_changed_from_main():
    base = subprocess.run(("git", "merge-base", "origin/main", "HEAD"), cwd=ROOT, capture_output=True, text=True)
    if base.returncode:
        return None
    listings = (git_paths("diff", "--name-only", "--no-renames", "-z", base.stdout.strip()),
                git_paths("ls-files", "--others", "--exclude-standard", "-z"))
    if None in listings:
        return None
    return set().union(*listings)


def changes_tooling(paths):
    return paths is None or any(path.startswith(TOOLING_INPUT_FOLDERS) or path in TOOLING_INPUT_FILES
                                for path in paths)


def checks_before_analysis(changed_paths):
    checks = CHECKS_BEFORE_ANALYSIS
    if not changes_tooling(changed_paths):
        print("Skipping the tooling tests: no script, hook, workflow or build file changed from main.", flush=True)
        checks = tuple(target for target in checks if target != TOOLING_TEST)
    return checks


def browser_tests(changed_paths):
    workers = os.environ.get("REVUE_LOCAL_E2E_WORKERS", "3")
    # In the session logs kept up to December 27, 2026, 39 of 52 failed full runs had one failed test, and those took
    # 8.4 minutes on average to reach the end.
    every_test = ("bash", "../scripts/with-node.sh", "npm", "run", "test:e2e", "--", f"--workers={workers}",
                  "--max-failures=1")
    if changed_paths is None:
        return every_test
    changed_specs = sorted(spec[1] for spec in map(BROWSER_SPEC.fullmatch, changed_paths) if spec)
    print("Browser tests in this gate:", ", ".join((STUDENT_JOURNEY, *changed_specs)), flush=True)
    # Playwright matches this against the file name and the title together, so either one selects a test.
    return *every_test, "--grep=" + "|".join((STUDENT_JOURNEY, *map(re.escape, changed_specs)))


def wait_alongside(process, *others):
    """Returns the process's exit status, or fails as soon as one of the others fails."""
    while process.poll() is None:
        failed = next((other for other in others if other.poll()), None)
        if failed:
            raise subprocess.CalledProcessError(failed.returncode, failed.args)
        time.sleep(0.2)
    return process.returncode


def succeed_alongside(process, *others):
    if wait_alongside(process, *others):
        raise subprocess.CalledProcessError(process.returncode, process.args)


def run_checks_and_analyses(scan_output):
    gate_started = time.time()
    with contextlib.ExitStack() as running:
        container = running.enter_context(server_analysis.disposable_server())
        run_stoppable(INSTALL, cwd=ROOT)
        run_stoppable(BROWSER_INSTALL, cwd=ROOT / "frontend")
        changed_paths = paths_changed_from_main()
        # Once stopped, run-e2e.py gives Playwright 10 s, then removes any test stack it left and the run's image.
        browser = running.enter_context(process_group(browser_tests(changed_paths), cwd=ROOT / "frontend",
                                                      grace_seconds=BROWSER_STOP_SECONDS))
        with (process_group(checks_before_analysis(changed_paths), cwd=ROOT) as checks,
              remember_failed_tests(ROOT, gate_started)):
            succeed_alongside(checks, browser)
        output = running.enter_context(scan_output.open("w"))
        scan = running.enter_context(process_group(IDE_SCAN, cwd=ROOT, stdout=output, stderr=subprocess.STDOUT))
        with remember_failed_tests(ROOT, gate_started):
            server_analysis.analyze(container)
            scan_status = wait_alongside(scan, browser)
            if scan_status == 0:
                succeed_alongside(browser)
            return scan_status


@contextlib.contextmanager
def machine_turn():
    """Makes a gate in another checkout wait: two at once slow each other past the unit tests' time limits."""
    GATE_LOCK.parent.mkdir(parents=True, exist_ok=True)
    with GATE_LOCK.open("w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print("Waiting for the quality gate running in another checkout.", flush=True)
            fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def main():
    scan_output = server_analysis.REPORTS / "sonar-ide-scan.out"
    with server_analysis.analysis_lock(), machine_turn(), heavy_check_turn(holds_gate_lock=True):
        scan_status = run_checks_and_analyses(scan_output)
        print(scan_output.read_text(), end="", flush=True)
        if scan_status != 0:
            raise SystemExit(scan_status)
        subprocess.run((sys.executable, "scripts/check-sonar-ide.py"), cwd=ROOT, check=True)


if __name__ == "__main__":
    exit_on_stop_signals()
    main()
