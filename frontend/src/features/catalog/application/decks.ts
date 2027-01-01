import type { DeckLink, LinkSign } from './sharedDeck';

export type Deck = { id: string; title: string; cardCount: number; archived: boolean };
export type BulkDeckAction = 'PAUSE' | 'RESUME' | 'DELETE';
export type DeckActionTarget = Pick<Deck, 'id' | 'title' | 'archived'>;
export type DeckDeletion = {
  requestId: string;
  deckIds: string[];
  expiresAt: number;
  toastExpiresAt: number;
  studyRefreshAt: number;
  restored: boolean;
  firstTitle?: string | null;
};
export type DeckList = { items?: Deck[]; undoableDeletions: DeckDeletion[] };
export type RecentDeckDeletion = {
  requestId: string;
  firstId?: string;
  firstTitle: string | null;
  deckCount: number;
  cardCount: number;
  undoUntil: string;
};
export type RecentCardDeletion = {
  requestId: string;
  deckId: string;
  deckTitle: string;
  firstId?: string;
  firstQuestion: string | null;
  cardCount: number;
  undoUntil: string;
};
export type RecoveryItem = { id: string; name: string; cardCount?: number | null };
export type RecoveryPage = { items: RecoveryItem[]; hasNext: boolean };
export type RecentlyDeleted = {
  decks: RecentDeckDeletion[];
  cards: RecentCardDeletion[];
  serverTime: string;
  requestedAt: number;
};
export const DELETION_TOAST_MS = 8_000;
export const deckListItems = (list: DeckList) => list.items;
export type DeckCard = {
  id: string;
  question: string;
  answer: string;
  explanation: string | null;
  memoryHook: string | null;
  source: string | null;
  contentVersion: number;
};
export type CardDraft = {
  question: string;
  answer: string;
  explanation: string;
  memoryHook: string;
  source: string;
};
/** The learner's review state for a deck. A paused deck has nothing due or new and no next date. */
export type DeckProgress = {
  dueCards: number;
  newCards: number;
  /** Missing while an older server answers, for example during a rollback, so the allowance is unknown. */
  newCardsLeftToday?: number;
  nextReviewDate: string | null;
};
export type DeckCardPage = {
  deck: Deck;
  progress: DeckProgress;
  items: DeckCard[];
  dueCardIds: string[];
  nextCursor: string | null;
  /** Missing while an older server answers. */
  linkSign?: LinkSign;
};
export type DeckCardQuery = { after?: string; search?: string };

export const MAX_PRACTICE_CARDS = 5;
/** A suggested card and its latest scheduled rating on the current text: Missed (AGAIN) or Hard. */
export type PracticeSuggestion = { card: DeckCard; rating: 'AGAIN' | 'HARD' };
export type PracticeSuggestions = { items: PracticeSuggestion[] };

/** One card revealed or skipped in Focus Practice. `revealMs` is null when the learner left the page. */
export type PracticeLogEntry = { contentVersion: number } & (
  { outcome: 'REVEALED'; revealMs: number | null; answerTyped: boolean } | { outcome: 'SKIPPED' }
);

/** The server enforces the same limits; the forms use them so a learner sees the limit while typing. */
export const DECK_TITLE_MAX_LENGTH = 50;

// Java String.strip() keeps nonbreaking spaces and BOMs, and strips the ASCII information separators.
export function storedDeckTitle(title: string): string {
  let start = 0;
  let end = title.length;
  while (start < end && deckTitleWhitespace(title.charAt(start))) start++;
  while (end > start && deckTitleWhitespace(title.charAt(end - 1))) end--;
  return title.slice(start, end);
}

function deckTitleWhitespace(character: string): boolean {
  const code = character.codePointAt(0) ?? 0;
  return (code >= 0x1c && code <= 0x1f) || (character.trim() === '' && !'\u00a0\u2007\u202f\ufeff'.includes(character));
}
export const CARD_SEARCH_MAX_LENGTH = 200;
export const CARD_FIELD_MAX_LENGTH = {
  question: 500,
  answer: 190,
  explanation: 2000,
  memoryHook: 300,
  source: 500,
} as const satisfies Record<keyof CardDraft, number>;

export type DeckFailureReason =
  | 'signed-out'
  | 'expired-form'
  | 'not-found'
  | 'invalid'
  | 'deck-limit'
  | 'card-limit'
  | 'text-limit'
  | 'stale-card'
  | 'stale-deck'
  | 'undo-expired'
  | 'deletion-unavailable'
  | 'link-taken-down'
  | 'name-not-shareable'
  | 'create-conflict'
  | 'outdated'
  | 'unknown';

export class DeckFailure extends Error {
  readonly availableCards: number | undefined;

  constructor(
    public readonly reason: DeckFailureReason,
    availableCards?: number,
    public readonly retryAfterSeconds?: number,
    /** The word that a shared deck can't have in its name. */
    public readonly blockedWord?: string,
  ) {
    super(reason);
    this.availableCards = availableCards;
  }
}

/** One confirmed import. A retry of the same import returns the same count. */
export type CardDeletionTarget = Pick<DeckCard, 'id' | 'contentVersion'>;
export type CardDeletionState = 'DELETED' | 'UNCHANGED' | 'CHANGED';
export type CardDeletion = {
  requestId: string;
  deckId: string;
  cardCount: number;
  expiresAt: number;
  restored: boolean;
  restoredCardIds?: string[];
  restoration?: CardRestoration | null;
};

export type CardRestoration = { cardCount: number; deckTitle: string };

export type CardImport = { deckId: string; importedCards: number };
export type CardToImport = { question: string; answer: string; explanation?: string };

/** A learner's private decks and cards. Every result is confirmed by the server. */
export interface DeckGateway {
  prepareWrite: (this: void) => void;
  list: (username: string, signal?: AbortSignal) => Promise<DeckList>;
  recentlyDeleted: (username: string, signal?: AbortSignal) => Promise<RecentlyDeleted>;
  recoveryItems: (
    username: string,
    batch: { requestId: string; deckId?: string; page: number },
    signal?: AbortSignal,
  ) => Promise<RecoveryPage>;
  create: (title: string, requestId: string) => Promise<Deck>;
  rename: (deckId: string, title: string, expectedTitle?: string) => Promise<Deck>;
  setArchived: (deckId: string, archived: boolean) => Promise<void>;
  deleteConfirmed: (username: string, decks: DeckActionTarget[], requestId: string) => Promise<DeckDeletion>;
  undoDeletion: (username: string, requestId: string, ids?: readonly string[]) => Promise<Deck[]>;
  applyBulkAction: (decks: DeckActionTarget[], action: Exclude<BulkDeckAction, 'DELETE'>) => Promise<void>;
  cards: (
    this: void,
    username: string,
    deckId: string,
    query: DeckCardQuery,
    signal?: AbortSignal,
  ) => Promise<DeckCardPage>;
  /** Practice reads never change schedules, ratings or the daily allowance. */
  practiceSuggestions: (
    this: void,
    username: string,
    deckId: string,
    signal?: AbortSignal,
  ) => Promise<PracticeSuggestions>;
  /** The card as it is now, refused with `not-found` once it left the learner's deck. */
  practiceCard: (username: string, deckId: string, cardId: string, signal?: AbortSignal) => Promise<DeckCard>;
  /** Adds to the practice log, which changes no schedule, rating or daily allowance. */
  logPractice: (username: string, deckId: string, cardId: string, entry: PracticeLogEntry) => Promise<void>;
  link: (this: void, username: string, deckId: string, signal?: AbortSignal) => Promise<DeckLink>;
  /** Turning a link on again keeps its code. */
  saveLink: (
    this: void,
    username: string,
    deckId: string,
    link: Pick<DeckLink, 'on' | 'showsTest'>,
  ) => Promise<DeckLink>;
  markWrongAnswersSeen: (this: void, username: string, deckId: string) => Promise<void>;
  /** Saving a deck again returns the copy the learner still has. */
  saveCopy: (this: void, code: string) => Promise<Deck>;
  addCard: (deckId: string, draft: CardDraft, requestId: string) => Promise<DeckCard>;
  /** Saves all the cards or none. Reusing the request ID for the same deck and cards returns the first result. */
  importCards: (
    deckId: string,
    pasted: { cards: CardToImport[]; fromAiChat: boolean },
    requestId: string,
  ) => Promise<CardImport>;
  editCard: (cardId: string, draft: CardDraft, expectedVersion: number) => Promise<DeckCard>;
  removeCards: (
    username: string,
    deckId: string,
    cards: readonly CardDeletionTarget[],
    requestId: string,
  ) => Promise<CardDeletion>;
  cardDeletion: (username: string, deckId: string, requestId: string) => Promise<CardDeletion | null>;
  undoCardDeletion: (
    username: string,
    deckId: string,
    requestId: string,
    ids?: readonly string[],
  ) => Promise<CardRestoration>;
  cardDeletionState: (
    username: string,
    deckId: string,
    cards: readonly CardDeletionTarget[],
  ) => Promise<CardDeletionState>;
}
