import type { SharedDeck } from './sharedDeck';

export type PublicSet = {
  setKey: string;
  shareCode: string;
  title: string;
  description: string;
  publisherName: string;
  subject?: string;
  cardCount: number;
  trialAvailable: boolean;
  saveAllowed: boolean;
  sampleQuestion?: string;
};

/** A flashcard: the question on the front, the answer and its optional note and source on the back. */
export type TrialCard = {
  key: string;
  question: string;
  answer: string;
  /** A short note under the answer, when the card's author wrote one. */
  explanation: string | null;
  source: string | null;
};

export type TrialCards = {
  setTitle: string;
  publisherName: string;
  shareCode: string;
  saveAllowed: boolean;
  cards: TrialCard[];
};

export type PublicSetPage = { items: PublicSet[]; nextCursor: string | null };
export type ReviewerGroup = { title: string; reviewers: PublicSet[] };
export type ReviewerSubject = { subject: string; topicCount: number };

/** The server limits concurrent public catalog reads and answers an extra one with 503 and Retry-After: 1. */
export class PublicCatalogBusy extends Error {
  constructor() {
    super('The public catalog is busy');
  }
}

/** Application read port; App supplies its HTTP implementation to the screens. */
export interface PublicContentReader {
  groups: (signal: AbortSignal) => Promise<ReviewerGroup[]>;
  topics: (subject: string, search: string, after: string | undefined, signal: AbortSignal) => Promise<PublicSetPage>;
  subjects: (signal: AbortSignal) => Promise<ReviewerSubject[]>;
  sharedSummary: (code: string) => Promise<PublicSet | null>;
  summary: (setKey: string) => Promise<PublicSet | null>;
  trialCards: (setKey: string) => Promise<TrialCards | null>;
  /** Null when nobody has that link, or it is off. */
  sharedDeck: (code: string) => Promise<SharedDeck | null>;
  /** The signed-in visitor's own deck behind a link, or null for a classmate's. */
  ownDeckId: (code: string) => Promise<string | null>;
}
