import contextlib
import os
import signal
import subprocess
import time


@contextlib.contextmanager
def defer_signals():
    handlers = {}
    pending = []

    def remember(signum, _frame):
        pending.append(signum)

    for signum in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        if callable(signal.getsignal(signum)):
            handlers[signum] = signal.signal(signum, remember)
    try:
        yield
    finally:
        for signum, handler in handlers.items():
            signal.signal(signum, handler)
        for signum in pending:
            signal.raise_signal(signum)


def exit_on_stop_signals():
    """Exits on the first stop signal and ignores later ones, because a closing terminal sends SIGHUP twice and the
    second one must not interrupt cleanup. A hangup that nohup already ignores stays ignored."""
    stop_signals = [signal.SIGINT, signal.SIGTERM]
    if signal.getsignal(signal.SIGHUP) != signal.SIG_IGN:
        stop_signals.append(signal.SIGHUP)

    def exit_once(signum, _frame):
        for stop_signal in stop_signals:
            signal.signal(stop_signal, signal.SIG_IGN)
        raise SystemExit(128 + signum)

    for stop_signal in stop_signals:
        signal.signal(stop_signal, exit_once)


@contextlib.contextmanager
def process_group(command, *, grace_seconds=30, stop_signal=signal.SIGTERM, **options):
    """Runs a command in its own process group. Leaving the block, even on cancellation, stops whatever still runs in
    that group and waits for all of it to exit, so the checkout lock is never released while it runs."""
    process = None
    try:
        with defer_signals():
            process = subprocess.Popen(command, start_new_session=True, **options)
        yield process
    finally:
        if process is not None:
            with defer_signals():
                stop_group(process, grace_seconds, stop_signal=stop_signal)


def stop_group(process, grace_seconds=30, *, stop_signal=signal.SIGTERM):
    signal_group(process.pid, stop_signal)
    deadline = time.monotonic() + grace_seconds
    while process.poll() is None or group_running(process.pid):
        if time.monotonic() > deadline:
            signal_group(process.pid, signal.SIGKILL)
        time.sleep(0.05)


def group_running(group):
    try:
        os.killpg(group, 0)
    except ProcessLookupError:
        return False
    return True


def signal_group(group, signum):
    with contextlib.suppress(ProcessLookupError):
        os.killpg(group, signum)


def run_stoppable(command, **options):
    with process_group(command, **options) as process:
        if process.wait():
            raise subprocess.CalledProcessError(process.returncode, command)
