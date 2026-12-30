import { afterEach, expect, it } from 'vitest';
import type { DeckMetal } from '../application/examAces';
import type { Milestone } from '../application/reachedToday';
import { notShownYet, rememberShownMilestones } from './shownMilestones';

const TODAY = '2026-12-30';

function turned(metal: DeckMetal): Milestone[] {
  return [{ kind: 'deck', metal, before: null, share: { cards: 25, keepers: 5, aces: 0 } }];
}

afterEach(() => localStorage.clear());

it('shows only a better metal for the same deck that day', () => {
  rememberShownMilestones('learner', TODAY, 'deck-1', turned('gold'));

  expect(notShownYet('learner', TODAY, 'deck-1', turned('copper'))).toEqual([]);
  expect(notShownYet('learner', TODAY, 'deck-1', turned('platinum'))).toHaveLength(1);
  expect(notShownYet('learner', TODAY, 'deck-2', turned('copper'))).toHaveLength(1);
  expect(notShownYet('learner', '2026-12-31', 'deck-1', turned('copper'))).toHaveLength(1);
});
