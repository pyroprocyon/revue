import type { cardBrowserQuery, cardsReadPath, collectionPath } from './collectionReadPaths';

type StartupReads = (
  path: string,
  signal?: AbortSignal,
  username?: string,
) => Promise<Response | undefined> | undefined;
type StartupConfig = {
  signedInHint: string;
  revisionKey: string;
  profilePath: string;
  learnerHeader: string;
  deckPattern: string;
  libraryPath: string;
};
type StartupPaths = {
  validId: (id: string) => boolean;
  collection: typeof collectionPath;
  cards: typeof cardsReadPath;
  query: typeof cardBrowserQuery;
};

declare global {
  interface Window {
    revueCollectionStartup?: StartupReads;
  }
}

export function takeCollectionStartup(path: string, signal?: AbortSignal, username?: string) {
  return window.revueCollectionStartup?.(path, signal, username);
}

// The package build inlines this function so its GET requests can run during the app bundle download.
export function startCollectionReads(
  { signedInHint, revisionKey, profilePath, learnerHeader, deckPattern, libraryPath }: StartupConfig,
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
  const controller = new AbortController();
  const requests = new Map<string, Promise<Response | undefined>>();
  let sessionChanges: BroadcastChannel;
  try {
    sessionChanges = new BroadcastChannel(revisionKey);
  } catch {
    return;
  }
  const timeout = window.setTimeout(discard, 10_000);
  window.addEventListener('pagehide', discard, { once: true });
  document.addEventListener('visibilitychange', discard, { once: true });
  sessionChanges.addEventListener('message', discard, { once: true });

  function discard() {
    controller.abort();
    requests.clear();
    delete window.revueCollectionStartup;
    window.clearTimeout(timeout);
    window.removeEventListener('pagehide', discard);
    document.removeEventListener('visibilitychange', discard);
    sessionChanges.close();
  }

  function matchingSession() {
    try {
      return !controller.signal.aborted && localStorage.getItem(revisionKey) === revision;
    } catch {
      return false;
    }
  }

  function matchingVisit() {
    return location.href === href && matchingSession();
  }

  function read(path: string, headers?: Record<string, string>) {
    return fetch(path, {
      cache: 'no-store',
      credentials: 'same-origin',
      headers,
      signal: controller.signal,
    }).catch(() => undefined);
  }

  const profile = read(profilePath);
  requests.set(profilePath, profile);
  const learner = profile
    .then(async (response) => {
      if (!id || !response?.ok) return undefined;
      const body = (await response.clone().json()) as { username?: unknown } | null;
      return typeof body?.username === 'string' ? body.username : undefined;
    })
    .catch(() => undefined);
  if (id) {
    const collection = deck ? 'deck' : 'saved';
    const detailPath = paths.collection(collection, id);
    const cardsPath = paths.cards(detailPath, paths.query(params, collection));
    for (const path of deck ? [cardsPath] : [detailPath, cardsPath]) {
      requests.set(
        path,
        learner.then((username) =>
          username && matchingVisit() ? read(path, { [learnerHeader]: username }) : undefined,
        ),
      );
    }
  }

  let handedOffLearner: string | undefined;
  window.revueCollectionStartup = (path, signal, username) => {
    if (!matchingSession()) {
      discard();
      return;
    }
    const profileRead = path === profilePath;
    if (!profileRead && (location.href !== href || !handedOffLearner || username !== handedOffLearner)) return;
    const request = requests.get(path);
    requests.delete(path);
    return request?.then(async (response) => {
      if (profileRead && id) handedOffLearner = await learner;
      signal?.throwIfAborted();
      const stillCurrent = profileRead ? matchingSession() : matchingVisit();
      return stillCurrent ? response : undefined;
    });
  };
}
