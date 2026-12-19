#!/usr/bin/env python3
"""Lets one heavy local check run at a time on this machine, across every checkout.

Usage: heavy_check.py COMMAND [ARG ...]
"""

import contextlib
import fcntl
import os
import shutil
import sys
import time

from local_docker import CACHE

LOCK = CACHE / "heavy-check.lock"
GATE_LOCK = CACHE / "quality-gate.lock"
TURN_HELD = "REVUE_HEAVY_CHECK_TURN_HELD"
LONGEST_WAIT_SECONDS = 5 * 60
RETRY_SECONDS = 1


@contextlib.contextmanager
def heavy_check_turn(*, holds_gate_lock=False):
    """Waits for the machine's turn, then starts without it once the longest wait has passed.

    On December 19, 2026, the full gate and a second three-worker browser run filled WSL's 16 GB of memory and 2 GB of
    swap, and WSL restarted.
    """
    if TURN_HELD in os.environ:
        yield None
        return
    LOCK.parent.mkdir(parents=True, exist_ok=True)
    with LOCK.open("w") as lock:
        wait_for_turn(lock, holds_gate_lock)
        os.environ[TURN_HELD] = "1"
        try:
            yield lock
        finally:
            del os.environ[TURN_HELD]


def wait_for_turn(lock, holds_gate_lock):
    if took_turn(lock, holds_gate_lock):
        return
    print(f"Waiting for up to {LONGEST_WAIT_SECONDS // 60} minutes: another heavy check is running on this machine.",
          flush=True)
    deadline = time.monotonic() + LONGEST_WAIT_SECONDS
    while time.monotonic() < deadline:
        time.sleep(RETRY_SECONDS)
        if took_turn(lock, holds_gate_lock):
            return
    # After waiting only for a gate, this lock is free, and holding it lets later checks see this one.
    locked(lock, fcntl.LOCK_EX)
    print("The other heavy check is still running. Starting beside it, so memory may run short.", flush=True)


def took_turn(lock, holds_gate_lock):
    return (holds_gate_lock or no_gate_is_running()) and locked(lock, fcntl.LOCK_EX)


def no_gate_is_running():
    """A gate that started beside another check after its longest wait holds only the gate lock."""
    with GATE_LOCK.open("a") as gate_lock:
        return locked(gate_lock, fcntl.LOCK_SH)


def locked(lock, mode):
    try:
        fcntl.flock(lock, mode | fcntl.LOCK_NB)
    except BlockingIOError:
        return False
    return True


def become_heavy_check(command):
    """Replaces this process, so the lock stays held until the last process the command started has ended."""
    if not command:
        raise SystemExit("Usage: heavy_check.py COMMAND [ARG ...]")
    if shutil.which(command[0]) is None:
        raise SystemExit(f"Command not found: {command[0]}")
    with heavy_check_turn() as lock:
        if lock:
            os.set_inheritable(lock.fileno(), True)
        os.execvp(command[0], command)


if __name__ == "__main__":
    become_heavy_check(sys.argv[1:])
