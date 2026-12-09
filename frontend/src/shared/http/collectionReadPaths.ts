type CardPageRequest = { after?: string; search?: string; dueOnly?: boolean };
type SavedShelfGroup = 'active' | 'paused';

export const ACCOUNT_PROFILE_PATH = '/api/v1/me';
export const DECK_LIST_PATH = '/api/v1/decks';
export const LEARNER_HEADER = 'X-Revue-Learner';

export function libraryShelfQuery(params: URLSearchParams): { after?: string; group: SavedShelfGroup } {
  return {
    after: params.get('after') ?? undefined,
    group: params.get('setStatus') === 'paused' ? 'paused' : 'active',
  };
}

export function savedSetsReadPath(limit: number, after?: string, group?: SavedShelfGroup) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (after) params.set('after', after);
  if (group) params.set('paused', String(group === 'paused'));
  return `/api/v1/me/saved-sets?${params}`;
}

export function studyQueuePath(
  selection?: { topic: string; includeNew: boolean },
  summaryOnly?: boolean,
  pausedTopic?: string,
) {
  const params = new URLSearchParams();
  if (selection) {
    params.set('topic', selection.topic);
    params.set('includeNew', String(selection.includeNew));
  }
  if (summaryOnly) params.set('summaryOnly', 'true');
  if (pausedTopic) params.set('pausedTopic', pausedTopic);
  return params.size ? `/api/v1/cards/due?${params}` : '/api/v1/cards/due';
}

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
