import type { StartupRead } from './collectionStartup';
import type { trialCardsPath } from './publicReadPaths';

type PublicStartupConfig = {
  revisionKey: string;
  sessionPath: string;
  publicPatterns: string[];
  setPreviewPattern: string;
  sharedSetPattern: string;
  trialPattern: string;
  previewMetaName: string;
};

declare global {
  interface Window {
    revuePublicStartup?: (path: string) => StartupRead | undefined;
  }
}

export function takePublicStartup(path: string) {
  return window.revuePublicStartup?.(path);
}

// The package build inlines this function so a public page's first reads run during the app bundle download.
export function startPublicReads(
  {
    revisionKey,
    sessionPath,
    publicPatterns,
    setPreviewPattern,
    sharedSetPattern,
    trialPattern,
    previewMetaName,
  }: PublicStartupConfig,
  paths: { trialCards: typeof trialCardsPath },
) {
  const pathname = location.pathname.replace(/\/$/, '') || '/';
  const publicPage = publicPatterns.some((pattern) => new RegExp(pattern).test(pathname.toLowerCase()));
  if (!publicPage || document.visibilityState !== 'visible') return;

  let revision: string | null;
  try {
    revision = localStorage.getItem(revisionKey);
  } catch {
    return;
  }
  const href = location.href;
  const requests = new Map<string, StartupRead>();
  const timeout = window.setTimeout(discard, 10_000);
  window.addEventListener('pagehide', discard, { once: true });
  document.addEventListener('visibilitychange', discard, { once: true });

  function currentRevision() {
    try {
      return localStorage.getItem(revisionKey);
    } catch {
      return undefined;
    }
  }

  function discard() {
    for (const { controller } of requests.values()) controller.abort();
    release();
  }

  function release() {
    requests.clear();
    delete window.revuePublicStartup;
    window.clearTimeout(timeout);
    window.removeEventListener('pagehide', discard);
    document.removeEventListener('visibilitychange', discard);
  }

  function read(path: string, init: RequestInit) {
    const controller = new AbortController();
    const response = fetch(path, { credentials: 'same-origin', signal: controller.signal, ...init }).catch(
      () => undefined,
    );
    requests.set(path, { controller, response });
  }

  function routeParameter(pattern: string) {
    const segment = new RegExp(pattern).exec(pathname)?.[1];
    try {
      return segment === undefined ? undefined : decodeURIComponent(segment);
    } catch {
      return undefined;
    }
  }

  function offeredTrialSetKey(field: 'setKey' | 'shareCode', value: string) {
    const preview = document.querySelector<HTMLMetaElement>(`meta[name="${previewMetaName}"]`);
    try {
      const set = JSON.parse(preview?.content ?? 'null') as {
        setKey?: unknown;
        shareCode?: unknown;
        trialAvailable?: unknown;
      } | null;
      if (set?.[field] !== value || set.trialAvailable !== true || typeof set.setKey !== 'string') return undefined;
      return set.setKey;
    } catch {
      return undefined;
    }
  }

  function trialSetKey() {
    const previewKey = routeParameter(setPreviewPattern);
    if (previewKey !== undefined) return offeredTrialSetKey('setKey', previewKey);
    const shareCode = routeParameter(sharedSetPattern);
    if (shareCode !== undefined) return offeredTrialSetKey('shareCode', shareCode);
    return routeParameter(trialPattern);
  }

  read(sessionPath, { cache: 'no-store' });
  const setKey = trialSetKey();
  if (setKey) read(paths.trialCards(setKey), { cache: 'no-cache', headers: { Accept: 'application/json' } });

  window.revuePublicStartup = (path) => {
    const request = requests.get(path);
    requests.delete(path);
    if (!requests.size) release();
    if (request && (location.href !== href || currentRevision() !== revision)) {
      request.controller.abort();
      return undefined;
    }
    return request;
  };
}
