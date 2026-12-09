import { afterEach, describe, expect, it, vi } from 'vitest';
import { httpReviews } from './httpReviews';
import { LEARNER_HEADER, studyQueuePath } from '../../../shared/http/collectionReadPaths';

describe('httpReviews', () => {
  afterEach(() => {
    delete window.revueCollectionStartup;
    delete window.revueStartupRequestTimes;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('names the learner on each queue read, so the server refuses a queue for another account', async () => {
    const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(Response.json({ cards: [] })));
    vi.stubGlobal('fetch', fetcher);

    await httpReviews.queue('ana', { topic: 'deck-1', includeNew: true });

    expect(fetcher).toHaveBeenCalledWith(
      studyQueuePath({ topic: 'deck-1', includeNew: true }, false),
      expect.objectContaining({ headers: { [LEARNER_HEADER]: 'ana' } }),
    );
  });

  it('counts the recovery wait from the app’s own request when the page head sent none', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 10_000 });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        vi.setSystemTime(13_000);
        return Promise.resolve(Response.json({ cards: [], recoveryRefreshAfterMs: 60_000 }));
      }),
    );

    const queue = await httpReviews.queue('ana', undefined, true);

    expect(queue.recoveryRefreshAfterMs).toBe(57_000);
  });

  it('counts the recovery wait from when the page head sent the read', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 10_000 });
    const response = Response.json({ cards: [], recoveryRefreshAfterMs: 60_000 });
    window.revueStartupRequestTimes = new WeakMap([[response, 4_000]]);
    window.revueCollectionStartup = (_, username) =>
      username === 'ana' ? { controller: new AbortController(), response: Promise.resolve(response) } : undefined;

    const queue = await httpReviews.queue('ana', undefined, true);

    expect(queue.recoveryRefreshAfterMs).toBe(54_000);
  });
});
