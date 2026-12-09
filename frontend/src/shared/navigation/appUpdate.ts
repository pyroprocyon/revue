import type { History } from 'history';
import { differentServerBuild, onDifferentServerBuild } from '../http/appBuild';
import { writesPending } from '../http/sameOriginRequest';
import { toast } from '../ui/toast';
import { browserRoutes } from './paths';

const ARRIVAL_WINDOW_MS = 10_000;
const RELOAD_RETRY_MS = 10 * 60_000;
const RELOAD_KEY = 'revue.build-reload';
const TOUCH_EVENTS = ['pointerdown', 'keydown'];
const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number']);
const focusedPages = Object.values(browserRoutes.focusedPages).map(
  (route) => new RegExp(`^${route.replace(/:\w+/g, '[^/]+')}/?$`, 'i'),
);

/**
 * A reload must not cost the learner a review in progress, typed text or a tap. A page learns the server's build only
 * from its API answers, and the page a learner just arrived at is often the first to reveal it.
 */
export function watchForAppUpdates(history: History, reload = () => window.location.reload()) {
  let pathname = history.location.pathname;
  let arrivedAt = performance.now();
  let touched = false;
  function arrive() {
    arrivedAt = performance.now();
    touched = false;
  }
  function loadWhileUntouched() {
    const justArrived = document.visibilityState === 'visible' && performance.now() - arrivedAt <= ARRIVAL_WINDOW_MS;
    if (!justArrived || touched || focusedPages.some((page) => page.test(pathname)) || textEntered()) return;
    loadServerBuild(reload);
  }
  function returnToPage() {
    if (document.visibilityState !== 'visible') return;
    arrive();
    loadWhileUntouched();
  }
  function touch() {
    touched = true;
  }
  const stopFollowingPages = history.listen(({ location }) => {
    if (location.pathname === pathname) return;
    pathname = location.pathname;
    arrive();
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
  if (!build || writesPending() || toast.getSnapshot().length > 0 || !claimReload(build)) return;
  reload();
}

/**
 * While an old and a new server both answer during a deploy, a reloaded page can still come from the old one. One
 * reload per build within the retry window keeps that from repeating on every page change.
 */
function claimReload(build: string) {
  try {
    const [lastBuild, lastAt] = (sessionStorage.getItem(RELOAD_KEY) ?? '').split(' ');
    if (lastBuild === build && Date.now() - Number(lastAt) < RELOAD_RETRY_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, `${build} ${Date.now()}`);
    return true;
  } catch {
    return false;
  }
}

function textEntered() {
  return Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')).some(
    (field) => (field instanceof HTMLTextAreaElement || TEXT_INPUT_TYPES.has(field.type)) && field.value.trim() !== '',
  );
}
