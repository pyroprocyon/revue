import fcntl
import importlib.util
import io
import os
from pathlib import Path
import re
import signal
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch

import gate_failures
import heavy_check
from test_gate_failures import PLAYWRIGHT_REPORT, isolate_failure_record
from test_heavy_check import isolate_heavy_check_turn

spec = importlib.util.spec_from_file_location(
    "quality_local_analysis", Path(__file__).with_name("quality-local-analysis.py"))
local = importlib.util.module_from_spec(spec)
spec.loader.exec_module(local)

STOPPED = -signal.SIGTERM
BROWSER_REPORT = gate_failures.JUNIT_REPORTS["browser"]
BACKEND_REPORT = gate_failures.JUNIT_REPORTS["backend"].replace("*", "SignupTests")


def plan_with_outdated_packages(*command):
    """Lists what make would run after a lock file change, because only outdated packages are reinstalled."""
    return subprocess.run((command[0], "-n", "--no-print-directory", "-W", "frontend/package-lock.json", *command[1:]),
                          cwd=local.ROOT, capture_output=True, text=True, check=True).stdout


class MakeEntryPointTests(unittest.TestCase):
    def test_browser_targets_select_critical_or_full_suite(self):
        for target, script in (("e2e", "test:e2e:student"), ("browser-regressions", "test:e2e")):
            with self.subTest(target=target):
                plan = subprocess.run(("make", "-n", "--no-print-directory", target), cwd=local.ROOT,
                                      capture_output=True, text=True, check=True).stdout
                self.assertTrue(plan.strip().splitlines()[-1].endswith(f"npm run {script}"))

    def test_quality_targets_start_their_locked_launcher_before_anything_installs_dependencies(self):
        for target, launcher in (("quality-local", "python3 scripts/quality-local-analysis.py"),
                                 ("quality", "python3 scripts/check-sonar.py lint browser-regressions check")):
            with self.subTest(target=target):
                plan = plan_with_outdated_packages("make", target)
                self.assertNotIn("npm ci", plan)
                self.assertEqual(plan.strip().splitlines()[-1], launcher)

    def test_the_first_failed_browser_test_ends_the_browser_run(self):
        self.assertIn("--max-failures=1", local.browser_tests())

    def test_a_separate_ide_scan_takes_a_heavy_check_turn(self):
        plan = subprocess.run(("make", "-n", "--no-print-directory", "sonar-ide-check"), cwd=local.ROOT,
                              capture_output=True, text=True, check=True).stdout
        scan = next(line for line in plan.splitlines() if "scan-sonar-ide.sh" in line)
        self.assertTrue(scan.startswith("python3 scripts/heavy_check.py "))

    def test_the_checks_and_the_app_image_build_cover_make_check_without_reinstalling_packages(self):
        checks, build, whole = (plan_with_outdated_packages(*command) for command in (
            local.CHECKS_BEFORE_ANALYSIS, (*local.WITHOUT_REINSTALL, "build"), (*local.WITHOUT_REINSTALL, "check")))
        self.assertIn("npm ci", plan_with_outdated_packages("make", "check"))
        self.assertEqual(sorted((checks + build).splitlines()), sorted(whole.splitlines()))
        self.assertNotIn("npm ci", whole)
        self.assertIn("./mvnw verify", checks)
        self.assertIn("npm run build", build)
        self.assertIn("\nRUN npm run build\n", (local.ROOT / "Dockerfile").read_text())

    def test_a_frontend_only_branch_compiles_the_backend_without_its_tests(self):
        with patch("sys.stdout", new=io.StringIO()):
            command = local.checks_before_analysis({"frontend/src/App.tsx"})
        plan = plan_with_outdated_packages(*command)
        self.assertIn("npm run lint", plan)
        self.assertRegex(plan, r"\./mvnw .*test-compile")
        self.assertNotIn("./mvnw verify", plan)


class ToolingTestSelectionTests(unittest.TestCase):
    def git(self, *args):
        subprocess.run(("git", *args), cwd=self.repository, check=True, capture_output=True)

    def commit(self, message):
        self.git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--quiet", "-m", message)

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.repository = Path(directory.name)
        patcher = patch.object(local, "ROOT", new=self.repository)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.git("init", "--quiet")
        (self.repository / "README.md").write_text("start\n")
        self.git("add", "README.md")
        self.commit("start")

    def test_changed_paths_include_commits_edits_and_new_files_since_main(self):
        self.git("update-ref", "refs/remotes/origin/main", "HEAD")
        (self.repository / "scripts").mkdir()
        (self.repository / "scripts/tool.py").write_text("print()\n")
        self.git("add", "scripts/tool.py")
        self.commit("tool")
        (self.repository / "README.md").write_text("edited\n")
        (self.repository / "notes.txt").write_text("new\n")

        self.assertEqual(local.paths_changed_from_main(), {"scripts/tool.py", "README.md", "notes.txt"})

    def test_a_script_moved_out_of_the_scripts_folder_still_counts_as_a_tooling_change(self):
        (self.repository / "scripts").mkdir()
        (self.repository / "scripts/tool.py").write_text("print()\n")
        self.git("add", "scripts/tool.py")
        self.commit("tool")
        self.git("update-ref", "refs/remotes/origin/main", "HEAD")
        self.git("mv", "scripts/tool.py", "tool.py")

        self.assertIn(local.TOOLING_TEST, local.checks_before_analysis(local.paths_changed_from_main()))

    def test_missing_main_reference_means_the_changes_are_unknown(self):
        self.assertIsNone(local.paths_changed_from_main())

    def test_tooling_tests_run_only_when_their_inputs_change_or_the_changes_are_unknown(self):
        cases = ((None, True), (set(), False), ({"frontend/src/App.tsx", "backend/pom.xml"}, False),
                 ({"frontend/scripts/generate-launcher-icons.mjs"}, False), ({"scripts/run-e2e.py"}, True),
                 ({"frontend/e2e/fixtures.ts"}, True), ({"frontend/vite.config.ts"}, True),
                 ({"backend/config/release/com/revue/tools/Verify.java"}, True),
                 ({".github/workflows/ci.yml"}, True), ({"Makefile"}, True), ({"frontend/package-lock.json"}, True))
        for paths, expected in cases:
            with self.subTest(paths=paths), patch("sys.stdout", new=io.StringIO()):
                checks = local.checks_before_analysis(paths)
                self.assertEqual(local.TOOLING_TEST in checks, expected)
                self.assertIn("frontend-test", checks)


class BackendTestSelectionTests(unittest.TestCase):
    def test_backend_tests_run_unless_only_frontend_files_they_do_not_read_changed(self):
        cases = ((None, True), (set(), False), ({"frontend/src/App.tsx", "frontend/package-lock.json"}, False),
                 ({"frontend/public/favicon.svg"}, True), ({"frontend/src/theme.css"}, True), ({"backend/pom.xml"}, True),
                 ({"frontend/src/shared/navigation/browser-routes.json"}, True), ({"Makefile"}, True),
                 ({"frontend/src/App.tsx", "content/public/set.json"}, True))
        for paths, expected in cases:
            with self.subTest(paths=paths), patch("sys.stdout", new=io.StringIO()):
                checks = local.checks_before_analysis(paths)
                self.assertEqual(local.BACKEND_TEST in checks, expected)
                self.assertEqual(local.BACKEND_COMPILE in checks, not expected)

    def test_a_lock_file_change_compiles_the_backend_and_still_runs_the_tooling_tests(self):
        with patch("sys.stdout", new=io.StringIO()):
            self.assertEqual(local.checks_before_analysis({"frontend/package-lock.json"}),
                             (*local.WITHOUT_REINSTALL, "lint", local.BACKEND_COMPILE, "frontend-test",
                              local.TOOLING_TEST))

    def test_every_frontend_file_the_backend_reads_is_listed(self):
        build = (local.ROOT / "backend/pom.xml").read_text()
        resources = re.findall(r"<directory>\$\{project\.basedir}/\.\./(frontend/[^<]+)</directory>\s*"
                               r"<includes>\s*<include>([^<]+)</include>\s*</includes>", build)
        read = {f"{folder}/{file}" for folder, file in resources}
        self.assertEqual(len(resources), build.count("/../frontend"))
        for source in (local.ROOT / "backend/src").rglob("*.java"):
            read.update(re.findall(r'"\.\./(frontend/[^"]*)"', source.read_text()))
        self.assertEqual(read, local.FRONTEND_FILES_THE_BACKEND_READS)


class AnalysisTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.reports = Path(directory.name)
        analysis = local.server_analysis
        self.started = []
        real_popen = subprocess.Popen

        def start(*args, **kwargs):
            self.started.append(real_popen(*args, **kwargs))
            return self.started[-1]

        self.patch(analysis, "REPORTS", new=self.reports)
        self.patch(analysis, "LOCK", new=self.reports / "sonar-analysis.lock")
        isolate_heavy_check_turn(self)
        self.failure_record = isolate_failure_record(self)
        self.patch(local, "GATE_LOCK", new=heavy_check.GATE_LOCK)
        self.patch(subprocess, "Popen", side_effect=start)
        self.start_server = self.patch(analysis, "start_server")
        self.stop_server = self.patch(analysis, "stop_server")
        self.analyze = self.patch(analysis, "analyze")
        self.patch(local, "paths_changed_from_main", return_value=None)
        self.ide_check = self.patch(local.subprocess, "run")
        self.use(install=("true",), checks=("true",), browser=("true",), scan=("true",))

    def patch(self, target, name, **options):
        patcher = patch.object(target, name, **options)
        mock = patcher.start()
        self.addCleanup(patcher.stop)
        return mock

    def use(self, *, install=None, checks=None, browser=None, scan=None):
        for name, command in (("INSTALL", install), ("BROWSER_INSTALL", install), ("CHECKS_BEFORE_ANALYSIS", checks),
                              ("IDE_SCAN", scan)):
            if command:
                self.patch(local, name, new=command)
        if browser:
            self.patch(local, "browser_tests", return_value=browser)

    def process(self, command):
        return next(process for process in self.started if tuple(process.args) == command)

    def assert_server_removed(self):
        self.stop_server.assert_called_once_with(self.start_server.call_args.args[0])
        with local.server_analysis.analysis_lock():
            pass

    def test_gate_waits_for_the_gate_running_in_another_checkout(self):
        started_before_its_turn = []
        lock_file = fcntl.flock

        def finish_other_gate_once_this_one_waits(handle, operation):
            if operation == fcntl.LOCK_EX:
                started_before_its_turn.append(self.start_server.called)
                lock_file(other_checkout, fcntl.LOCK_UN)
            lock_file(handle, operation)

        with local.GATE_LOCK.open("w") as other_checkout:
            lock_file(other_checkout, fcntl.LOCK_EX)
            self.patch(fcntl, "flock", side_effect=finish_other_gate_once_this_one_waits)
            with patch("sys.stdout", new_callable=io.StringIO) as output:
                local.main()
        self.assertEqual(started_before_its_turn, [False])
        self.assertIn("Waiting for the quality gate running in another checkout.", output.getvalue())
        self.assert_server_removed()

    def test_gate_does_not_wait_for_its_own_lock(self):
        self.patch(heavy_check, "time").sleep.side_effect = AssertionError("the gate waited for itself")
        local.main()
        self.assert_server_removed()

    def test_gate_waits_only_a_limited_time_for_a_separate_heavy_check(self):
        started_while_waiting = []

        def pass_time(seconds):
            clock.monotonic.return_value += seconds
            started_while_waiting.append(self.start_server.called)

        with heavy_check.LOCK.open("w") as separate_check:
            fcntl.flock(separate_check, fcntl.LOCK_EX)
            clock = self.patch(heavy_check, "time")
            clock.monotonic.return_value = 0
            clock.sleep.side_effect = pass_time
            with patch("sys.stdout", new_callable=io.StringIO):
                local.main()
        self.assertEqual(clock.monotonic(), heavy_check.LONGEST_WAIT_SECONDS)
        self.assertNotIn(True, started_while_waiting)
        self.assert_server_removed()

    def test_termination_while_waiting_for_another_checkout_starts_nothing(self):
        def stop(signum, frame):
            raise SystemExit(128 + signal.SIGTERM)

        self.addCleanup(signal.signal, signal.SIGALRM, signal.signal(signal.SIGALRM, stop))
        self.addCleanup(signal.setitimer, signal.ITIMER_REAL, 0)
        with local.GATE_LOCK.open("w") as other_checkout:
            fcntl.flock(other_checkout, fcntl.LOCK_EX)
            signal.setitimer(signal.ITIMER_REAL, 0.2)
            with patch("sys.stdout", new_callable=io.StringIO), self.assertRaises(SystemExit):
                local.main()
        self.start_server.assert_not_called()
        with local.server_analysis.analysis_lock():
            pass

    def test_failed_install_removes_the_server_and_starts_nothing_else(self):
        self.use(install=("false",))
        with self.assertRaises(subprocess.CalledProcessError):
            local.main()
        self.assertEqual([tuple(process.args) for process in self.started], [("false",)])
        self.assert_server_removed()

    def test_failed_checks_stop_the_running_browser_tests_before_the_analyses_start(self):
        self.use(checks=("false",), browser=("sleep", "60"), scan=("true", "ide scan"))
        with self.assertRaises(subprocess.CalledProcessError) as failure:
            local.main()
        self.assertEqual(failure.exception.cmd, ("false",))
        self.assertEqual([tuple(process.args) for process in self.started],
                         [("true",), ("true",), ("sleep", "60"), ("false",)])
        self.assertEqual(self.process(("sleep", "60")).returncode, STOPPED)
        self.analyze.assert_not_called()
        self.assert_server_removed()

    def test_the_checks_follow_what_the_branch_changed(self):
        self.use(checks=("true", local.BACKEND_TEST))
        self.patch(local, "paths_changed_from_main", return_value={"frontend/src/App.tsx"})
        with patch("sys.stdout", new=io.StringIO()):
            local.main()
        self.process(("true", local.BACKEND_COMPILE))

    def test_failed_browser_tests_stop_the_running_checks(self):
        self.use(checks=("sleep", "60"), browser=("false",))
        with self.assertRaises(subprocess.CalledProcessError) as failure:
            local.main()
        self.assertEqual(failure.exception.cmd, ("false",))
        self.assertEqual(self.process(("sleep", "60")).returncode, STOPPED)
        self.analyze.assert_not_called()
        self.assert_server_removed()

    def test_termination_while_checks_and_browser_tests_run_stops_both(self):
        self.use(checks=("sleep", "60"), browser=("sleep", "61"))
        self.patch(local, "time").sleep.side_effect = SystemExit(128 + signal.SIGTERM)
        with self.assertRaises(SystemExit):
            local.main()
        self.assertEqual(self.process(("sleep", "60")).returncode, STOPPED)
        self.assertEqual(self.process(("sleep", "61")).returncode, STOPPED)
        self.assert_server_removed()

    def test_failed_ide_scan_stops_the_browser_tests_and_shows_the_scan_output(self):
        self.use(browser=("sleep", "60"), scan=("sh", "-c", "echo engine stopped; exit 3"))
        with patch("sys.stdout", new_callable=io.StringIO) as printed, self.assertRaises(SystemExit) as failure:
            local.main()
        self.assertEqual(failure.exception.code, 3)
        self.assertIn("engine stopped", printed.getvalue())
        self.assertEqual(self.process(("sleep", "60")).returncode, STOPPED)
        self.ide_check.assert_not_called()
        self.assert_server_removed()

    def browser_failing_after_the_analysis(self):
        analyzed = self.reports / "analyzed"
        self.analyze.side_effect = lambda container: analyzed.touch()
        return "sh", "-c", f"while [ ! -e '{analyzed}' ]; do sleep 0.05; done; exit 1"

    def test_browser_failure_after_the_analysis_fails_the_gate(self):
        browser = self.browser_failing_after_the_analysis()
        self.use(browser=browser)
        with self.assertRaises(subprocess.CalledProcessError) as failure:
            local.main()
        self.assertEqual(failure.exception.cmd, browser)
        self.ide_check.assert_not_called()
        self.assert_server_removed()

    def test_browser_failure_stops_the_ide_scan_still_running(self):
        browser = self.browser_failing_after_the_analysis()
        self.use(browser=browser, scan=("sleep", "62"))
        with self.assertRaises(subprocess.CalledProcessError) as failure:
            local.main()
        self.assertEqual(failure.exception.cmd, browser)
        self.assertEqual(self.process(("sleep", "62")).returncode, STOPPED)
        self.ide_check.assert_not_called()
        self.assert_server_removed()

    def test_failed_analysis_stops_the_browser_tests_and_ide_scan(self):
        self.use(browser=("sleep", "61"), scan=("sleep", "62"))
        self.analyze.side_effect = RuntimeError("SonarQube analysis or quality gate failed")
        with self.assertRaises(RuntimeError):
            local.main()
        for command in (("sleep", "61"), ("sleep", "62")):
            self.assertEqual(self.process(command).returncode, STOPPED)
        self.ide_check.assert_not_called()
        self.assert_server_removed()

    def use_checkout_with_a_failed_report(self):
        checkout = Path(tempfile.mkdtemp(dir=self.reports))
        for report in (BROWSER_REPORT, BACKEND_REPORT):
            (checkout / report).parent.mkdir(parents=True)
        (checkout / "failed.xml").write_text(PLAYWRIGHT_REPORT)
        self.set_written(checkout / "failed.xml", seconds_from_now=60)
        self.patch(local, "ROOT", new=checkout)
        self.patch(gate_failures, "git", return_value="feature/aces")
        return checkout

    def set_written(self, file, *, seconds_from_now):
        written = time.time() + seconds_from_now
        os.utime(file, (written, written))

    def report_a_failure(self, report):
        return f"cp -p '{local.ROOT}/failed.xml' '{local.ROOT}/{report}'; exit 1"

    def report_a_failure_once_stopped(self, report):
        return f"trap \"{self.report_a_failure(report)}\" TERM; touch '{local.ROOT}/running'; sleep 60 & wait"

    def fail_once(self, file):
        return "sh", "-c", f"while [ ! -e '{local.ROOT}/{file}' ]; do sleep 0.05; done; exit 1"

    def stop_gate(self, error=subprocess.CalledProcessError):
        with patch("sys.stdout", new_callable=io.StringIO), self.assertRaises(error) as stopped:
            local.main()
        self.assert_server_removed()
        return stopped.exception

    def test_a_failed_test_is_shown_with_the_error_and_recorded_even_when_the_record_is_damaged(self):
        self.use_checkout_with_a_failed_report()
        browser = ("sh", "-c", self.report_a_failure(BROWSER_REPORT))
        self.use(checks=("sleep", "60"), browser=browser)
        self.failure_record.parent.mkdir()
        self.failure_record.write_text("damaged")
        error = self.stop_gate()
        self.assertEqual(error.cmd, browser)
        self.assertIn("navigation.spec.ts › phone navigation › opens every tab", error.__notes__[0])
        self.assertIn('"branch": "feature/aces"', self.failure_record.read_text())

    def test_a_browser_test_that_fails_because_another_step_stopped_the_gate_is_not_recorded(self):
        checkout = self.use_checkout_with_a_failed_report()
        self.use(browser=("sh", "-c", self.report_a_failure_once_stopped(BROWSER_REPORT)),
                 checks=self.fail_once("running"))
        self.stop_gate()
        self.assertTrue((checkout / BROWSER_REPORT).exists())
        self.assertFalse(self.failure_record.exists())

    def test_a_backend_test_that_fails_because_another_step_stopped_the_gate_is_not_recorded(self):
        checkout = self.use_checkout_with_a_failed_report()
        self.use(checks=("sh", "-c", self.report_a_failure_once_stopped(BACKEND_REPORT)),
                 browser=self.fail_once("running"))
        self.stop_gate()
        self.assertTrue((checkout / BACKEND_REPORT).exists())
        self.assertFalse(self.failure_record.exists())

    def test_a_report_left_by_an_earlier_run_is_not_recorded(self):
        checkout = self.use_checkout_with_a_failed_report()
        left_over = (checkout / "failed.xml").rename(checkout / BROWSER_REPORT)
        self.set_written(left_over, seconds_from_now=-60)
        self.use(browser=("false",))
        self.stop_gate()
        self.assertFalse(self.failure_record.exists())

    def test_a_browser_test_that_failed_before_the_analysis_did_is_recorded(self):
        checkout = self.use_checkout_with_a_failed_report()

        def fail_after_the_browser_tests(container):
            (checkout / "analyzing").touch()
            self.process(browser).wait(timeout=30)
            raise RuntimeError("SonarQube analysis or quality gate failed")

        browser = ("sh", "-c", f"while [ ! -e '{checkout}/analyzing' ]; do sleep 0.05; done; "
                               + self.report_a_failure(BROWSER_REPORT))
        self.use(browser=browser)
        self.analyze.side_effect = fail_after_the_browser_tests
        self.stop_gate(RuntimeError)
        self.assertTrue(self.failure_record.exists())

    def test_a_passing_gate_records_nothing(self):
        checkout = self.use_checkout_with_a_failed_report()
        (checkout / "failed.xml").rename(checkout / BROWSER_REPORT)
        local.main()
        self.assertFalse(self.failure_record.exists())

    def test_passing_gate_checks_the_ide_scan_after_both_analyses_under_the_lock(self):
        lock_held = []

        def check_lock(*args, **kwargs):
            try:
                with local.server_analysis.analysis_lock():
                    lock_held.append(False)
            except SystemExit:
                lock_held.append(True)

        self.ide_check.side_effect = check_lock
        local.main()
        self.analyze.assert_called_once_with(self.start_server.call_args.args[0])
        self.assertEqual(lock_held, [True])
        self.assert_server_removed()


if __name__ == "__main__":
    unittest.main()
