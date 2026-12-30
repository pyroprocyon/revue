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

/** How much of a deck, or of a whole exam, became Keepers and Aces. */
export type AceShare = Pick<DeckAces, 'cards' | 'keepers' | 'aces'>;

export function examTotals(decks: readonly AceShare[]): AceShare {
  const total = (count: keyof AceShare) => decks.reduce((sum, deck) => sum + deck[count], 0);
  return { cards: total('cards'), keepers: total('keepers'), aces: total('aces') };
}

export type DeckMetal = (typeof LARGEST_KEEPER_SHARE_FIRST)[number][1] | 'iron' | 'black-steel';

const WEAKEST_METAL_FIRST: readonly DeckMetal[] = ['iron', 'copper', 'silver', 'gold', 'platinum', 'black-steel'];

export function metalsFrom(metal: DeckMetal) {
  return WEAKEST_METAL_FIRST.slice(WEAKEST_METAL_FIRST.indexOf(metal));
}

export function deckMetal({ keepers, aces, cards }: AceShare): DeckMetal {
  if (aces === cards) return 'black-steel';
  return LARGEST_KEEPER_SHARE_FIRST.find(([smallest]) => keepers / cards >= smallest)?.[1] ?? 'iron';
}

const LARGEST_ACE_SHARE_FIRST = [
  [1, 'diamond'],
  [2 / 3, 'thick'],
  [1 / 3, 'medium'],
] as const;

export type AceBadge = (typeof LARGEST_ACE_SHARE_FIRST)[number][1] | 'thin';

export function aceBadge({ aces, cards }: AceShare): AceBadge {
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
