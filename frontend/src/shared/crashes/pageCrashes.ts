import { matchRoutes } from 'react-router';
import { pageBuild } from '../http/appBuild';
import { browserRoutes } from '../navigation/paths';

const PAGE_CRASHES_PATH = '/api/v1/page-crashes';
const NOT_FOUND_PAGE = 'notFound';
const PAGE_ROUTES = Object.values(browserRoutes)
  .flatMap((pages) => Object.entries(pages))
  .map(([id, path]) => ({ id, path }));

let countedThisLoad = false;

/** Reports the kind of page and its build, never its address or the error. */
export function countPageCrash(pathname: string) {
  const build = pageBuild();
  if (countedThisLoad || !build) return;
  countedThisLoad = true;
  const page = matchRoutes(PAGE_ROUTES, pathname)?.[0].route.id ?? NOT_FOUND_PAGE;
  // The shared request code would treat this as a saved change and make other tabs load their data again. Without
  // cookies, the server can't tell a learner's crash from a visitor's.
  void fetch(PAGE_CRASHES_PATH, {
    method: 'POST',
    body: new URLSearchParams({ page, build }),
    credentials: 'omit',
    keepalive: true,
  }).catch(() => undefined);
}
