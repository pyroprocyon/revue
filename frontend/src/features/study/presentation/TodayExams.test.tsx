import { screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { jsonResponse, renderApp } from '../../../test/renderApp';

const dialogs = vi.hoisted(() => ({ loaded: false }));
vi.mock('./ExamDialogs', async (importOriginal) => {
  dialogs.loaded = true;
  return importOriginal();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('downloads the exam dialogs only after Today’s font has loaded', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-16T01:00:00Z') });
  let fontsLoaded = () => {};
  const ready = new Promise<void>((resolve) => {
    fontsLoaded = resolve;
  });
  vi.stubGlobal('fetch', async (path: string) => {
    if (path === '/api/v1/me/exams')
      return jsonResponse(200, {
        today: '2026-12-16',
        latestDate: '2027-12-16',
        exams: [],
        choices: [{ id: 'deck-1', title: 'Cell Biology', savedReviewer: false, paused: false, hasCards: true }],
        nearest: null,
        nextStartDay: null,
      });
    if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
    if (path === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
    if (path.startsWith('/api/v1/cards/due'))
      return jsonResponse(200, {
        totalCards: 8,
        availableCards: 8,
        dueCards: 8,
        newCards: 0,
        nextReviewDate: null,
        cards: [],
      });
    return jsonResponse(404);
  });
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready } });
  try {
    renderApp('/today');
    await screen.findByRole('button', { name: /^Add a quiz or exam date/ });
    await vi.advanceTimersByTimeAsync(100);
    expect(dialogs.loaded).toBe(false);

    fontsLoaded();
    await waitFor(() => expect(dialogs.loaded).toBe(true));
  } finally {
    Reflect.deleteProperty(document, 'fonts');
  }
});
