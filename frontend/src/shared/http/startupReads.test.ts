import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPositiveLongId, isReviewTopic } from '../navigation/paths';
import { pausedReviewKey } from '../navigation/learnerBrowserData';
import { LAST_LEARNER_KEY, SESSION_REVISION_KEY, SIGNED_IN_HINT_KEY } from '../navigation/signedInHint';
import {
  ACCOUNT_PROFILE_PATH,
  ACES_READ_PATH,
  DECK_LIST_PATH,
  EXAMS_PATH,
  LEARNER_HEADER,
  cardBrowserQuery,
  cardsReadPath,
  collectionPath,
  libraryShelfQuery,
  savedSetsReadPath,
  studyQueuePath,
} from './collectionReadPaths';
import { startCollectionReads, takeCollectionStartup } from './collectionStartup';
import { PUBLIC_SESSION_PATH, REVIEWER_PREVIEW_META, trialCardsPath } from './publicReadPaths';
import { startPublicReads, takePublicStartup } from './publicStartup';
import { sameOriginLearnerRead, sameOriginPublicRead } from './sameOriginRequest';

const SAVED_SETS_PATH = savedSetsReadPath(50, undefined, 'active');

function answerFor(learner: string, body: unknown) {
  return Response.json(body, { headers: { [LEARNER_HEADER]: learner } });
}

function stubFetch(answer: (path: string) => Promise<Response> = () => new Promise(() => {})) {
  const signals = new Map<string, AbortSignal>();
  const fetcher = vi.fn((path: string, init: RequestInit) => {
    signals.set(path, init.signal!);
    return answer(path);
  });
  vi.stubGlobal('fetch', fetcher);
  return { fetcher, signals };
}

function startAccountReads() {
  startCollectionReads(
    {
      signedInHint: SIGNED_IN_HINT_KEY,
      revisionKey: SESSION_REVISION_KEY,
      lastLearnerKey: LAST_LEARNER_KEY,
      profilePath: ACCOUNT_PROFILE_PATH,
      learnerHeader: LEARNER_HEADER,
      deckPattern: '^/decks/([1-9][0-9]{0,18})$',
      libraryPath: '/library',
      deckListPath: DECK_LIST_PATH,
      savedSetLimit: 50,
      todayPath: '/today',
      examsPath: EXAMS_PATH,
      acesPath: '/wins',
      acesReadPath: ACES_READ_PATH,
      reviewPattern: '^/review/([^/]+)$',
      startPattern: '^/review/([^/]+)/start$',
    },
    {
      validId: isPositiveLongId,
      collection: collectionPath,
      cards: cardsReadPath,
      query: cardBrowserQuery,
      shelf: libraryShelfQuery,
      savedSets: savedSetsReadPath,
      studyQueue: studyQueuePath,
      pausedKey: pausedReviewKey,
      validTopic: isReviewTopic,
    },
  );
}

function answerLearner(username: string, answers: Record<string, Response> = {}) {
  return stubFetch((path) => {
    if (path === ACCOUNT_PROFILE_PATH) return Promise.resolve(Response.json({ username }));
    return path in answers ? Promise.resolve(answers[path]) : new Promise(() => {});
  });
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
    startAccountReads();

    await takeCollectionStartup(ACCOUNT_PROFILE_PATH)?.response;
    await vi.waitFor(() => expect(signals.has(SAVED_SETS_PATH)).toBe(true), { timeout: 20_000 });
    const taken = takeCollectionStartup(SAVED_SETS_PATH, 'ana');
    document.dispatchEvent(new Event('visibilitychange'));
    const answer = answerFor('ana', { items: [], nextCursor: null });
    answerShelf(answer);

    expect(await taken?.response).toBe(answer);
    expect(signals.get(SAVED_SETS_PATH)?.aborted).toBe(false);
    expect(signals.get(DECK_LIST_PATH)?.aborted).toBe(true);
    expect(fetcher.mock.calls.filter(([path]) => path === SAVED_SETS_PATH)).toHaveLength(1);
  });

  it.each([
    ['holds a paused topic', 'deck-7', studyQueuePath(undefined, true, 'deck-7')],
    ['holds an invalid topic', 'deck-x', studyQueuePath(undefined, true)],
  ])('reads Today early for the learner when storage %s and hands it only to that learner', async (_, stored, path) => {
    history.replaceState(null, '', '/today');
    localStorage.setItem(SIGNED_IN_HINT_KEY, 'true');
    localStorage.setItem(LAST_LEARNER_KEY, 'ana');
    localStorage.setItem(pausedReviewKey('ana'), stored);
    const summary = answerFor('ana', { totalCards: 0 });
    const { fetcher } = answerLearner('ana', { [path]: summary });
    startAccountReads();

    await takeCollectionStartup(ACCOUNT_PROFILE_PATH)?.response;
    expect(takeCollectionStartup(path, 'ben')).toBeUndefined();

    expect(await sameOriginLearnerRead(path, 'ana')).toBe(summary);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([ACCOUNT_PROFILE_PATH, path, EXAMS_PATH]);
  });

  it.each([
    ['ana', studyQueuePath(undefined, true, 'deck-7')],
    ['cora', studyQueuePath(undefined, true)],
    [null, studyQueuePath(undefined, true)],
  ])('reads Today early with only the paused topic of the last learner, %s', (lastLearner, path) => {
    history.replaceState(null, '', '/today');
    localStorage.setItem(SIGNED_IN_HINT_KEY, 'true');
    if (lastLearner) localStorage.setItem(LAST_LEARNER_KEY, lastLearner);
    localStorage.setItem(pausedReviewKey('ana'), 'deck-7');
    localStorage.setItem(pausedReviewKey('ben'), 'set-2');
    const { fetcher } = stubFetch();
    startAccountReads();

    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([ACCOUNT_PROFILE_PATH, path, EXAMS_PATH]);
  });

  it.each([
    ['/library', [DECK_LIST_PATH, SAVED_SETS_PATH]],
    ['/library?shelf=saved&set=4', ['/api/v1/me/saved-sets/4', '/api/v1/me/saved-sets/4/cards']],
  ])('sends the reads for %s and its due counts read before the account answers', (address, collectionReads) => {
    history.replaceState(null, '', address);
    localStorage.setItem(SIGNED_IN_HINT_KEY, 'true');
    const { fetcher } = stubFetch();
    startAccountReads();

    expect(fetcher.mock.calls.map(([url, init]) => [url, init.headers])).toEqual(
      [ACCOUNT_PROFILE_PATH, ...collectionReads, studyQueuePath(undefined, true)].map((url) => [url, undefined]),
    );
  });

  it('sends the Aces read before the account answers', () => {
    history.replaceState(null, '', '/wins');
    localStorage.setItem(SIGNED_IN_HINT_KEY, 'true');
    const { fetcher } = stubFetch();
    startAccountReads();

    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([ACCOUNT_PROFILE_PATH, ACES_READ_PATH]);
  });

  it.each([
    ['names another learner', answerFor('ben', { totalCards: 0 })],
    ['names no learner, as an older server answers', Response.json({ totalCards: 0 })],
  ])('reads again when an early answer %s', async (_, earlyAnswer) => {
    history.replaceState(null, '', '/today');
    localStorage.setItem(SIGNED_IN_HINT_KEY, 'true');
    const path = studyQueuePath(undefined, true);
    const ownAnswer = answerFor('ana', { totalCards: 1 });
    const answers = [earlyAnswer, ownAnswer];
    const { fetcher } = stubFetch((url) => {
      if (url === EXAMS_PATH) return new Promise(() => {});
      return Promise.resolve(url === ACCOUNT_PROFILE_PATH ? Response.json({ username: 'ana' }) : answers.shift()!);
    });
    startAccountReads();

    await takeCollectionStartup(ACCOUNT_PROFILE_PATH)?.response;

    expect(await sameOriginLearnerRead(path, 'ana')).toBe(ownAnswer);
    expect(fetcher.mock.calls.map(([url, init]) => [url, init.headers])).toEqual([
      [ACCOUNT_PROFILE_PATH, undefined],
      [path, undefined],
      [EXAMS_PATH, undefined],
      [path, { [LEARNER_HEADER]: 'ana' }],
    ]);
  });

  it('stops the early reads when the page is left before the account answers', () => {
    history.replaceState(null, '', '/today');
    localStorage.setItem(SIGNED_IN_HINT_KEY, 'true');
    const { signals } = stubFetch();
    startAccountReads();

    window.dispatchEvent(new Event('pagehide'));

    expect(signals.get(studyQueuePath(undefined, true))?.aborted).toBe(true);
    expect(window.revueCollectionStartup).toBeUndefined();
  });

  it('leaves Today’s read to the app when the account read fails', async () => {
    history.replaceState(null, '', '/today');
    localStorage.setItem(SIGNED_IN_HINT_KEY, 'true');
    const path = studyQueuePath(undefined, true);
    const appAnswer = Response.json({ totalCards: 0 });
    const { fetcher } = stubFetch((url) =>
      Promise.resolve(url === ACCOUNT_PROFILE_PATH ? new Response(null, { status: 401 }) : appAnswer),
    );
    startAccountReads();

    await takeCollectionStartup(ACCOUNT_PROFILE_PATH)?.response;

    expect(await sameOriginLearnerRead(path, 'ana')).toBe(appAnswer);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([ACCOUNT_PROFILE_PATH, path, EXAMS_PATH, path]);
  });

  it.each([
    ['/Review/deck-7/start/', { topic: 'deck-7', includeNew: true }],
    ['/review/set-4', { topic: 'set-4', includeNew: false }],
  ])('reads the review batch for %s early', async (address, selection) => {
    history.replaceState(null, '', address);
    localStorage.setItem(SIGNED_IN_HINT_KEY, 'true');
    const batch = answerFor('ana', { cards: [] });
    const path = studyQueuePath(selection, false);
    const { fetcher } = answerLearner('ana', { [path]: batch });
    startAccountReads();

    await takeCollectionStartup(ACCOUNT_PROFILE_PATH)?.response;

    expect(await sameOriginLearnerRead(path, 'ana')).toBe(batch);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each(['/review/Deck-7', '/review/deck-0/start', '/review'])(
    'starts no early reads for the review address %s, which names no topic the app accepts',
    (address) => {
      history.replaceState(null, '', address);
      localStorage.setItem(SIGNED_IN_HINT_KEY, 'true');
      const { fetcher } = answerLearner('ana');
      startAccountReads();

      expect(fetcher).not.toHaveBeenCalled();
      expect(takeCollectionStartup(ACCOUNT_PROFILE_PATH)).toBeUndefined();
    },
  );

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
