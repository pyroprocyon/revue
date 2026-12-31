import routeDefinitions from './browser-routes.json' with { type: 'json' };

type BrowserLayout =
  'publicPages' | 'guestPages' | 'signupPages' | 'accountPages' | 'libraryPages' | 'redirects' | 'focusedPages';
type UnmountedLayout = Exclude<keyof typeof routeDefinitions, BrowserLayout>;

export const browserRoutes = routeDefinitions satisfies Record<BrowserLayout, Record<string, string>> &
  Record<UnmountedLayout, never>;

export const HOME_PATH = browserRoutes.publicPages.home;
export const HOW_IT_WORKS_PATH = browserRoutes.publicPages.howItWorks;
export const SETS_PATH = browserRoutes.publicPages.sets;
export const SET_ROUTE = browserRoutes.publicPages.setPreview;
export const SET_SHARE_ROUTE = browserRoutes.publicPages.sharedSet;
export const INVITE_PATH = browserRoutes.guestPages.invite;

function fillPathParameter(pattern: string, name: string, value: string): string {
  const segments = pattern.split('/');
  const parameters = segments.filter((segment) => segment.startsWith(':'));
  const token = `:${name}`;
  if (parameters.length !== 1 || parameters[0] !== token) {
    throw new Error(`Expected ${token} as the only parameter in ${pattern}`);
  }
  return segments.map((segment) => (segment === token ? value : segment)).join('/');
}

export function setSharePath(shareCode: string): string {
  return fillPathParameter(SET_SHARE_ROUTE, 'shareCode', shareCode);
}
/** A published reviewer's code is its set ID in base 36, which stays shorter than a deck's random code. */
export function isDeckLinkCode(shareCode: string): boolean {
  return /^[a-z0-9]{8}$/.test(shareCode);
}

export const TRIAL_ROUTE = browserRoutes.publicPages.trial;

export function setPath(setKey: string): string {
  return fillPathParameter(SET_ROUTE, 'setKey', setKey);
}

export function trialPath(setKey: string): string {
  return fillPathParameter(TRIAL_ROUTE, 'setKey', setKey);
}

export const SIGN_IN_PATH = browserRoutes.guestPages.signIn;
export const FORGOT_PASSWORD_PATH = browserRoutes.publicPages.forgotPassword;

export function signInPath(returnTo?: string | null): string {
  return pathWithReturnTo(SIGN_IN_PATH, returnTo);
}

export function pathWithReturnTo(path: string, returnTo?: string | null): string {
  return returnTo ? `${path}?${new URLSearchParams({ returnTo })}` : path;
}

export const REGISTER_PATH = browserRoutes.guestPages.register;
export const JOIN_PATH = browserRoutes.guestPages.join;
export const SIGNUP_EMAIL_PATH = browserRoutes.signupPages.signupEmail;
export const ACCOUNT_DELETION_PATH = browserRoutes.guestPages.accountDeletion;
export const ACCOUNT_PATH = browserRoutes.accountPages.account;
export const DAILY_NEW_CARDS_ID = 'daily-new-cards-label';
export const DAILY_NEW_CARDS_PATH = `${ACCOUNT_PATH}#${DAILY_NEW_CARDS_ID}`;
export const RECOVERY_EMAIL_HASH = '#recovery-email';

type PageAddress = { pathname: string; hash: string };

/** `#recovery-email` only says which row Account opens, so the page stays where it is when it comes or goes. */
export function keepsScrollPosition(from: PageAddress, to: PageAddress): boolean {
  if (from.pathname !== to.pathname) return false;
  return from.hash === to.hash || from.hash === RECOVERY_EMAIL_HASH || to.hash === RECOVERY_EMAIL_HASH;
}

export const HELP_PATH = browserRoutes.publicPages.help;
export const PRIVACY_PATH = browserRoutes.publicPages.privacy;
export const TERMS_PATH = browserRoutes.publicPages.terms;

export const LIBRARY_PATH = browserRoutes.libraryPages.library;
export const RECENTLY_DELETED_PATH = browserRoutes.libraryPages.recentlyDeleted;
export const PUBLISHED_PATH = browserRoutes.accountPages.published;
export const NEW_DECK_PATH = browserRoutes.libraryPages.newDeck;
export const DECK_ROUTE = browserRoutes.libraryPages.deck;

export function deckPath(deckId: string): string {
  return fillPathParameter(DECK_ROUTE, 'deckId', deckId);
}

export const PASTE_CARDS_ROUTE = browserRoutes.libraryPages.pasteCards;

export function pasteCardsPath(deckId: string): string {
  return fillPathParameter(PASTE_CARDS_ROUTE, 'deckId', deckId);
}

export const PRACTICE_ROUTE = browserRoutes.focusedPages.practice;

export function practicePath(deckId: string): string {
  return fillPathParameter(PRACTICE_ROUTE, 'deckId', deckId);
}

export const TODAY_PATH = browserRoutes.accountPages.today;
export const ACES_PATH = browserRoutes.accountPages.aces;
export const YOUR_CLIMB_ID = 'your-climb';
export const YOUR_CLIMB_PATH = `${ACES_PATH}#${YOUR_CLIMB_ID}`;
export const REVIEW_TOPIC_ROUTE = browserRoutes.focusedPages.reviewTopic;
export const START_TOPIC_ROUTE = browserRoutes.focusedPages.startTopic;

export function reviewTopic(collection: 'deck' | 'set', id: string) {
  return `${collection}-${id}`;
}

export function isReviewTopic(topic: string | undefined): topic is string {
  return topic !== undefined && /^(deck|set)-[1-9]\d{0,18}$/.test(topic);
}

export function reviewTopicPath(topic: string, includeNew = false): string {
  return fillPathParameter(includeNew ? START_TOPIC_ROUTE : REVIEW_TOPIC_ROUTE, 'topic', topic);
}

export function isPositiveLongId(id: string): boolean {
  return /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9_223_372_036_854_775_807n;
}

/** The server marks a cursor that stopped among the due cards with a leading "d". */
export function isCardPageCursor(cursor: string): boolean {
  return isPositiveLongId(cursor.startsWith('d') ? cursor.slice(1) : cursor);
}

export function savedSetListParams(params: URLSearchParams) {
  const updated = new URLSearchParams(params);
  updated.delete('set');
  updated.delete('cardQuery');
  updated.delete('cardAfter');
  return updated;
}
