/** One deck or saved reviewer, by its topic ID, with its active cards. */
export type DeckAces = Readonly<{ id: string; cards: number; aces: number }>;

/**
 * `dueBeforeExam` is true when Revue will ask one of the Aces again before exam day. `studyDone` is present only without
 * an Ace.
 */
export type ExamAces = Readonly<{
  decks: readonly DeckAces[];
  dueBeforeExam: boolean;
  studyDone: Readonly<{ cards: number; days: number }> | null;
}>;

const LARGEST_SHARE_FIRST = [
  [1, 'black-steel'],
  [3 / 4, 'platinum'],
  [1 / 2, 'gold'],
  [1 / 3, 'silver'],
  [1 / 6, 'copper'],
] as const;

export type DeckMetal = (typeof LARGEST_SHARE_FIRST)[number][1] | 'iron';

export function deckMetal({ aces, cards }: DeckAces): DeckMetal {
  return LARGEST_SHARE_FIRST.find(([smallest]) => aces / cards >= smallest)?.[1] ?? 'iron';
}

export function strongestFirst<Deck extends DeckAces>(decks: readonly Deck[]) {
  return decks.toSorted((one, other) => other.aces / other.cards - one.aces / one.cards || other.aces - one.aces);
}
