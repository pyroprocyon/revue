export const PUBLIC_SESSION_PATH = '/api/v1/auth/session';
export const REVIEWER_PREVIEW_META = 'revue:reviewer';

export function trialCardsPath(setKey: string) {
  return `/api/v1/public-sets/${encodeURIComponent(setKey)}/demo-cards`;
}
