import { expect, it, vi } from 'vitest';
import { createToastStore, TOAST_DURATION_MS } from './toast';

it('replaces pending feedback by ID without changing the other notifications', () => {
  const store = createToastStore();
  const first = store.show({ tone: 'pending', title: 'Importing cards…' });
  store.show({ tone: 'success', title: 'Deck renamed.' });
  const [pending, renamed] = store.getSnapshot();

  first.update({ tone: 'success', title: '3 cards imported.' });

  expect(store.getSnapshot()).toEqual([
    {
      id: pending.id,
      message: { tone: 'success', title: '3 cards imported.' },
      dismiss: first.dismiss,
      expiresAt: expect.any(Number),
    },
    renamed,
  ]);
});

it('ignores late updates to dismissed notifications and stops notifying removed listeners', () => {
  const store = createToastStore();
  const listener = vi.fn();
  const unsubscribe = store.subscribe(listener);
  const first = store.show({ tone: 'pending', title: 'Importing cards…' });
  first.dismiss();
  const empty = store.getSnapshot();

  first.update({ tone: 'success', title: '3 cards imported.' });
  first.dismiss();

  expect(store.getSnapshot()).toBe(empty);
  expect(empty).toEqual([]);
  expect(listener).toHaveBeenCalledTimes(2);

  unsubscribe();
  store.show({ tone: 'info', title: 'Deck paused.' });

  expect(listener).toHaveBeenCalledTimes(2);
});

it('expires a confirmed result while preserving unresolved and actionable feedback', () => {
  vi.useFakeTimers();
  try {
    const store = createToastStore();
    const pending = store.show({ tone: 'pending', title: 'Checking cards…' });
    const undo = store.show({ tone: 'info', title: 'Removed a card.', action: { label: 'Undo', run: vi.fn() } });

    vi.advanceTimersByTime(6_000);
    expect(store.getSnapshot()).toHaveLength(2);
    expect(store.getSnapshot().every((entry) => entry.expiresAt === undefined)).toBe(true);

    pending.update({ tone: 'success', title: 'Cards checked.' });
    expect(store.getSnapshot()[0].expiresAt).toBe(performance.now() + TOAST_DURATION_MS);

    vi.advanceTimersByTime(6_000);

    expect(store.getSnapshot().map(({ message }) => message.title)).toEqual(['Removed a card.']);
    undo.dismiss();
    expect(store.getSnapshot()).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

it('uses the same six-second timeout for every non-actionable result', () => {
  vi.useFakeTimers();
  try {
    const store = createToastStore();
    store.show({ tone: 'success', title: 'Card saved.' });
    store.show({ tone: 'info', title: 'Deck paused.' });
    store.show({ tone: 'warning', title: 'Couldn’t confirm the import.' });
    store.show({ tone: 'error', title: 'Couldn’t load more cards.' });

    vi.advanceTimersByTime(5_999);
    expect(store.getSnapshot()).toHaveLength(4);

    vi.advanceTimersByTime(1);
    expect(store.getSnapshot()).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});
