/**
 * The cards a learner picked on the deck page, handed to the practice page. It lives only in this page's memory, so a
 * reload, sign-out or account switch ends the practice; history state would survive a reload.
 */
export type PracticePlan = Readonly<{
  username: string;
  session: string;
  deckId: string;
  deckTitle: string;
  cardIds: readonly string[];
  returnTo: string;
}>;

let planned: PracticePlan | null = null;

export function planPractice(plan: PracticePlan) {
  planned = plan;
}

export function plannedPractice(username: string, session: string, deckId: string): PracticePlan | null {
  if (planned?.username !== username || planned.session !== session || planned.deckId !== deckId) return null;
  return planned;
}

export function endPractice(plan: PracticePlan) {
  if (planned === plan) planned = null;
}

/** The deck's card list runs in ID order, so practice follows the same order whatever order the picks came in. */
export function inDeckOrder(cardIds: Iterable<string>): string[] {
  return [...cardIds].sort((left, right) => {
    const difference = BigInt(left) - BigInt(right);
    if (difference === 0n) return 0;
    return difference < 0n ? -1 : 1;
  });
}
