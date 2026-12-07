import type {
  cardBrowserQuery,
  cardsReadPath,
  collectionPath,
  libraryShelfQuery,
  savedSetsReadPath,
} from './collectionReadPaths';

export type StartupRead = { controller: AbortController; response: Promise<Response | undefined> };
type StartupReads = (path: string, username?: string) => StartupRead | undefined;
type StartupConfig = {
  signedInHint: string;
  revisionKey: string;
  profilePath: string;
  learnerHeader: string;
  deckPattern: string;
  libraryPath: string;
  deckListPath: string;
  savedSetLimit: number;
};
type StartupPaths = {
  validId: (id: string) => boolean;
  collection: typeof collectionPath;
  cards: typeof cardsReadPath;
  query: typeof cardBrowserQuery;
  shelf: typeof libraryShelfQuery;
  savedSets: typeof savedSetsReadPath;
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
    profilePath,
    learnerHeader,
    deckPattern,
    libraryPath,
    deckListPath,
    savedSetLimit,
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
  if ((!libraryShelf && (!id || !paths.validId(id))) || document.visibilityState !== 'visible') return;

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

  function track(path: string, start: (signal: AbortSignal) => Promise<Response | undefined>) {
    const controller = new AbortController();
    const request = { controller, response: start(controller.signal) };
    requests.set(path, request);
    return request;
  }

  function read(path: string, signal: AbortSignal, headers?: Record<string, string>) {
    const requestedAt = Date.now();
    return fetch(path, { cache: 'no-store', credentials: 'same-origin', headers, signal })
      .then((response) => {
        requestTimes.set(response, requestedAt);
        return response;
      })
      .catch(() => undefined);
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

  const learner = track(profilePath, (signal) => read(profilePath, signal))
    .response.then(async (response) => {
      if (!response?.ok) return undefined;
      const body = (await response.clone().json()) as { username?: unknown } | null;
      return typeof body?.username === 'string' ? body.username : undefined;
    })
    .catch(() => undefined);
  for (const path of learnerReadPaths()) {
    track(path, (signal) =>
      learner.then((username) =>
        username && matchingVisit() ? read(path, signal, { [learnerHeader]: username }) : undefined,
      ),
    );
  }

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
        if (profileRead) handedOffLearner = await learner;
        const stillCurrent = profileRead ? matchingSession() : matchingVisit();
        return stillCurrent ? response : undefined;
      }),
    };
  };
}
