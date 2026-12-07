import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPositiveLongId } from '../navigation/paths';
import { SESSION_REVISION_KEY, SIGNED_IN_HINT_KEY } from '../navigation/signedInHint';
import {
  ACCOUNT_PROFILE_PATH,
  DECK_LIST_PATH,
  LEARNER_HEADER,
  cardBrowserQuery,
  cardsReadPath,
  collectionPath,
  libraryShelfQuery,
  savedSetsReadPath,
} from './collectionReadPaths';
import { startCollectionReads, takeCollectionStartup } from './collectionStartup';
import { PUBLIC_SESSION_PATH, REVIEWER_PREVIEW_META, trialCardsPath } from './publicReadPaths';
import { startPublicReads, takePublicStartup } from './publicStartup';
import { sameOriginPublicRead } from './sameOriginRequest';

const SAVED_SETS_PATH = savedSetsReadPath(50, undefined, 'active');

function stubFetch(answer: (path: string) => Promise<Response> = () => new Promise(() => {})) {
  const signals = new Map<string, AbortSignal>();
  const fetcher = vi.fn((path: string, init: RequestInit) => {
    signals.set(path, init.signal!);
    return answer(path);
  });
  vi.stubGlobal('fetch', fetcher);
  return { fetcher, signals };
}

function startLibraryReads() {
  startCollectionReads(
    {
      signedInHint: SIGNED_IN_HINT_KEY,
      revisionKey: SESSION_REVISION_KEY,
      profilePath: ACCOUNT_PROFILE_PATH,
      learnerHeader: LEARNER_HEADER,
      deckPattern: '^/decks/([1-9][0-9]{0,18})$',
      libraryPath: '/library',
      deckListPath: DECK_LIST_PATH,
      savedSetLimit: 50,
    },
    {
      validId: isPositiveLongId,
      collection: collectionPath,
      cards: cardsReadPath,
      query: cardBrowserQuery,
      shelf: libraryShelfQuery,
      savedSets: savedSetsReadPath,
    },
  );
}

function startSetReads() {
  startPublicReads(
    {
      revisionKey: SESSION_REVISION_KEY,
      sessionPath: PUBLIC_SESSION_PATH,
      publicPatterns: ['^/sets/[^/]+$', '^/s/[^/]+$', '^/sets/[^/]+/try$'],
      setPreviewPattern: '^/sets/([^/]+)$',
      sharedSetPattern: '^/s/([^/]+)$',
      trialPattern: '^/sets/([^/]+)/try$',
      previewMetaName: REVIEWER_PREVIEW_META,
    },
    { trialCards: trialCardsPath },
  );
}

function showReviewerPreview(preview: { setKey: string; shareCode?: string; trialAvailable: boolean }) {
  const meta = document.createElement('meta');
  meta.name = REVIEWER_PREVIEW_META;
  meta.content = JSON.stringify(preview);
  document.head.append(meta);
}

function abortedWhen(signal: AbortSignal) {
  return new Promise<undefined>((resolve) => signal.addEventListener('abort', () => resolve(undefined)));
}

describe('startup reads', () => {
  afterEach(() => {
    window.dispatchEvent(new Event('pagehide'));
    document.querySelector(`meta[name="${REVIEWER_PREVIEW_META}"]`)?.remove();
    delete window.revuePublicStartup;
    delete window.revueCollectionStartup;
    localStorage.clear();
    history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

  it('keeps reading a public answer the app has taken when the learner switches tabs', () => {
    history.replaceState(null, '', '/sets/demo/try');
    const { signals } = stubFetch();
    startSetReads();

    expect(takePublicStartup(trialCardsPath('demo'))).toBeDefined();
    document.dispatchEvent(new Event('visibilitychange'));

    expect(signals.get(trialCardsPath('demo'))?.aborted).toBe(false);
    expect(signals.get(PUBLIC_SESSION_PATH)?.aborted).toBe(true);
    expect(takePublicStartup(PUBLIC_SESSION_PATH)).toBeUndefined();
  });

  it('uses a shelf answer the app has taken when the learner switches tabs', async () => {
    history.replaceState(null, '', '/library');
    localStorage.setItem(SIGNED_IN_HINT_KEY, 'true');
    let answerShelf!: (response: Response) => void;
    const shelf = new Promise<Response>((resolve) => {
      answerShelf = resolve;
    });
    const { fetcher, signals } = stubFetch((path) => {
      if (path === ACCOUNT_PROFILE_PATH) return Promise.resolve(Response.json({ username: 'ana' }));
      return path === SAVED_SETS_PATH ? shelf : new Promise(() => {});
    });
    startLibraryReads();

    await takeCollectionStartup(ACCOUNT_PROFILE_PATH)?.response;
    await vi.waitFor(() => expect(signals.has(SAVED_SETS_PATH)).toBe(true));
    const taken = takeCollectionStartup(SAVED_SETS_PATH, 'ana');
    document.dispatchEvent(new Event('visibilitychange'));
    const answer = Response.json({ items: [], nextCursor: null });
    answerShelf(answer);

    expect(await taken?.response).toBe(answer);
    expect(signals.get(SAVED_SETS_PATH)?.aborted).toBe(false);
    expect(signals.get(DECK_LIST_PATH)?.aborted).toBe(true);
    expect(fetcher.mock.calls.filter(([path]) => path === SAVED_SETS_PATH)).toHaveLength(1);
  });

  it.each([
    ['offers a trial', { setKey: 'demo', trialAvailable: true }, true],
    ['offers no trial', { setKey: 'demo', trialAvailable: false }, false],
    ['describes another set', { setKey: 'other', trialAvailable: true }, false],
    ['is missing', undefined, false],
  ])('reads set preview trial cards early only when its reviewer tag %s', (_, preview, expected) => {
    history.replaceState(null, '', '/sets/demo');
    if (preview) showReviewerPreview(preview);
    const { signals } = stubFetch();
    startSetReads();

    expect(signals.has(PUBLIC_SESSION_PATH)).toBe(true);
    expect(signals.has(trialCardsPath('demo'))).toBe(expected);
  });

  it.each([
    ['offers a trial', { setKey: 'demo', shareCode: 'ab3x9', trialAvailable: true }, true],
    ['offers no trial', { setKey: 'demo', shareCode: 'ab3x9', trialAvailable: false }, false],
    ['describes another link', { setKey: 'demo', shareCode: 'other', trialAvailable: true }, false],
    ['is missing', undefined, false],
  ])('reads shared link trial cards for the tagged set only when its reviewer tag %s', (_, preview, expected) => {
    history.replaceState(null, '', '/s/ab3x9');
    if (preview) showReviewerPreview(preview);
    const { fetcher, signals } = stubFetch();
    startSetReads();

    expect(signals.has(PUBLIC_SESSION_PATH)).toBe(true);
    expect(signals.has(trialCardsPath('demo'))).toBe(expected);
    expect(fetcher).toHaveBeenCalledTimes(expected ? 2 : 1);
  });

  it('starts no public reads when storage is blocked, so a session change in another tab is not missed', () => {
    history.replaceState(null, '', '/sets/demo/try');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    const { fetcher } = stubFetch();
    startSetReads();

    expect(fetcher).not.toHaveBeenCalled();
    expect(takePublicStartup(PUBLIC_SESSION_PATH)).toBeUndefined();
  });

  it('ends a taken early read at the app request timeout without asking again', async () => {
    const controller = new AbortController();
    window.revuePublicStartup = () => ({ controller, response: abortedWhen(controller.signal) });
    const timeout = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
    const { fetcher } = stubFetch();

    const read = sameOriginPublicRead(PUBLIC_SESSION_PATH);
    timeout.abort(new DOMException('The request took too long', 'TimeoutError'));

    await expect(read).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(controller.signal.aborted).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('stops a taken early read when the caller cancels', async () => {
    const controller = new AbortController();
    window.revuePublicStartup = () => ({ controller, response: abortedWhen(controller.signal) });
    const cancellation = new AbortController();
    const { fetcher } = stubFetch();

    const read = sameOriginPublicRead(PUBLIC_SESSION_PATH, { signal: cancellation.signal });
    cancellation.abort();

    await expect(read).rejects.toMatchObject({ name: 'AbortError' });
    expect(controller.signal.aborted).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
