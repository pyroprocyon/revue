/** One deck or saved reviewer, by its topic ID, with its active cards. Every Ace is also a Keeper. */
export type DeckAces = Readonly<{ id: string; cards: number; keepers: number; aces: number }>;

/**
 * `dueBeforeExam` is true when Revue will ask one of the Keepers again before exam day. `studyDone` is present only
 * without a Keeper.
 */
export type ExamAces = Readonly<{
  decks: readonly DeckAces[];
  dueBeforeExam: boolean;
  studyDone: Readonly<{ cards: number; days: number }> | null;
}>;

const LARGEST_KEEPER_SHARE_FIRST = [
  [3 / 4, 'platinum'],
  [1 / 2, 'gold'],
  [1 / 3, 'silver'],
  [1 / 6, 'copper'],
] as const;

export type DeckMetal = (typeof LARGEST_KEEPER_SHARE_FIRST)[number][1] | 'iron' | 'black-steel';

export function deckMetal({ keepers, aces, cards }: DeckAces): DeckMetal {
  if (aces === cards) return 'black-steel';
  return LARGEST_KEEPER_SHARE_FIRST.find(([smallest]) => keepers / cards >= smallest)?.[1] ?? 'iron';
}

const LARGEST_ACE_SHARE_FIRST = [
  [1, 'diamond'],
  [2 / 3, 'thick'],
  [1 / 3, 'medium'],
] as const;

/** Names the badge's rim, or the badge that is all diamond. */
export type AceBadge = (typeof LARGEST_ACE_SHARE_FIRST)[number][1] | 'thin';

export function aceBadge({ aces, cards }: DeckAces): AceBadge {
  return LARGEST_ACE_SHARE_FIRST.find(([smallest]) => aces / cards >= smallest)?.[1] ?? 'thin';
}

export function strongestFirst<Deck extends DeckAces>(decks: readonly Deck[]) {
  return decks.toSorted(
    (one, other) =>
      other.keepers / other.cards - one.keepers / one.cards ||
      other.aces / other.cards - one.aces / one.cards ||
      other.keepers - one.keepers,
  );
}
