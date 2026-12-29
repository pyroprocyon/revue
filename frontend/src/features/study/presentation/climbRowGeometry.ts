import { nextMilestone } from '../application/aces';
import { countText } from '../../../shared/ui/cardCount';
import type { Climb } from '../application/climb';
import { rowNames, shortCountText } from './climbPresentation';

const WIDE_FROM_REM = 40;
const SMALLEST_PHONE_BELOW_PX = 330;

const phoneRow = { padding: 14, gap: 6, reach: 140, extraReach: 78, slots: 7, mostSteps: 11, mostFirstSteps: 5 };
const smallRow = { ...phoneRow, padding: 10, gap: 5, mostSteps: 9 };
const wideRow = { padding: 28, gap: 10, reach: 206, extraReach: 70, slots: 12, mostSteps: 22, mostFirstSteps: 9 };

const ABOVE_PX = 26;
const BELOW_PX = 30;
const NAME_BELOW_FLOOR_PX = 21;
const WIDEST_CARD_PX = 40;
const WIDEST_CARD_OF_FEW_PX = 54;
const WIDEST_CARD_ON_WIDE_PX = 58;
const LARGEST_CORNER_PX = 8;
const SHORTEST_CARD_PX = 8;
const FEWEST_OUTLINES_AHEAD = 3;
const LOWEST_SHARE_OF_GOAL = 0.24;
/** Leaves room for the name of the row. */
const HIGHEST_SHARE_OF_GOAL = 0.55;

const DIGIT_PX = 6.8;
const LARGE_DIGIT_PX = 8;
const LETTER_PX = 6.6;
const COUNT_LINE_PX = 13;
const COUNT_GAP_PX = 3;
const NAME_GAP_PX = 9;
const EDGE_PX = 8;

/** `rem` is the text size, so the numbers grow with it and fewer cards fit. */
export type RowSpace = Readonly<{ width: number; rem: number }>;

export function isWideRow({ width, rem }: RowSpace) {
  return width >= WIDE_FROM_REM * rem;
}

function rowFor(space: RowSpace) {
  if (isWideRow(space)) return wideRow;
  return space.width < SMALLEST_PHONE_BELOW_PX ? smallRow : phoneRow;
}

function textScale({ rem }: RowSpace) {
  return rem / 16;
}

export function mostSteps(space: RowSpace, isFresh: boolean) {
  const row = rowFor(space);
  return isFresh ? row.mostFirstSteps : Math.floor(row.mostSteps / Math.max(1, textScale(space)));
}

function widestCard(slots: number, isWide: boolean) {
  if (isWide) return WIDEST_CARD_ON_WIDE_PX;
  return slots < 6 ? WIDEST_CARD_OF_FEW_PX : WIDEST_CARD_PX;
}

/** How high a new learner's latest card stands on the way to the goal. Cards started have no goal in cards. */
function shareOfGoal({ counts, total }: Climb) {
  if (counts === 'cards') return LOWEST_SHARE_OF_GOAL;
  return Math.min(HIGHEST_SHARE_OF_GOAL, Math.max(LOWEST_SHARE_OF_GOAL, total / nextMilestone(total)));
}

/**
 * Where every card stands. A new learner's row leaves room for outlines that climb to the next Ace card, and reaches
 * above the row itself, beside the short words over it.
 */
export function climbRowLayout(climb: Climb, chosen: number | null, space: RowSpace) {
  const { steps, total, isFresh } = climb;
  const row = rowFor(space);
  const scale = textScale(space);
  const slots = isFresh ? Math.max(row.slots, steps.length + FEWEST_OUTLINES_AHEAD) : steps.length;
  const room = space.width - 2 * row.padding;
  const cardWidth = Math.min(widestCard(slots, isWideRow(space)), (room - row.gap * (slots - 1)) / slots);
  const leftOf = (slot: number) => row.padding + (slots > 1 ? (slot * (room - cardWidth)) / (slots - 1) : 0);
  const floor = ABOVE_PX * scale + row.reach;
  const reach = row.reach + (isFresh ? row.extraReach : 0);
  const latestShare = isFresh ? shareOfGoal(climb) : 1;
  const tallest = latestShare * reach;
  const ahead = slots - steps.length;
  // Slowly at first, then faster, up to the goal at the end.
  const outlineHeight = (index: number) => (latestShare + (1 - latestShare) * ((index + 1) / ahead) ** 1.6) * reach;

  const cardAt = (slot: number, height: number) => {
    const left = leftOf(slot);
    return { left, center: left + cardWidth / 2, top: floor - height, height };
  };
  const cards = steps.map((step, index) =>
    cardAt(index, step.total > 0 ? SHORTEST_CARD_PX + ((tallest - SHORTEST_CARD_PX) * step.total) / total : 0),
  );
  const shown = chosen ?? steps.length - 1;
  // Only the shown card has room for a full number, and only in a wide row.
  const counts = steps.map(({ total: count }, index) =>
    index === shown && isWideRow(space) ? countText(count) : shortCountText(count),
  );
  const readable = readableCounts(steps, cards, counts, shown, scale);
  return {
    width: space.width,
    height: floor + BELOW_PX * scale,
    floor,
    cardWidth,
    corner: Math.min(LARGEST_CORNER_PX, cardWidth / 5),
    nameLine: floor + NAME_BELOW_FLOOR_PX * scale,
    cards: cards.map((card, index) => ({ ...card, count: readable.has(index) ? counts[index] : null })),
    outlines: Array.from({ length: ahead }, (_, index) => cardAt(steps.length + index, outlineHeight(index))),
  };
}

type Card = Readonly<{ center: number; height: number }>;

/** A number steps aside when it would touch one that matters more: the shown card's, today's, then the later one. */
function readableCounts(
  steps: Climb['steps'],
  cards: readonly Card[],
  counts: readonly string[],
  shown: number,
  scale: number,
) {
  const latest = steps.length - 1;
  const isMain = (index: number) => index === shown || index === latest;
  const widthOf = (index: number) => counts[index].length * (isMain(index) ? LARGE_DIGIT_PX : DIGIT_PX) * scale;
  const touches = (index: number, other: number) =>
    Math.abs(cards[index].center - cards[other].center) < (widthOf(index) + widthOf(other)) / 2 + COUNT_GAP_PX &&
    Math.abs(cards[index].height - cards[other].height) < COUNT_LINE_PX * scale;
  const byImportance = [shown, ...steps.map((_, index) => latest - index)];
  const kept = new Set<number>();
  for (const index of byImportance) {
    const { total, gain } = steps[index];
    const repeats = index > 0 && gain === 0;
    const hasCount = total > 0 && (isMain(index) || !repeats);
    if (hasCount && ![...kept].some((other) => other !== index && touches(index, other))) kept.add(index);
  }
  return kept;
}

/** Keeps words of this many letters inside the card. */
export function insideRow(center: number, letters: number, space: RowSpace) {
  const half = (letters * LETTER_PX * textScale(space)) / 2;
  return Math.min(space.width - EDGE_PX - half, Math.max(EDGE_PX + half, center));
}

/** Places the names under the cards. "Today" matters most, then the later dates, or the first card of a month or year. */
export function placeRowNames(climb: Climb, today: string, centers: readonly number[], space: RowSpace) {
  const names = rowNames(climb, today);
  const placed: { name: string; center: number; width: number }[] = [];
  const latest = names.length - 1;
  for (const index of [latest, ...names.keys()]) {
    const name = names[index];
    const width = name.length * LETTER_PX * textScale(space);
    const center = insideRow(centers[index], name.length, space);
    const isTaken = placed.some(
      (other) => other.name === name || Math.abs(other.center - center) < (other.width + width) / 2 + NAME_GAP_PX,
    );
    if (!isTaken) placed.push({ name, center, width });
  }
  return placed;
}

export function nearestCard(centers: readonly number[], x: number) {
  return centers.reduce(
    (nearest, center, index) => (Math.abs(center - x) < Math.abs(centers[nearest] - x) ? index : nearest),
    0,
  );
}
