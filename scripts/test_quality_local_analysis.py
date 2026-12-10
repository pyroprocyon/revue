import fcntl
import importlib.util
import io
from pathlib import Path
import signal
import subprocess
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "quality_local_analysis", Path(__file__).with_name("quality-local-analysis.py"))
local = importlib.util.module_from_spec(spec)
spec.loader.exec_module(local)

STOPPED = -signal.SIGTERM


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
                plan = subprocess.run(("make", "-n", "--no-print-directory", target), cwd=local.ROOT,
                                      capture_output=True, text=True, check=True).stdout
                self.assertNotIn("npm ci", plan)
                self.assertEqual(plan.strip().splitlines()[-1], launcher)

    def test_check_groups_together_run_make_check_without_reinstalling_packages(self):
        def plan(command):
            dry_run = (command[0], "-n", "--no-print-directory", *command[1:])
            return subprocess.run(dry_run, cwd=local.ROOT, capture_output=True, text=True, check=True).stdout

        before, during = plan(local.CHECKS_BEFORE_ANALYSIS), plan(local.CHECKS_DURING_ANALYSIS)
        whole = plan((*local.WITHOUT_REINSTALL, "check"))
        self.assertEqual(sorted((before + during).splitlines()), sorted(whole.splitlines()))
        self.assertNotIn("npm ci", whole)
        for part in ("./mvnw verify", "npm run build"):
            self.assertIn(part, before)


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
        self.patch(local, "MACHINE_LOCK", new=self.reports / "quality-gate.lock")
        self.patch(subprocess, "Popen", side_effect=start)
        self.start_server = self.patch(analysis, "start_server")
        self.stop_server = self.patch(analysis, "stop_server")
        self.analyze = self.patch(analysis, "analyze")
        self.ide_check = self.patch(local.subprocess, "run")
        self.use(install=("true",), checks=("true",), checks_during_analysis=("true",), browser=("true",),
                 scan=("true",))

    def patch(self, target, name, **options):
        patcher = patch.object(target, name, **options)
        mock = patcher.start()
        self.addCleanup(patcher.stop)
        return mock

    def use(self, *, install=None, checks=None, checks_during_analysis=None, browser=None, scan=None):
        for name, command in (("INSTALL", install), ("BROWSER_INSTALL", install), ("CHECKS_BEFORE_ANALYSIS", checks),
                              ("CHECKS_DURING_ANALYSIS", checks_during_analysis), ("IDE_SCAN", scan)):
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

        with local.MACHINE_LOCK.open("w") as other_checkout:
            lock_file(other_checkout, fcntl.LOCK_EX)
            self.patch(fcntl, "flock", side_effect=finish_other_gate_once_this_one_waits)
            with patch("sys.stdout", new_callable=io.StringIO) as output:
                local.main()
        self.assertEqual(started_before_its_turn, [False])
        self.assertIn("Waiting for the quality gate running in another checkout.", output.getvalue())
        self.assert_server_removed()

    def test_termination_while_waiting_for_another_checkout_starts_nothing(self):
        def stop(signum, frame):
            raise SystemExit(128 + signal.SIGTERM)

        self.addCleanup(signal.signal, signal.SIGALRM, signal.signal(signal.SIGALRM, stop))
        self.addCleanup(signal.setitimer, signal.ITIMER_REAL, 0)
        with local.MACHINE_LOCK.open("w") as other_checkout:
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

    def test_failed_checks_stop_the_running_browser_tests_before_later_checks_start(self):
        self.use(checks=("false",), checks_during_analysis=("true", "later checks"), browser=("sleep", "60"),
                 scan=("true", "ide scan"))
        with self.assertRaises(subprocess.CalledProcessError) as failure:
            local.main()
        self.assertEqual(failure.exception.cmd, ("false",))
        self.assertEqual([tuple(process.args) for process in self.started],
                         [("true",), ("true",), ("sleep", "60"), ("false",)])
        self.assertEqual(self.process(("sleep", "60")).returncode, STOPPED)
        self.analyze.assert_not_called()
        self.assert_server_removed()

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

    def test_analysis_starts_before_later_checks_and_their_failure_stops_the_rest(self):
        self.use(checks_during_analysis=("false",), browser=("sleep", "60"), scan=("sleep", "62"))
        with self.assertRaises(subprocess.CalledProcessError) as failure:
            local.main()
        self.assertEqual(failure.exception.cmd, ("false",))
        self.analyze.assert_called_once_with(self.start_server.call_args.args[0])
        self.assertEqual(self.process(("sleep", "60")).returncode, STOPPED)
        self.assertEqual(self.process(("sleep", "62")).returncode, STOPPED)
        self.ide_check.assert_not_called()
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

    def test_browser_failure_stops_the_later_checks_still_running(self):
        browser = self.browser_failing_after_the_analysis()
        self.use(checks_during_analysis=("sleep", "60"), browser=browser)
        with self.assertRaises(subprocess.CalledProcessError) as failure:
            local.main()
        self.assertEqual(failure.exception.cmd, browser)
        self.assertEqual(self.process(("sleep", "60")).returncode, STOPPED)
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

    def test_failed_analysis_stops_the_browser_tests_later_checks_and_ide_scan(self):
        self.use(checks_during_analysis=("sleep", "60"), browser=("sleep", "61"), scan=("sleep", "62"))
        self.analyze.side_effect = RuntimeError("SonarQube analysis or quality gate failed")
        with self.assertRaises(RuntimeError):
            local.main()
        for command in (("sleep", "60"), ("sleep", "61"), ("sleep", "62")):
            self.assertEqual(self.process(command).returncode, STOPPED)
        self.ide_check.assert_not_called()
        self.assert_server_removed()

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
