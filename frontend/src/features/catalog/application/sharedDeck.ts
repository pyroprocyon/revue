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

/** What the deck's owner sees. `code` is null until the link is first turned on. */
export type DeckLink = {
  code: string | null;
  on: boolean;
  takenDown: boolean;
  showsTest: boolean;
  nextTest: Omit<SharedTest, 'daysLeft'> | null;
};

/** The same words as the server's link preview, so the sharer sees what their class will see. */
export function linkPreviewText(cardCount: number, sharer: string, trialCards: number): string {
  const count = `${cardCount.toLocaleString('en-US')} ${cardCount === 1 ? 'card' : 'cards'}`;
  const made = `${count} from ${sharer}.`;
  if (cardCount < trialCards) return made;
  const offer = cardCount === trialCards ? 'Try them all free' : `Try ${trialCards} free`;
  return `${made} ${offer}, no account needed.`;
}
