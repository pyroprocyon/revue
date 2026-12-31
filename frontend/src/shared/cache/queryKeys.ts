import { hashKey } from '@tanstack/react-query';

export const pendingLoginKey = ['account', 'pending-login'] as const;

const savedSetCardsOf = (username: string) => ['library', 'cards', username] as const;
const savedSetCards = (username: string, setId: string) => [...savedSetCardsOf(username), setId] as const;

export const libraryKeys = {
  all: ['library'] as const,
  lists: ['library', 'list'] as const,
  listsOf: (username: string) => ['library', 'list', username] as const,
  page: (username: string, after?: string, group?: 'active' | 'paused') =>
    ['library', 'list', username, after, group] as const,
  savedKeyLists: ['library', 'saved-keys'] as const,
  savedKeys: (username: string) => ['library', 'saved-keys', username] as const,
  detailsOf: (username: string) => ['library', 'detail', username] as const,
  detail: (username: string, id: string) => ['library', 'detail', username, id] as const,
  cardPagesOf: savedSetCardsOf,
  cardPages: savedSetCards,
  cardPage: (username: string, setId: string, query: { after?: string; search?: string }) =>
    [...savedSetCards(username, setId), query.search, query.after] as const,
  membership: (setId: string) => ['library', 'membership', setId] as const,
};

const allDeckCardPages = (username: string) => ['decks', username, 'cards'] as const;
const deckCardPages = (username: string, deckId: string) => [...allDeckCardPages(username), deckId] as const;

export const deckKeys = {
  all: ['decks'] as const,
  list: (username: string) => ['decks', username, 'list'] as const,
  recentlyDeleted: (username: string) => ['decks', username, 'recently-deleted'] as const,
  link: (username: string, deckId: string) => ['deck-links', username, deckId] as const,
  allCardPages: allDeckCardPages,
  cardPages: deckCardPages,
  cardPage: (username: string, deckId: string, query: { after?: string; search?: string }) =>
    [...deckCardPages(username, deckId), query.search, query.after] as const,
  allPracticeSuggestions: (username: string) => ['decks', username, 'practice'] as const,
  practiceSuggestions: (username: string, deckId: string) => ['decks', username, 'practice', deckId] as const,
  /** Each shown question reads its card again, so the step keeps a late answer from an earlier step out. */
  practiceCard: (username: string, deckId: string, cardId: string, step: number) =>
    ['decks', username, 'practice-card', deckId, cardId, step] as const,
};

export const reviewKeys = {
  all: ['reviews'] as const,
  of: (username: string) => ['reviews', username] as const,
  today: (username: string) => ['reviews', username, 'today'] as const,
  /** Every change that refreshes Today also refreshes the exam counts under it. */
  exams: (username: string) => ['reviews', username, 'today', 'exams'] as const,
  /** Every change that refreshes Today can also change the Aces. */
  aces: (username: string) => ['reviews', username, 'today', 'aces'] as const,
  /** The date and decks decide the answer, so an answer from before either changed is never shown. */
  examAces: (
    username: string,
    { id, date, covers }: Readonly<{ id: string; date: string; covers: readonly string[] }>,
  ) => ['reviews', username, 'today', 'exam-aces', id, date, covers] as const,
  todayQueues: (username: string) => ({
    queryKey: reviewKeys.today(username),
    predicate: ({ queryHash }: Readonly<{ queryHash: string }>) =>
      queryHash !== hashKey(reviewKeys.exams(username)) && queryHash !== hashKey(reviewKeys.aces(username)),
  }),
  topic: (username: string, topic: string, includeNew: boolean) =>
    ['reviews', username, 'today', topic, includeNew] as const,
  batch: (username: string, visit: string) => ['reviews', username, 'batch', visit] as const,
};
