import { nextMilestone } from '../application/aces';
import { countText } from '../../../shared/ui/cardCount';
import type { Climb } from '../application/climb';
import { shortCountText } from './climbPresentation';

const WIDE_FROM_REM = 40;
const LARGE_WORDS_FROM_REM = 60;
const SMALLEST_PHONE_BELOW_PX = 330;

/** `extraReach` is the room beside the words above the row, where only the later cards may stand. */
const phoneRow = {
  padding: 14,
  gap: 6,
  dayGap: 3,
  above: 26,
  reach: 140,
  extraReach: 78,
  slots: 7,
  mostSteps: 11,
  mostFirstSteps: 5,
  widestCard: 40,
  largestHeart: 20,
  countSizes: { other: 12, latest: 13, shown: 20 },
};
const smallRow = { ...phoneRow, padding: 10, gap: 5, mostSteps: 9 };
const wideRow = {
  padding: 28,
  gap: 10,
  dayGap: 6,
  above: 36,
  reach: 174,
  extraReach: 150,
  slots: 12,
  mostSteps: 22,
  mostFirstSteps: 9,
  widestCard: 68,
  largestHeart: 26,
  countSizes: { other: 13, latest: 15, shown: 28 },
};

const BELOW_PX = 52;
const HIGHER_IN_TALL_WINDOW_PX = 76;
const WORDS_RIGHT_PX = 440;
const LARGE_WORDS_RIGHT_PX = 500;
const WIDEST_CARD_OF_FEW_PX = 54;
const LARGEST_CORNER_PX = 8;
const CORNER_SHARE_OF_CARD = 1 / 5;
const CORNER_SHARE_OF_NARROW_CARD = 1 / 3;
const NARROW_CARD_BELOW_PX = 18;
const SHORTEST_CARD_PX = 8;
const SHORTEST_FIRST_CARD_PX = 46;
const HEART_SHARE_OF_CARD = 0.6;
const ROOM_AROUND_HEART_PX = 24;
const NARROWEST_CARD_WITH_HEART_PX = 19;
const FEWEST_OUTLINES_AHEAD = 3;
const LOWEST_SHARE_OF_GOAL = 0.34;
/** Leaves room for the name of the row. */
const HIGHEST_SHARE_OF_GOAL = 0.55;

/** Measured on Inter, as shares of the text size. */
const DIGIT_WIDTH = 0.6;
const ASCENT = 0.97;
const DESCENT = 0.24;
const COUNT_GAP_PX = 3;
export const COUNT_UP_PX = 8;
const EDGE_PX = 8;

const ROW_NAME_RIGHT_PX = 124;
const OUTLINE_MAY_PASS_ROW_NAME_PX = 14;

/** `rem` is the text size, so the numbers grow with it and fewer cards fit. */
export type RowSpace = Readonly<{ width: number; rem: number; isInTallWindow: boolean }>;

export function isWideRow({ width, rem }: Pick<RowSpace, 'width' | 'rem'>) {
  return width >= WIDE_FROM_REM * rem;
}

function rowFor(space: RowSpace) {
  if (isWideRow(space)) return wideRow;
  return space.width < SMALLEST_PHONE_BELOW_PX ? smallRow : phoneRow;
}

export function textScale({ rem }: Pick<RowSpace, 'rem'>) {
  return rem / 16;
}

export function mostSteps(space: RowSpace, isFresh: boolean) {
  const row = rowFor(space);
  return isFresh ? row.mostFirstSteps : Math.floor(row.mostSteps / Math.max(1, textScale(space)));
}

/** How high a new learner's latest card stands on the way to the goal. Cards started have no goal in cards. */
function shareOfGoal({ counts, total }: Climb) {
  if (counts === 'cards') return LOWEST_SHARE_OF_GOAL;
  return Math.min(HIGHEST_SHARE_OF_GOAL, Math.max(LOWEST_SHARE_OF_GOAL, total / nextMilestone(total)));
}

/** Where every card stands. A new learner's row leaves room for outlines that climb to the next Ace card. */
export function climbRowLayout(climb: Climb, chosen: number | null, space: RowSpace) {
  const { steps, isFresh, cardsShow, range } = climb;
  const highest = Math.max(...steps.map((step) => step[cardsShow]));
  const isWide = isWideRow(space);
  const row = rowFor(space);
  const scale = textScale(space);
  const slots = isFresh ? Math.max(row.slots, steps.length + FEWEST_OUTLINES_AHEAD) : steps.length;
  const room = space.width - 2 * row.padding;
  const widestCard = slots < 6 && !isWide ? WIDEST_CARD_OF_FEW_PX : row.widestCard;
  const gap = range === 'month' ? row.dayGap : row.gap;
  const cardWidth = Math.min(widestCard, (room - gap * (slots - 1)) / slots);
  const leftOf = (slot: number) => row.padding + (slots > 1 ? (slot * (room - cardWidth)) / (slots - 1) : 0);

  const underWords = row.reach + (isWide && space.isInTallWindow ? HIGHER_IN_TALL_WINDOW_PX : 0);
  const besideWords = underWords + (isWide || isFresh ? row.extraReach : 0);
  const floor = row.above * scale + underWords;
  const latestShare = isFresh ? shareOfGoal(climb) : 1;
  const shortest = isFresh ? SHORTEST_FIRST_CARD_PX : SHORTEST_CARD_PX;
  const wordsRight = (space.width >= LARGE_WORDS_FROM_REM * space.rem ? LARGE_WORDS_RIGHT_PX : WORDS_RIGHT_PX) * scale;
  /** How tall the highest card may be, so that this one stays clear of the words over it. */
  const tallestFor = (count: number, slot: number) => {
    const reach = leftOf(slot) < wordsRight ? underWords : besideWords;
    return count > 0 ? shortest + ((reach - shortest) * highest) / count : Infinity;
  };
  const tallest = isFresh
    ? latestShare * besideWords
    : Math.min(...steps.map((step, slot) => tallestFor(step[cardsShow], slot)));

  const ahead = slots - steps.length;
  // Slowly at first, then faster, up to the goal at the end.
  const outlineHeight = (index: number) =>
    (latestShare + (1 - latestShare) * ((index + 1) / ahead) ** 1.6) * besideWords;
  const cardAt = (slot: number, height: number) => {
    const left = leftOf(slot);
    return { left, center: left + cardWidth / 2, top: floor - height, height };
  };
  const cards = steps.map((step, index) => {
    const count = step[cardsShow];
    return cardAt(index, count > 0 ? shortest + ((tallest - shortest) * count) / highest : 0);
  });
  const outlines = Array.from({ length: ahead }, (_, index) => cardAt(steps.length + index, outlineHeight(index)));
  const cornerShare = cardWidth < NARROW_CARD_BELOW_PX ? CORNER_SHARE_OF_NARROW_CARD : CORNER_SHARE_OF_CARD;
  const heartSize = Math.min(row.largestHeart, cardWidth * HEART_SHARE_OF_CARD);
  return {
    width: space.width,
    height: floor + BELOW_PX * scale,
    floor,
    cardWidth,
    corner: Math.min(LARGEST_CORNER_PX, cardWidth * cornerShare),
    heartSize,
    shortestWithHeart: cardWidth > NARROWEST_CARD_WITH_HEART_PX ? heartSize + ROOM_AROUND_HEART_PX : Infinity,
    cards,
    outlines,
    counts: placeCounts(climb, chosen, cards, space),
    rowNameDown: isFresh ? roomOverShortCards(cards.at(-1)!, outlines, space) : 0,
  };
}

type Card = Readonly<{ left: number; center: number; top: number; height: number }>;

/** How far the name of the row can move down, to stand just over a new learner's short cards. */
function roomOverShortCards(latest: Card, outlines: readonly Card[], space: RowSpace) {
  const scale = textScale(space);
  const countRoom = COUNT_UP_PX + rowFor(space).countSizes.shown;
  const underTheName = outlines
    .filter(({ left }) => left < ROW_NAME_RIGHT_PX * scale)
    .map(({ top }) => top + OUTLINE_MAY_PASS_ROW_NAME_PX * scale);
  return Math.max(0, Math.round(Math.min(latest.top, ...underTheName) - countRoom * scale));
}

/**
 * A number steps aside when it would touch one that matters more: the shown card's, today's, then the later one. The
 * narrow cards of a month only have room for the best day.
 */
function placeCounts(climb: Climb, chosen: number | null, cards: readonly Card[], space: RowSpace) {
  const { steps, cardsShow, range } = climb;
  const { countSizes } = rowFor(space);
  const latest = steps.length - 1;
  const shown = chosen ?? latest;
  const roleOf = (index: number) => {
    if (index === shown) return 'shown';
    return index === latest ? 'latest' : 'other';
  };
  const counts = steps.map((step, index) => {
    const count = step[cardsShow];
    const role = roleOf(index);
    // Only the shown card has room for a full number, and only in a wide row.
    const text = role === 'shown' && isWideRow(space) ? countText(count) : shortCountText(count);
    const size = countSizes[role] * textScale(space);
    const width = text.length * size * DIGIT_WIDTH;
    const { center, top } = cards[index];
    return { index, count, role, text, size, width, top, x: insideRow(center, width, space) };
  });
  type Count = (typeof counts)[number];
  const touches = (one: Count, other: Count) => {
    const [upper, lower] = one.top < other.top ? [one, other] : [other, one];
    return (
      Math.abs(one.x - other.x) < (one.width + other.width) / 2 + COUNT_GAP_PX &&
      lower.top - upper.top < lower.size * ASCENT + upper.size * DESCENT
    );
  };
  const highest = Math.max(...counts.map(({ count }) => count));
  const best = counts.findLast(({ count }) => count === highest);
  const isLeftOut = (each: Count) => {
    if (each.count === 0) return true;
    if (each.role !== 'other') return false;
    if (range === 'month') return each !== best;
    return each.index > 0 && steps[each.index].gain === 0;
  };
  const placed: Count[] = [];
  for (const each of [counts[shown], ...counts.toReversed()]) {
    if (!isLeftOut(each) && !placed.includes(each) && !placed.some((other) => touches(each, other))) placed.push(each);
  }
  return placed;
}

export function insideRow(center: number, textWidth: number, space: Pick<RowSpace, 'width'>) {
  const half = textWidth / 2;
  return Math.min(space.width - EDGE_PX - half, Math.max(EDGE_PX + half, center));
}

export function nearestCard(centers: readonly number[], x: number) {
  return centers.reduce(
    (nearest, center, index) => (Math.abs(center - x) < Math.abs(centers[nearest] - x) ? index : nearest),
    0,
  );
}
