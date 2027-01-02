#!/usr/bin/env python3
"""make quality-local: the checks in make check, the browser tests and both SonarQube analyses, under the checkout lock.

Only one checkout on the machine runs it at a time; a second one waits for its turn. It also takes turns with
separate SonarQube scans and with browser tests that use several workers, but waits for those only a few minutes.

The browser tests build their own app image from the working tree, so they run beside the checks instead of after
them. That image build is also the gate's type check and frontend production build. The SonarQube scanner and the
SonarQube for IDE scan start once lint and the backend, unit and tooling tests have passed.
A branch that differs from main only in frontend files compiles the backend without its tests. The tooling tests run
only when a script, hook, workflow or build file differs from main. Both run when Git cannot tell what changed.
The first failed browser test stops the gate, like any other failed check.
When the gate stops, it records the tests that failed and shows when each one failed before, in any checkout.
Set REVUE_LOCAL_E2E_WORKERS to change the number of local browser test workers.
"""

import contextlib
import fcntl
import importlib.util
import os
from pathlib import Path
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
BACKEND_TEST = "backend-test"
# Both analyses read the compiled backend, so a branch that skips its tests still compiles it.
BACKEND_COMPILE = "backend-compile"
# On December 27, 2026, unit tests that pass alone ran past their 5 s waits beside both analyses and the browser tests.
CHECKS_BEFORE_ANALYSIS = (*WITHOUT_REINSTALL, "lint", BACKEND_TEST, "frontend-test", TOOLING_TEST)
# Hosted CI runs the backend tests on every PR, and main's commits passed them there.
FRONTEND_FOLDER = "frontend/"
FRONTEND_FILES_THE_BACKEND_READS = {"frontend/public/favicon.svg", "frontend/src/shared/navigation/browser-routes.json",
                                    "frontend/src/theme.css"}
# Hosted CI runs the tooling tests on every PR. Locally they only repeat main's result unless their inputs changed.
TOOLING_INPUT_FOLDERS = ("scripts/", ".githooks/", ".github/", "backend/config/release/")
TOOLING_INPUT_FILES = {"Makefile", "Dockerfile", ".dockerignore", "compose.yaml", "sonar-project.properties",
                       ".gitguardian.yaml", ".nvmrc", "frontend/package.json", "frontend/package-lock.json",
                       "frontend/playwright.config.ts", "frontend/vite.config.ts", "frontend/e2e/compose.yaml",
                       "frontend/e2e/app-role.sql", "frontend/e2e/build-test-image.ts", "frontend/e2e/fixtures.ts",
                       "frontend/e2e/fake-inbox.ts"}
# Testcontainers starts a helper container, Ryuk, that removes the test database when the tests end. On January 1, 2027,
# Ryuk's host port never answered, and all 653 tests that use the database failed. Testcontainers never tries Ryuk
# again in the same run. Without Ryuk, the tests remove the database themselves, also when the gate stops them.
CHECK_ENVIRONMENT = {"TESTCONTAINERS_RYUK_DISABLED": "true"}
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


def changes_only_frontend(paths):
    return paths is not None and all(path.startswith(FRONTEND_FOLDER) and path not in FRONTEND_FILES_THE_BACKEND_READS
                                     for path in paths)


def checks_before_analysis(changed_paths):
    checks = CHECKS_BEFORE_ANALYSIS
    if not changes_tooling(changed_paths):
        print("Skipping the tooling tests: no script, hook, workflow or build file changed from main.", flush=True)
        checks = tuple(target for target in checks if target != TOOLING_TEST)
    if changes_only_frontend(changed_paths):
        print("Skipping the backend tests: only frontend files changed from main.", flush=True)
        checks = tuple(BACKEND_COMPILE if target == BACKEND_TEST else target for target in checks)
    return checks


def browser_tests():
    workers = os.environ.get("REVUE_LOCAL_E2E_WORKERS", "3")
    # In the session logs kept up to December 27, 2026, 39 of 52 failed full runs had one failed test, and those took
    # 8.4 minutes on average to reach the end.
    return ("bash", "../scripts/with-node.sh", "npm", "run", "test:e2e", "--", f"--workers={workers}",
            "--max-failures=1")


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
        # Once stopped, run-e2e.py gives Playwright 10 s, then removes any test stack it left and the run's image.
        browser = running.enter_context(process_group(browser_tests(), cwd=ROOT / "frontend",
                                                      grace_seconds=BROWSER_STOP_SECONDS))
        with (process_group(checks_before_analysis(paths_changed_from_main()), cwd=ROOT,
                            env={**os.environ, **CHECK_ENVIRONMENT}) as checks,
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
