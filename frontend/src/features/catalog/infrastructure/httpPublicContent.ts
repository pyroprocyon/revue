import {
  PublicCatalogBusy,
  type TrialCards,
  type PublicContentReader,
  type PublicSet,
  type ReviewerGroup,
  type ReviewerSubject,
} from '../application/publicContent';
import { sameOriginPublicRead, sameOriginRequest } from '../../../shared/http/sameOriginRequest';
import type { SharedDeck, SharedDeckVisit } from '../application/sharedDeck';
import { REVIEWER_PREVIEW_META, SHARED_DECK_META, trialCardsPath } from '../../../shared/http/publicReadPaths';

export const httpPublicContent: PublicContentReader = {
  async topics(subject, search, after, signal) {
    const params = new URLSearchParams({ published: 'true', limit: '100', subject });
    if (search) params.set('q', search);
    if (after) params.set('after', after);
    const response = await readCatalog(`/api/v1/public-sets?${params}`, signal);
    return { items: (await response.json()) as PublicSet[], nextCursor: response.headers.get('X-Next-Cursor') };
  },
  async subjects(signal) {
    const response = await readCatalog('/api/v1/public-sets/catalog/subjects', signal);
    return response.json() as Promise<ReviewerSubject[]>;
  },
  async groups(signal) {
    const response = await readCatalog('/api/v1/public-sets/catalog/groups', signal);
    return response.json() as Promise<ReviewerGroup[]>;
  },
  sharedSummary: (code) =>
    readSummary('shareCode', code, `/api/v1/public-sets/share/${encodeURIComponent(code)}/summary`),
  summary: (key) => readSummary('setKey', key, `/api/v1/public-sets/${encodeURIComponent(key)}`),
  trialCards: (key) => getJsonOrNull<TrialCards>(trialCardsPath(key), 'no-cache'),
  async sharedDeck(code) {
    const deck = takePageData<SharedDeck>(SHARED_DECK_META);
    if (deck?.code === code) return deck;
    const path = `/api/v1/shared-decks/${encodeURIComponent(code)}`;
    const response = await readPublic(path);
    if (response.status !== 404) return (await response.json()) as SharedDeck;
    const { beingChecked } = (await response.json().catch(() => ({}))) as { beingChecked?: boolean };
    return beingChecked ? 'being-checked' : 'off';
  },
  async sharedDeckVisit(code) {
    const visit = await getJsonOrNull<Partial<SharedDeckVisit>>(`/api/v1/deck-links/${encodeURIComponent(code)}`);
    return { deckId: visit?.deckId ?? null, copyId: visit?.copyId ?? null };
  },
};

async function readSummary(field: 'shareCode' | 'setKey', id: string, path: string): Promise<PublicSet | null> {
  const set = takePageData<PublicSet>(REVIEWER_PREVIEW_META);
  if (set?.[field] === id) return set;
  return getJsonOrNull<PublicSet>(path);
}

/** The server writes the first page's own data into the HTML. It answers one read, because it can be old by the next. */
function takePageData<T>(name: string): T | undefined {
  const data = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  data?.remove();
  return data ? (JSON.parse(data.content) as T) : undefined;
}

async function readCatalog(path: string, signal: AbortSignal) {
  const response = await sameOriginRequest(path, { headers: { Accept: 'application/json' }, signal });
  if (response.status === 503) throw new PublicCatalogBusy();
  if (!response.ok) throw new Error(`GET ${path} answered ${response.status}`);
  return response;
}

async function getJsonOrNull<T>(path: string, cache?: RequestCache): Promise<T | null> {
  const response = await readPublic(path, cache);
  return response.status === 404 ? null : ((await response.json()) as T);
}

async function readPublic(path: string, cache: RequestCache = 'no-store') {
  const response = await sameOriginPublicRead(path, { headers: { Accept: 'application/json' }, cache });
  if (response.status === 503) throw new PublicCatalogBusy();
  if (!response.ok && response.status !== 404) throw new Error(`GET ${path} answered ${response.status}`);
  return response;
}
