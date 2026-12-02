export type ToastTone = 'success' | 'info' | 'warning' | 'error' | 'pending';

export type ToastMessage = Readonly<{
  tone: ToastTone;
  title: string;
  detail?: string;
  focusTitle?: boolean;
  deadlineAt?: number;
  keepActionVisible?: boolean;
  onUserDismiss?: () => void;
  dialog?: 'workspace-sheet' | 'deck-actions-dialog';
  action?: Readonly<{
    label: string;
    run: () => void | Promise<void>;
    focus?: boolean;
    prominent?: boolean;
  }>;
}>;

export type ToastEntry = Readonly<{ id: number; message: ToastMessage; dismiss: () => void; expiresAt?: number }>;

export const TOAST_DURATION_MS = 6_000;

export function createToastStore() {
  let nextId = 0;
  let entries: readonly ToastEntry[] = [];
  const listeners = new Set<() => void>();

  function publish(nextEntries: readonly ToastEntry[]) {
    entries = nextEntries;
    listeners.forEach((listener) => listener());
  }

  function show(message: ToastMessage) {
    const id = ++nextId;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    function dismiss() {
      clearTimeout(expiry);
      const remaining = entries.filter((entry) => entry.id !== id);
      if (remaining.length !== entries.length) publish(remaining);
    }

    function schedule(message: ToastMessage): ToastEntry {
      clearTimeout(expiry);
      if (message.deadlineAt === undefined && (message.action || message.tone === 'pending')) {
        return { id, message, dismiss };
      }
      const duration =
        message.deadlineAt === undefined ? TOAST_DURATION_MS : Math.max(0, message.deadlineAt - Date.now());
      const expiresAt = performance.now() + duration;
      expiry = setTimeout(dismiss, duration);
      return { id, message, dismiss, expiresAt };
    }

    publish([...entries, schedule(message)]);
    return {
      update(nextMessage: ToastMessage) {
        if (!entries.some((entry) => entry.id === id)) return;
        const updated = schedule(nextMessage);
        publish(entries.map((entry) => (entry.id === id ? updated : entry)));
      },
      dismiss,
    };
  }

  return {
    show,
    getSnapshot: () => entries,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const toast = createToastStore();
