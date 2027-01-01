import {
  DELETION_TOAST_MS,
  DeckFailure,
  type CardDeletion,
  type CardDeletionState,
  type CardImport,
  type CardRestoration,
  type Deck,
  type DeckDeletion,
  type DeckCard,
  type DeckCardPage,
  type DeckGateway,
  type PracticeSuggestions,
  type RecentlyDeleted,
  type RecoveryPage,
} from '../application/decks';
import type { DeckLink } from '../application/sharedDeck';
import { sessionSnapshot } from '../../../shared/navigation/sessionChanges';
import { DECK_LIST_PATH, cardsReadPath, collectionPath } from '../../../shared/http/collectionReadPaths';
import { startupRequestTime } from '../../../shared/http/collectionStartup';
import {
  answeredByOlderServer,
  isOutdatedPageRefusal,
  prepareCsrfToken,
  sameOriginLearnerRead,
  sameOriginWrite,
} from '../../../shared/http/sameOriginRequest';

const CONFLICT_REASONS = {
  DECK_LIMIT: 'deck-limit',
  CARD_LIMIT: 'card-limit',
  TEXT_LIMIT: 'text-limit',
  STALE_CARD: 'stale-card',
  STALE_DECK: 'stale-deck',
  CREATE_CONFLICT: 'create-conflict',
  LINK_TAKEN_DOWN: 'link-taken-down',
  NAME_NOT_SHAREABLE: 'name-not-shareable',
} as const;

async function checked(response: Response): Promise<Response> {
  if (isOutdatedPageRefusal(response)) throw new DeckFailure('outdated');
  if (response.status === 401) throw new DeckFailure('signed-out');
  if (response.status === 403) throw new DeckFailure('expired-form');
  if (response.status === 404) {
    throw new DeckFailure((await hasProblemReason(response, 'NOT_FOUND')) ? 'not-found' : 'outdated');
  }
  if (response.status === 503 && (await hasProblemReason(response, 'DELETION_UNAVAILABLE'))) {
    throw new DeckFailure('deletion-unavailable');
  }
  if (response.status === 410) throw new DeckFailure('undo-expired');
  if (response.status === 422) throw new DeckFailure('invalid');
  if (response.status === 409) {
    const problem = (await response.json()) as {
      reason?: keyof typeof CONFLICT_REASONS;
      availableCards?: number;
      retryAfterSeconds?: number;
      blockedWord?: string;
    };
    throw new DeckFailure(
      (problem.reason && CONFLICT_REASONS[problem.reason]) ?? 'unknown',
      problem.availableCards,
      problem.retryAfterSeconds,
      problem.blockedWord,
    );
  }
  if (!response.ok) throw new DeckFailure('unknown');
  return response;
}

async function hasProblemReason(response: Response, reason: string): Promise<boolean> {
  try {
    const problem = (await response.json()) as { reason?: string };
    return problem.reason === reason;
  } catch {
    return false;
  }
}

/** A lost connection leaves the result unknown, never assumed. */
async function write(
  path: string,
  method: 'POST' | 'PATCH' | 'DELETE' | 'PUT',
  body?: unknown,
  headers?: Record<string, string>,
  learner?: string,
): Promise<Response> {
  try {
    const response = await sameOriginWrite(
      path,
      {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      learner,
    );
    if (response.status === 405) throw new DeckFailure('outdated');
    return await checked(response);
  } catch (error) {
    if (error instanceof DeckFailure) throw error;
    throw new DeckFailure('unknown');
  }
}

async function confirmed<T>(response: Response): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch {
    throw new DeckFailure('unknown');
  }
}

type DeletionDto = Omit<DeckDeletion, 'expiresAt' | 'studyRefreshAt' | 'toastExpiresAt'> & {
  deletedAt?: string;
  undoUntil: string;
};

function deletionWithDeadline(deletion: DeletionDto, serverTime: string, requestedAt: number): DeckDeletion {
  const { undoUntil, deletedAt, ...fields } = deletion;
  const serverNow = Date.parse(serverTime);
  const remaining = Math.min(86_400_000, Math.max(0, Date.parse(undoUntil) - serverNow));
  const toastAge = deletedAt ? Math.max(0, serverNow - Date.parse(deletedAt)) : 0;
  return {
    ...fields,
    expiresAt: requestedAt + remaining,
    studyRefreshAt: Date.now() + remaining,
    toastExpiresAt: requestedAt + Math.min(remaining, Math.max(0, DELETION_TOAST_MS - toastAge)),
  };
}

async function retryUnconfirmed<T>(operation: () => Promise<T>): Promise<T> {
  const revision = sessionSnapshot();
  try {
    return await operation();
  } catch (error) {
    if (!(error instanceof DeckFailure) || error.reason !== 'unknown' || sessionSnapshot() !== revision) throw error;
    try {
      return await operation();
    } catch (retryError) {
      // A retry blocked by the feature flag or deadline cannot confirm an earlier write.
      if (
        retryError instanceof DeckFailure &&
        (retryError.reason === 'deletion-unavailable' || retryError.reason === 'undo-expired')
      ) {
        throw error;
      }
      throw retryError;
    }
  }
}

type CardDeletionDto = Omit<CardDeletion, 'expiresAt' | 'restoration'> & { undoUntil: string };

async function confirmedCardDeletion(response: Response, requestedAt: number): Promise<CardDeletion> {
  const { deletion, serverTime, restoration } = await confirmed<{
    deletion: CardDeletionDto;
    serverTime: string;
    restoration?: CardRestoration | null;
  }>(response);
  const { undoUntil, ...fields } = deletion;
  const remaining = Math.max(0, Date.parse(undoUntil) - Date.parse(serverTime));
  return { ...fields, expiresAt: requestedAt + remaining, restoration };
}

const cardDeletionsPath = (deckId: string) => `/api/v1/decks/${encodeURIComponent(deckId)}/cards/deletions`;

const deckLinkPath = (deckId: string) => `/api/v1/decks/${encodeURIComponent(deckId)}/link`;

async function readRecentlyDeleted(username: string, signal?: AbortSignal): Promise<RecentlyDeleted> {
  const requestedAt = Date.now();
  const response = await checked(await sameOriginLearnerRead('/api/v1/decks/deletions', username, signal));
  const result = await confirmed<Omit<RecentlyDeleted, 'requestedAt'>>(response);
  return { ...result, requestedAt };
}

export const httpDecks: DeckGateway = {
  prepareWrite: prepareCsrfToken,
  async list(username, signal) {
    const appRequestedAt = Date.now();
    const response = await checked(await sameOriginLearnerRead(DECK_LIST_PATH, username, signal));
    const requestedAt = startupRequestTime(response) ?? appRequestedAt;
    const result = (await response.json()) as { items: Deck[]; serverTime: string; undoableDeletions?: DeletionDto[] };
    return {
      items: result.items,
      undoableDeletions: (result.undoableDeletions ?? []).map((row) =>
        deletionWithDeadline(row, result.serverTime, requestedAt),
      ),
    };
  },
  async recentlyDeleted(username, signal) {
    const result = await readRecentlyDeleted(username, signal);
    const serverTime = Date.parse(result.serverTime);
    const elapsed = Date.now() - result.requestedAt;
    const nearExpiry = [...result.decks, ...(result.cards ?? [])].some(
      ({ undoUntil }) => Date.parse(undoUntil) - serverTime <= elapsed,
    );
    return nearExpiry ? readRecentlyDeleted(username, signal) : result;
  },
  async recoveryItems(username, { requestId, deckId, page }, signal) {
    const base = deckId === undefined ? '/api/v1/decks/deletions' : cardDeletionsPath(deckId);
    const path = `${base}/${encodeURIComponent(requestId)}/items?page=${page}`;
    return confirmed<RecoveryPage>(await checked(await sameOriginLearnerRead(path, username, signal)));
  },
  async create(title, requestId) {
    return confirmed<Deck>(await write('/api/v1/decks', 'POST', { title }, { 'Idempotency-Key': requestId }));
  },
  async rename(deckId, title, expectedTitle) {
    const path = `/api/v1/decks/${encodeURIComponent(deckId)}`;
    const target = expectedTitle === undefined ? path : `${path}/rename`;
    return confirmed<Deck>(await write(target, 'PATCH', { title, expectedTitle }));
  },
  async setArchived(deckId, archived) {
    await write(`/api/v1/decks/${encodeURIComponent(deckId)}/archive`, archived ? 'PUT' : 'DELETE');
  },
  async deleteConfirmed(username, decks, requestId) {
    return retryUnconfirmed(async () => {
      const requestedAt = Date.now();
      const response = await write(
        '/api/v1/decks/deletions',
        'POST',
        { decks, action: 'DELETE' },
        {
          'Idempotency-Key': requestId,
        },
        username,
      );
      const result = await confirmed<{ deletion: DeletionDto; serverTime: string }>(response);
      return deletionWithDeadline(result.deletion, result.serverTime, requestedAt);
    });
  },
  async undoDeletion(username, requestId, ids) {
    const action = ids ? 'restore' : 'undo';
    const path = `/api/v1/decks/deletions/${encodeURIComponent(requestId)}/${action}`;
    const result = await retryUnconfirmed(async () =>
      confirmed<{ items: Deck[] }>(await write(path, 'POST', ids ? { ids } : undefined, undefined, username)),
    );
    return result.items;
  },
  async applyBulkAction(decks, action) {
    await write('/api/v1/decks/bulk', 'POST', { decks, action });
  },
  async cards(username, deckId, query, signal) {
    const path = cardsReadPath(collectionPath('deck', deckId), query);
    const response = await sameOriginLearnerRead(path, username, signal);
    if (await answeredByOlderServer(response)) throw new DeckFailure('outdated');
    return (await checked(response)).json() as Promise<DeckCardPage>;
  },
  async practiceSuggestions(username, deckId, signal) {
    const path = `/api/v1/decks/${encodeURIComponent(deckId)}/practice/suggestions`;
    return confirmed<PracticeSuggestions>(await checked(await sameOriginLearnerRead(path, username, signal)));
  },
  async practiceCard(username, deckId, cardId, signal) {
    const path = `/api/v1/decks/${encodeURIComponent(deckId)}/practice/cards/${encodeURIComponent(cardId)}`;
    return confirmed<DeckCard>(await checked(await sameOriginLearnerRead(path, username, signal)));
  },
  async logPractice(username, deckId, cardId, entry) {
    const path = `/api/v1/decks/${encodeURIComponent(deckId)}/practice/cards/${encodeURIComponent(cardId)}/reveals`;
    await write(path, 'POST', entry, undefined, username);
  },
  async link(username, deckId, signal) {
    return confirmed<DeckLink>(await checked(await sameOriginLearnerRead(deckLinkPath(deckId), username, signal)));
  },
  async saveLink(username, deckId, link) {
    return confirmed<DeckLink>(await write(deckLinkPath(deckId), 'PUT', link, undefined, username));
  },
  async markWrongAnswersSeen(username, deckId) {
    await write(`${deckLinkPath(deckId)}/reports/seen`, 'POST', undefined, undefined, username);
  },
  async saveCopy(code) {
    return confirmed<Deck>(await write(`/api/v1/deck-links/${encodeURIComponent(code)}/copy`, 'POST'));
  },
  async addCard(deckId, draft, requestId) {
    return confirmed<DeckCard>(
      await write(`/api/v1/decks/${encodeURIComponent(deckId)}/cards`, 'POST', draft, { 'Idempotency-Key': requestId }),
    );
  },
  async importCards(deckId, cards, requestId) {
    return confirmed<CardImport>(
      await write(
        `/api/v1/decks/${encodeURIComponent(deckId)}/import`,
        'POST',
        { cards },
        { 'Idempotency-Key': requestId },
      ),
    );
  },
  async editCard(cardId, draft, expectedVersion) {
    return confirmed<DeckCard>(
      await write(`/api/v1/cards/${encodeURIComponent(cardId)}`, 'PATCH', draft, {
        'X-Content-Version': String(expectedVersion),
      }),
    );
  },
  async removeCards(username, deckId, cards, requestId) {
    return retryUnconfirmed(async () => {
      const requestedAt = Date.now();
      const response = await write(
        cardDeletionsPath(deckId),
        'POST',
        { cards },
        { 'Idempotency-Key': requestId },
        username,
      );
      return confirmedCardDeletion(response, requestedAt);
    });
  },
  async cardDeletion(username, deckId, requestId) {
    const requestedAt = Date.now();
    const path = `${cardDeletionsPath(deckId)}/${encodeURIComponent(requestId)}`;
    try {
      return await confirmedCardDeletion(await checked(await sameOriginLearnerRead(path, username)), requestedAt);
    } catch (error) {
      if (error instanceof DeckFailure && error.reason === 'not-found') return null;
      throw error;
    }
  },
  async undoCardDeletion(username, deckId, requestId, ids) {
    const action = ids ? 'restore' : 'undo';
    const path = `${cardDeletionsPath(deckId)}/${encodeURIComponent(requestId)}/${action}`;
    return retryUnconfirmed(async () =>
      confirmed<CardRestoration>(await write(path, 'POST', ids ? { ids } : undefined, undefined, username)),
    );
  },
  async cardDeletionState(username, deckId, cards) {
    const path = `/api/v1/decks/${encodeURIComponent(deckId)}/cards/bulk-delete/check`;
    return confirmed<CardDeletionState>(await write(path, 'POST', { cards }, undefined, username));
  },
};
