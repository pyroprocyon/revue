import { Action, type History } from 'history';
import { differentServerBuild, onDifferentServerBuild } from '../http/appBuild';
import { writesPending } from '../http/sameOriginRequest';
import { isTextEntryField } from '../ui/textEntryField';
import { toast } from '../ui/toast';
import { browserRoutes } from './paths';
import { unsavedWorkHeld } from './unsavedWork';

const ARRIVAL_WINDOW_MS = 10_000;
const RELOAD_RETRY_MS = 10 * 60_000;
const RELOAD_KEY = 'revue.build-reload';
const TOUCH_EVENTS = ['pointerdown', 'keydown'];
const focusedPages = Object.values(browserRoutes.focusedPages).map(
  (route) => new RegExp(`^${route.replace(/:\w+/g, '[^/]+')}/?$`, 'i'),
);
const reloadListeners = new Set<() => void>();
let reloadStarted = false;

export function onUpdateReload(listener: () => void) {
  reloadListeners.add(listener);
  return () => {
    reloadListeners.delete(listener);
  };
}

export function updateReloadStarted() {
  return reloadStarted;
}

/**
 * A reload must not cost the learner a review in progress, unsaved work, typed text or a tap, including a tap made
 * before they left the app. Offline, it would replace the app with the browser's error page. A page learns the server's
 * build only from its API answers, and the page a learner just arrived at or returned to is often the first to reveal
 * it.
 */
export function watchForAppUpdates(history: History, reload = () => window.location.reload()) {
  let pathname = history.location.pathname;
  let arrivedAt = performance.now();
  let touched = false;
  function loadWhileUntouched() {
    const justArrived = document.visibilityState === 'visible' && performance.now() - arrivedAt <= ARRIVAL_WINDOW_MS;
    if (!justArrived || touched || focusedPages.some((page) => page.test(pathname)) || textEntered()) return;
    loadServerBuild(reload);
  }
  function returnToPage() {
    if (document.visibilityState !== 'visible') return;
    arrivedAt = performance.now();
    loadWhileUntouched();
  }
  function touch() {
    touched = true;
  }
  const stopFollowingPages = history.listen(({ action, location }) => {
    if (location.pathname === pathname) return;
    pathname = location.pathname;
    arrivedAt = performance.now();
    if (action !== Action.Replace) touched = false;
    loadServerBuild(reload);
  });
  const stopNoticingBuilds = onDifferentServerBuild(loadWhileUntouched);
  document.addEventListener('visibilitychange', returnToPage);
  for (const type of TOUCH_EVENTS) window.addEventListener(type, touch, { capture: true, passive: true });
  return () => {
    stopFollowingPages();
    stopNoticingBuilds();
    document.removeEventListener('visibilitychange', returnToPage);
    for (const type of TOUCH_EVENTS) window.removeEventListener(type, touch, { capture: true });
  };
}

function loadServerBuild(reload: () => void) {
  const build = differentServerBuild();
  if (!build || !nothingToLose() || !claimReload(build)) return;
  reloadStarted = true;
  reloadListeners.forEach((listener) => listener());
  reload();
}

function nothingToLose() {
  return navigator.onLine && !writesPending() && !unsavedWorkHeld() && toast.getSnapshot().length === 0;
}

/**
 * While an old and a new server both answer during a deploy, a reloaded page can come from either one. One reload
 * into each build within the retry window keeps a page from switching back and forth between them.
 */
function claimReload(build: string) {
  try {
    const now = Date.now();
    const recent = recentReloads(sessionStorage.getItem(RELOAD_KEY), now);
    if (Object.hasOwn(recent, build)) return false;
    sessionStorage.setItem(RELOAD_KEY, JSON.stringify({ ...recent, [build]: now }));
    return true;
  } catch {
    return false;
  }
}

function recentReloads(stored: string | null, now: number): Record<string, number> {
  const reloads = parsedOrEmpty(stored);
  return Object.fromEntries(
    Object.entries(reloads).filter(([, at]) => typeof at === 'number' && at <= now && now - at < RELOAD_RETRY_MS),
  );
}

function parsedOrEmpty(stored: string | null): object {
  try {
    const parsed: unknown = JSON.parse(stored ?? '{}');
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function textEntered() {
  return Array.from(document.querySelectorAll('input, textarea')).some(
    (field) => isTextEntryField(field) && field.value.trim() !== '',
  );
}
