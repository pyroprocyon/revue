/** A student's deck as its link shows it to anyone. `cards` is empty when the deck is too short for a trial. */
export type SharedDeck = {
  code: string;
  title: string;
  sharer: string;
  cardCount: number;
  nextTest: SharedTest | null;
  cards: SharedDeckCard[];
};

export type SharedDeckCard = {
  key: string;
  question: string;
  answer: string;
  explanation: string | null;
  memoryHook: string | null;
};

export type SharedTest = { date: string; type: 'QUIZ' | 'EXAM'; daysLeft: number };

/** The signed-in visitor's own deck behind a link, or the copy they saved of a classmate's. */
export type SharedDeckVisit = { deckId: string | null; copyId: string | null };

/** A link that shows no deck. Reports can turn one off until the maintainer checks it. */
export type LinkOff = 'off' | 'being-checked';

/** What the deck's owner sees. `code` is null until the link is first turned on. */
export type DeckLink = {
  code: string | null;
  on: boolean;
  /** Why the owner can't turn it on. */
  blocked: 'BEING_CHECKED' | 'KEPT_OFF' | 'ORIGINAL_KEPT_OFF' | 'SHARING_ENDED' | null;
  /** The word in the deck's name that keeps it off a public link. */
  blockedWord: string | null;
  showsTest: boolean;
  nextTest: Omit<SharedTest, 'daysLeft'> | null;
  /** How many people reported wrong answers in the cards as they are now. */
  wrongAnswerReports: number;
};

/** What the Share button shows. NEWS is a check, or reports of wrong answers that the owner hasn't read. */
export type LinkSign = 'ON' | 'NEWS' | null;

export const REPORT_REASONS = [
  { reason: 'INSULTS', label: 'Insults or exposes someone', hint: 'Bullying, threats or private details' },
  { reason: 'HARMFUL', label: 'Sexual, violent or hateful' },
  { reason: 'FAKE', label: 'Fake news or a scam' },
  { reason: 'NOT_THEIRS', label: 'Not theirs to share', hint: 'Copied from a book, or a leaked exam' },
  { reason: 'WRONG_ANSWERS', label: 'Wrong answers', hint: 'Goes to the sender, so they can fix it' },
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number]['reason'];

/** One network sent more reports than the server takes at once. */
export class TooManyReports extends Error {}

export function testDistanceText({ type, daysLeft }: Pick<SharedTest, 'type' | 'daysLeft'>) {
  const noun = type === 'QUIZ' ? 'Quiz' : 'Exam';
  if (daysLeft === 0) return `${noun} today`;
  return daysLeft === 1 ? `${noun} tomorrow` : `${noun} in ${daysLeft} days`;
}
