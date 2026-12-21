import { DECK_UNDO_KEY } from '../../../shared/navigation/learnerBrowserData';
import { sessionSnapshot } from '../../../shared/navigation/sessionChanges';

const hintChanges = new EventTarget();

export function onUndoHintChange(listener: () => void) {
  hintChanges.addEventListener('change', listener);
  return () => hintChanges.removeEventListener('change', listener);
}

type UndoHint = {
  session: string;
  expiresAt: number;
  pending: Record<string, number>;
  dismissed?: Record<string, number>;
};

export function readUndoHint(session: string): UndoHint {
  const empty: UndoHint = { session, expiresAt: 0, pending: {} };
  try {
    const value = JSON.parse(sessionStorage.getItem(DECK_UNDO_KEY) ?? 'null') as UndoHint | null;
    if (value?.session !== session) return empty;
    return { ...value, pending: value.pending ?? {} };
  } catch {
    return empty;
  }
}

export function hasDeckUndoRecovery() {
  const { expiresAt, pending } = readUndoHint(sessionSnapshot());
  return expiresAt > Date.now() || Object.keys(pending).length > 0;
}

export function writeUndoHint(hint: UndoHint) {
  try {
    sessionStorage.setItem(DECK_UNDO_KEY, JSON.stringify(hint));
  } catch {
    // Library can discover outstanding deletions from its normal server response.
  }
  hintChanges.dispatchEvent(new Event('change'));
}
