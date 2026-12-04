type CardPageRequest = { after?: string; search?: string; dueOnly?: boolean };

export const ACCOUNT_PROFILE_PATH = '/api/v1/me';
export const LEARNER_HEADER = 'X-Revue-Learner';

export function collectionPath(collection: 'deck' | 'saved', id: string) {
  const prefix = collection === 'deck' ? '/api/v1/decks' : '/api/v1/me/saved-sets';
  return `${prefix}/${encodeURIComponent(id)}`;
}

export function cardsReadPath(collection: string, { after, search, dueOnly }: CardPageRequest) {
  const params = new URLSearchParams();
  if (after) params.set('after', after);
  if (search) params.set('q', search);
  if (dueOnly) params.set('due', 'true');
  const path = `${collection}/cards`;
  return params.size ? `${path}?${params}` : path;
}

export function cardBrowserQuery(params: URLSearchParams, collection: 'deck' | 'saved') {
  return collection === 'deck'
    ? {
        after: params.get('after') ?? undefined,
        search: params.get('q')?.trim() ?? '',
        dueOnly: params.get('due') === '1',
      }
    : {
        after: params.get('cardAfter') ?? undefined,
        search: params.get('cardQuery')?.trim() ?? '',
        dueOnly: params.get('cardDue') === '1',
      };
}
