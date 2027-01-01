import { matchPath } from 'react-router';
import {
  ACCOUNT_PATH,
  ACES_PATH,
  DECK_ROUTE,
  LIBRARY_PATH,
  NEW_DECK_PATH,
  PASTE_CARDS_ROUTE,
  PUBLISHED_PATH,
  RECENTLY_DELETED_PATH,
  REVIEW_TOPIC_ROUTE,
  SET_ROUTE,
  SET_SHARE_ROUTE,
  START_TOPIC_ROUTE,
  TODAY_PATH,
  browserRoutes,
  isCardPageCursor,
  isDeckLinkCode,
  isPositiveLongId,
  isReviewTopic,
} from './paths';

const PRIVATE_RETURN_PATHS: ReadonlySet<string> = new Set([
  LIBRARY_PATH,
  RECENTLY_DELETED_PATH,
  NEW_DECK_PATH,
  PUBLISHED_PATH,
  TODAY_PATH,
  ACES_PATH,
  ACCOUNT_PATH,
  ...Object.values(browserRoutes.redirects),
]);
const MAX_RETURN_PATH_LENGTH = 128;
const MAX_WORKSPACE_RETURN_PATH_LENGTH = 2_048;

const browseQueryKeys = new Set(['subject', 'subjectSearch', 'q']);
const savedCardQueryKeys = new Set(['cardQuery', 'cardAfter']);
const libraryQueryKeys = new Set(['shelf', 'set', 'setStatus', 'q', 'after', ...savedCardQueryKeys]);

function validCursorOrId(key: string, value: string): boolean {
  if (key === 'set' || key === 'after') return isPositiveLongId(value);
  return key !== 'cardAfter' || isCardPageCursor(value);
}

function validWorkspaceQuery(base: string, params: URLSearchParams): boolean {
  const allowedKeys = base === LIBRARY_PATH ? libraryQueryKeys : browseQueryKeys;
  const shelf = params.get('shelf');
  const set = params.get('set');
  for (const [key, value] of params) {
    if (!allowedKeys.has(key) || params.getAll(key).length > 1 || !value || /\p{Cc}/u.test(value)) return false;
    if ((savedCardQueryKeys.has(key) && !set) || !validCursorOrId(key, value)) return false;
  }
  return (
    base === PUBLISHED_PATH ||
    ((shelf === null || shelf === 'mine' || shelf === 'saved') &&
      (!set || shelf === 'saved') &&
      (!params.has('setStatus') || params.get('setStatus') === 'paused'))
  );
}

function safeWorkspaceReturnPath(path: string, queryStart: number): string | null {
  if (path.length > MAX_WORKSPACE_RETURN_PATH_LENGTH || path.includes('#')) return null;
  const base = path.slice(0, queryStart);
  if (base !== LIBRARY_PATH && base !== PUBLISHED_PATH) return null;

  const params = new URLSearchParams(path.slice(queryStart + 1));
  if (!validWorkspaceQuery(base, params)) return null;
  return params.size ? `${base}?${params}` : base;
}

export function safeAccountReturnPath(path: string | null): string | null {
  if (path === null) return null;
  const queryStart = path.indexOf('?');
  if (queryStart >= 0) return safeWorkspaceReturnPath(path, queryStart);
  if (path.length > MAX_RETURN_PATH_LENGTH) return null;
  if (PRIVATE_RETURN_PATHS.has(path)) return path;
  if (path.endsWith('/') || /\p{Cc}/u.test(path)) return null;
  const review =
    matchPath({ path: REVIEW_TOPIC_ROUTE, caseSensitive: true }, path) ??
    matchPath({ path: START_TOPIC_ROUTE, caseSensitive: true }, path);
  if (review) return isReviewTopic(review.params.topic) ? path : null;
  const deck =
    matchPath({ path: DECK_ROUTE, caseSensitive: true }, path) ??
    matchPath({ path: PASTE_CARDS_ROUTE, caseSensitive: true }, path);
  if (deck) return /^[1-9]\d*$/.test(deck.params.deckId ?? '') ? path : null;
  return isPublicStudyPage(path) ? path : null;
}

function isPublicStudyPage(path: string): boolean {
  const reviewer = matchPath({ path: SET_ROUTE, caseSensitive: true }, path);
  const sharedDeck = matchPath({ path: SET_SHARE_ROUTE, caseSensitive: true }, path);
  return isSetKey(reviewer?.params.setKey ?? '') || isDeckLinkCode(sharedDeck?.params.shareCode ?? '');
}

function isSetKey(key: string): boolean {
  return key.split('-').every((word) => /^[a-z0-9]+$/.test(word));
}
