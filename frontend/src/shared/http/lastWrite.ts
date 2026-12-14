const LAST_WRITE_KEY = 'revue.last-write';

export function noteWrite() {
  try {
    localStorage.setItem(LAST_WRITE_KEY, String(Date.now()));
  } catch {
    // Storage is optional; other tabs then refresh on the usual schedule.
  }
}

/** The time a write from any tab of this browser last finished, so other tabs can tell that their answers are old. */
export function lastWriteTime() {
  try {
    return Number(localStorage.getItem(LAST_WRITE_KEY)) || 0;
  } catch {
    return 0;
  }
}
