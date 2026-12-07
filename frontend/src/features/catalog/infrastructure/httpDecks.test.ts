import { afterEach, describe, expect, it, vi } from 'vitest';
import { httpDecks } from './httpDecks';
import { jsonResponse } from '../../../test/renderApp';

describe('deck transport', () => {
  afterEach(() => {
    delete window.revueCollectionStartup;
    delete window.revueStartupRequestTimes;
  });

  it('times a startup deck list from its own request, so Undo never outlasts the server deadline', async () => {
    const requestedAt = Date.now() - 2_000;
    const startupList = jsonResponse(200, {
      items: [],
      serverTime: '2026-12-06T08:00:00Z',
      undoableDeletions: [{ requestId: 'r1', deckIds: ['7'], restored: false, undoUntil: '2026-12-06T08:01:00Z' }],
    });
    window.revueStartupRequestTimes = new WeakMap([[startupList, requestedAt]]);
    window.revueCollectionStartup = () => ({
      controller: new AbortController(),
      response: Promise.resolve(startupList),
    });
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);

    const { undoableDeletions } = await httpDecks.list('learner');

    expect(fetcher).not.toHaveBeenCalled();
    expect(undoableDeletions[0].expiresAt).toBe(requestedAt + 60_000);
  });
});
