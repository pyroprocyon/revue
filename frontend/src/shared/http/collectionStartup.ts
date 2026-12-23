import type {
  cardBrowserQuery,
  cardsReadPath,
  collectionPath,
  libraryShelfQuery,
  savedSetsReadPath,
  studyQueuePath,
} from './collectionReadPaths';

export type StartupRead = { controller: AbortController; response: Promise<Response | undefined> };
type StartupReads = (path: string, username?: string) => StartupRead | undefined;
type StartupConfig = {
  signedInHint: string;
  revisionKey: string;
  lastLearnerKey: string;
  profilePath: string;
  learnerHeader: string;
  deckPattern: string;
  libraryPath: string;
  deckListPath: string;
  savedSetLimit: number;
  todayPath: string;
  examsPath: string;
  acesPath: string;
  acesReadPath: string;
  reviewPattern: string;
  startPattern: string;
};
type StartupPaths = {
  validId: (id: string) => boolean;
  collection: typeof collectionPath;
  cards: typeof cardsReadPath;
  query: typeof cardBrowserQuery;
  shelf: typeof libraryShelfQuery;
  savedSets: typeof savedSetsReadPath;
  studyQueue: typeof studyQueuePath;
  pausedKey: (username: string) => string;
  validTopic: (topic: string) => boolean;
};

declare global {
  interface Window {
    revueCollectionStartup?: StartupReads;
    revueStartupRequestTimes?: WeakMap<Response, number>;
  }
}

export function takeCollectionStartup(path: string, username?: string) {
  return window.revueCollectionStartup?.(path, username);
}

export function startupRequestTime(response: Response) {
  return window.revueStartupRequestTimes?.get(response);
}

// The package build inlines this function so its GET requests can run during the app bundle download.
export function startCollectionReads(
  {
    signedInHint,
    revisionKey,
    lastLearnerKey,
    profilePath,
    learnerHeader,
    deckPattern,
    libraryPath,
    deckListPath,
    savedSetLimit,
    todayPath,
    examsPath,
    acesPath,
    acesReadPath,
    reviewPattern,
    startPattern,
  }: StartupConfig,
  paths: StartupPaths,
) {
  let revision: string | null;
  try {
    if (localStorage.getItem(signedInHint) !== 'true') return;
    revision = localStorage.getItem(revisionKey);
  } catch {
    return;
  }
  const pathname = location.pathname.replace(/\/$/, '').toLowerCase();
  const params = new URLSearchParams(location.search);
  const deck = new RegExp(deckPattern).exec(pathname)?.[1];
  const saved = pathname === libraryPath && params.get('shelf') === 'saved' ? params.get('set') : null;
  const id = deck ?? saved;
  const libraryShelf = pathname === libraryPath && saved === null;
  const collectionReads = libraryShelf || (!!id && paths.validId(id));
  const queuePath = studyQueuePath();
  const showsAces = pathname === acesPath;
  if ((!collectionReads && !queuePath && !showsAces) || document.visibilityState !== 'visible') return;

  const href = location.href;
  const requests = new Map<string, StartupRead>();
  const requestTimes = new WeakMap<Response, number>();
  window.revueStartupRequestTimes = requestTimes;
  let sessionChanged = false;
  let sessionChanges: BroadcastChannel;
  try {
    sessionChanges = new BroadcastChannel(revisionKey);
  } catch {
    return;
  }
  const timeout = window.setTimeout(discard, 10_000);
  window.addEventListener('pagehide', discard, { once: true });
  document.addEventListener('visibilitychange', discard, { once: true });
  sessionChanges.addEventListener('message', discardForSessionChange, { once: true });

  function discard() {
    for (const { controller } of requests.values()) controller.abort();
    release();
  }

  function discardForSessionChange() {
    sessionChanged = true;
    discard();
  }

  function release() {
    requests.clear();
    delete window.revueCollectionStartup;
    window.clearTimeout(timeout);
    window.removeEventListener('pagehide', discard);
    document.removeEventListener('visibilitychange', discard);
    sessionChanges.close();
  }

  function matchingSession() {
    try {
      return !sessionChanged && localStorage.getItem(revisionKey) === revision;
    } catch {
      return false;
    }
  }

  function matchingVisit() {
    return location.href === href && matchingSession();
  }

  function read(path: string) {
    const controller = new AbortController();
    const requestedAt = Date.now();
    const response = fetch(path, { cache: 'no-store', credentials: 'same-origin', signal: controller.signal })
      .then((answer) => {
        requestTimes.set(answer, requestedAt);
        return answer;
      })
      .catch(() => undefined);
    const request = { controller, response };
    requests.set(path, request);
    return request;
  }

  function studyQueuePath() {
    if (pathname === todayPath) return paths.studyQueue(undefined, true, lastLearnerPausedTopic());
    if (pathname === libraryPath) return paths.studyQueue(undefined, true);
    const route = location.pathname.replace(/\/$/, '');
    const start = new RegExp(startPattern, 'i').exec(route);
    const topic = (start ?? new RegExp(reviewPattern, 'i').exec(route))?.[1];
    if (topic === undefined || !paths.validTopic(topic)) return undefined;
    return paths.studyQueue({ topic, includeNew: start !== null }, false);
  }

  function lastLearnerPausedTopic() {
    try {
      const learner = localStorage.getItem(lastLearnerKey);
      const topic = learner === null ? null : localStorage.getItem(paths.pausedKey(learner));
      return topic !== null && paths.validTopic(topic) ? topic : undefined;
    } catch {
      return undefined;
    }
  }

  function learnerReadPaths() {
    if (!id) {
      const { after, group } = paths.shelf(params);
      const savedSets = paths.savedSets(savedSetLimit, after, group);
      return after === undefined ? [deckListPath, savedSets] : [savedSets];
    }
    const collection = deck ? 'deck' : 'saved';
    const detailPath = paths.collection(collection, id);
    const cardsPath = paths.cards(detailPath, paths.query(params, collection));
    return deck ? [cardsPath] : [detailPath, cardsPath];
  }

  const learner = read(profilePath)
    .response.then(async (response) => {
      if (!response?.ok) return undefined;
      const body = (await response.clone().json()) as { username?: unknown } | null;
      return typeof body?.username === 'string' ? body.username : undefined;
    })
    .catch(() => undefined);
  for (const path of collectionReads ? learnerReadPaths() : []) read(path);
  if (queuePath) read(queuePath);
  if (pathname === todayPath) read(examsPath);
  if (showsAces) read(acesReadPath);

  let handedOffLearner: string | undefined;
  window.revueCollectionStartup = (path, username) => {
    if (!matchingSession()) {
      discardForSessionChange();
      return;
    }
    const profileRead = path === profilePath;
    if (!profileRead && (location.href !== href || !handedOffLearner || username !== handedOffLearner)) return;
    const request = requests.get(path);
    if (!request) return;
    requests.delete(path);
    if (!requests.size) release();
    return {
      controller: request.controller,
      response: request.response.then(async (response) => {
        if (!profileRead) {
          return matchingVisit() && response?.headers.get(learnerHeader) === username ? response : undefined;
        }
        handedOffLearner = await learner;
        return matchingSession() ? response : undefined;
      }),
    };
  };
}
