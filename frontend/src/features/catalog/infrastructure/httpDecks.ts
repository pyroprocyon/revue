import {
  DeckFailure,
  type CardDeletionState,
  type CardImport,
  type Deck,
  type DeckDeletion,
  type DeckCard,
  type DeckCardPage,
  type DeckGateway,
} from '../application/decks';
import { sessionSnapshot } from '../../../shared/navigation/sessionChanges';
import {
  answeredByOlderServer,
  isOutdatedPageRefusal,
  prepareCsrfToken,
  sameOriginLearnerRead,
  sameOriginRequest,
  sameOriginWrite,
} from '../../../shared/http/sameOriginRequest';

const CONFLICT_REASONS = {
  DECK_LIMIT: 'deck-limit',
  CARD_LIMIT: 'card-limit',
  STALE_CARD: 'stale-card',
  STALE_DECK: 'stale-deck',
  CREATE_CONFLICT: 'create-conflict',
} as const;

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await sameOriginRequest(path, init);
  if (await answeredByOlderServer(response)) throw new DeckFailure('outdated');
  return checked(response);
}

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
    };
    throw new DeckFailure(
      (problem.reason && CONFLICT_REASONS[problem.reason]) ?? 'unknown',
      problem.availableCards,
      problem.retryAfterSeconds,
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

type DeletionDto = Omit<DeckDeletion, 'expiresAt' | 'studyRefreshAt'> & { undoUntil: string };

function deletionWithDeadline(deletion: DeletionDto, serverTime: string, requestedAt: number): DeckDeletion {
  const { undoUntil, ...fields } = deletion;
  const remaining = Math.min(60_000, Math.max(0, Date.parse(undoUntil) - Date.parse(serverTime)));
  return { ...fields, expiresAt: requestedAt + remaining, studyRefreshAt: Date.now() + remaining };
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
      // An instance with deletion disabled cannot confirm the outcome of the first request.
      if (retryError instanceof DeckFailure && retryError.reason === 'deletion-unavailable') throw error;
      throw retryError;
    }
  }
}

export const httpDecks: DeckGateway = {
  prepareWrite: prepareCsrfToken,
  async list(username, signal) {
    const requestedAt = Date.now();
    const response = await checked(await sameOriginLearnerRead('/api/v1/decks', username, signal));
    const result = (await response.json()) as { items: Deck[]; serverTime: string; undoableDeletions?: DeletionDto[] };
    return {
      items: result.items,
      undoableDeletions: (result.undoableDeletions ?? []).map((row) =>
        deletionWithDeadline(row, result.serverTime, requestedAt),
      ),
    };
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
  async undoDeletion(username, requestId) {
    const path = `/api/v1/decks/deletions/${encodeURIComponent(requestId)}/undo`;
    const result = await retryUnconfirmed(async () =>
      confirmed<{ items: Deck[] }>(await write(path, 'POST', undefined, undefined, username)),
    );
    return result.items;
  },
  async applyBulkAction(decks, action) {
    await write('/api/v1/decks/bulk', 'POST', { decks, action });
  },
  async cards(deckId, { after, search, dueOnly }, signal) {
    const params = new URLSearchParams();
    if (after) params.set('after', after);
    if (search) params.set('q', search);
    if (dueOnly) params.set('due', 'true');
    const suffix = params.size ? `?${params.toString()}` : '';
    const response = await request(`/api/v1/decks/${encodeURIComponent(deckId)}/cards${suffix}`, { signal });
    return response.json() as Promise<DeckCardPage>;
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
  async removeCards(username, deckId, cards) {
    await write(
      `/api/v1/decks/${encodeURIComponent(deckId)}/cards/bulk-delete`,
      'POST',
      { cards },
      undefined,
      username,
    );
  },
  async cardDeletionState(username, deckId, cards) {
    const path = `/api/v1/decks/${encodeURIComponent(deckId)}/cards/bulk-delete/check`;
    return confirmed<CardDeletionState>(await write(path, 'POST', { cards }, undefined, username));
  },
};
