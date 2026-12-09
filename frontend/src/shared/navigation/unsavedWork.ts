const holders = new Set<() => boolean>();

export function holdUnsavedWork(unsaved: () => boolean): () => void {
  holders.add(unsaved);
  return () => {
    holders.delete(unsaved);
  };
}

export function unsavedWorkHeld(): boolean {
  return Array.from(holders).some(heldOrUnknown);
}

function heldOrUnknown(unsaved: () => boolean) {
  try {
    return unsaved();
  } catch {
    return true;
  }
}
