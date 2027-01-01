import type { Climb, ClimbBar } from '../application/climb';
import { shortCountText } from './climbPresentation';

const WIDE_FROM_REM = 40;
/** The words of a wide card stand in a column of this width, as in climb.css. */
const WORDS_REM = 17.5;
const LARGE_ROW_FROM_REM = 35;
const SMALLEST_PHONE_BELOW_PX = 330;

const phoneRow = {
  padding: 14,
  gap: 6,
  above: 28,
  reach: 140,
  slots: 7,
  fewestSlotsAhead: 2,
  mostBars: 11,
  mostFirstBars: 5,
  widestBar: 46,
  countSize: 11,
  todayCountSize: 17,
};
const smallRow = { ...phoneRow, mostBars: 9 };
const rowBesideWords = {
  ...phoneRow,
  padding: 20,
  gap: 4,
  /** The dates are larger, so Today and First Ace need more room between them. */
  fewestSlotsAhead: 3,
  above: 36,
  reach: 276,
  mostBars: 22,
  mostFirstBars: 9,
  widestBar: 54,
  countSize: 14,
  todayCountSize: 20,
};
const largeRowBesideWords = {
  ...rowBesideWords,
  padding: 28,
  gap: 10,
  slots: 12,
  fewestSlotsAhead: 2,
  widestBar: 68,
  todayCountSize: 24,
};

const BELOW_PX = 52;
const HIGHER_IN_TALL_WINDOW_PX = 72;
const WIDEST_BAR_OF_FEW_PX = 54;
const LARGEST_CORNER_PX = 8;
const CORNER_SHARE_OF_BAR = 0.2;
const CORNER_SHARE_OF_NARROW_BAR = 0.33;
const NARROW_BAR_BELOW_PX = 18;
const SHORTEST_BAR_PX = 3;
const SHORTEST_FADING_PX = 4;
const SHORTEST_FADING_TODAY_PX = 9;

/** Measured on Inter, as shares of the text size. */
const DIGIT_WIDTH = 0.6;
const POINT_WIDTH = 0.3;
const DIGIT_HEIGHT = 0.76;
const ROOM_BESIDE_COUNT_PX = 7;
const SMALLEST_COUNT_PX = 8.5;
/** A row beside the words takes fewer, wider bars before its numbers get smaller than this. */
const EASY_TO_READ_COUNT_PX = 12;
const COUNT_DOWN_PX = 7;
const COUNT_UP_PX = 7;
const COUNT_UP_OVER_FLECKS_PX = 13;
const LONE_TODAY_COUNT_IS_LARGER = 1.15;
const EDGE_PX = 8;
const RING_OVER_FLOOR_PX = 9;

const ROOM_UNDER_COUNT_PX = { plain: 11, aceMark: 18, examMark: 36 };
const EXAM_MARK_RADIUS_PX = 10;
const EXAM_MARK_UP_PX = 15;
const COUNT_OVER_EXAM_MARK_PX = 5;
const EXAM_MARK_GAP_PX = 1;
const MARK_EDGE_PX = 4;
const FIRST_ACE_FROM_EDGE_PX = 14;

/** `rem` is the text size, so the numbers grow with it and fewer bars fit. */
export type RowSpace = Readonly<{ width: number; rem: number; isBesideWords: boolean; isInTallWindow: boolean }>;

/** The row fills a phone's card. On a wide card it stands beside the words. */
export function rowSpace(card: Readonly<{ width: number; rem: number }>, isInTallWindow: boolean): RowSpace {
  const isBesideWords = card.width >= WIDE_FROM_REM * card.rem;
  const width = isBesideWords ? card.width - WORDS_REM * card.rem : card.width;
  return { width, rem: card.rem, isBesideWords, isInTallWindow };
}

function rowFor(space: RowSpace) {
  if (space.isBesideWords) return space.width < LARGE_ROW_FROM_REM * space.rem ? rowBesideWords : largeRowBesideWords;
  return space.width < SMALLEST_PHONE_BELOW_PX ? smallRow : phoneRow;
}

export function textScale({ rem }: Pick<RowSpace, 'rem'>) {
  return rem / 16;
}

function textWidth(text: string, size: number) {
  const points = text.includes('.') ? 1 : 0;
  return ((text.length - points) * DIGIT_WIDTH + points * POINT_WIDTH) * size;
}

/** An earlier bar can have a longer number than today's: 977 before 1k, and 2.9k before 3k. */
function widestCountText(started: number) {
  const digits = String(started).length;
  return digits < 4 ? '9'.repeat(digits) : `${'9'.repeat(digits - 3)}.9k`;
}

export function mostBars(space: RowSpace, { isStarting, started }: Readonly<{ isStarting: boolean; started: number }>) {
  const row = rowFor(space);
  if (isStarting) return row.mostFirstBars;
  const scale = textScale(space);
  if (!space.isBesideWords) return Math.floor(row.mostBars / Math.max(1, scale));
  const narrowestBar = textWidth(widestCountText(started), EASY_TO_READ_COUNT_PX * scale) + ROOM_BESIDE_COUNT_PX;
  return Math.min(row.mostBars, Math.floor((space.width - 2 * row.padding + row.gap) / (narrowestBar + row.gap)));
}

type RowBar = Readonly<{
  left: number;
  center: number;
  /** Where the safe part ends and the fading part begins. */
  safeTop: number;
  safeHeight: number;
  fadingTop: number;
  fadingHeight: number;
}>;

/** Where every bar stands. A bar is as tall as its started cards, and its top is the share that was fading. */
export function climbRowLayout(climb: Climb, chosen: number | null, space: RowSpace) {
  const { bars, isStarting, hasAce } = climb;
  const row = rowFor(space);
  const scale = textScale(space);
  const latest = bars.length - 1;
  const slots = isStarting ? Math.max(row.slots, bars.length + row.fewestSlotsAhead) : bars.length;
  const room = space.width - 2 * row.padding;
  const widestBar = slots < 6 && !space.isBesideWords ? WIDEST_BAR_OF_FEW_PX : row.widestBar;
  const barWidth = Math.min(widestBar, (room - row.gap * (slots - 1)) / slots);
  const leftOf = (slot: number) => row.padding + (slots > 1 ? (slot * (room - barWidth)) / (slots - 1) : 0);

  const reach = row.reach + (space.isBesideWords && space.isInTallWindow ? HIGHER_IN_TALL_WINDOW_PX : 0);
  const floor = row.above * scale + reach;
  const mostCards = Math.max(...bars.map(({ started }) => started));

  const places = bars.map(({ started, safe, fading }, index): RowBar => {
    const left = leftOf(index);
    const height = started > 0 ? Math.max(SHORTEST_BAR_PX, (reach * started) / mostCards) : 0;
    const shortestFading = index === latest ? SHORTEST_FADING_TODAY_PX : SHORTEST_FADING_PX;
    const fadingHeight = fading > 0 ? Math.max(shortestFading, (height * fading) / started) : 0;
    const safeHeight = safe > 0 ? Math.max(SHORTEST_BAR_PX, height - fadingHeight) : 0;
    const safeTop = floor - safeHeight;
    return {
      left,
      center: left + barWidth / 2,
      safeTop,
      safeHeight,
      fadingTop: safeTop - fadingHeight,
      fadingHeight,
    };
  });
  const examMarkRadius = EXAM_MARK_RADIUS_PX * scale;
  const cornerShare = barWidth < NARROW_BAR_BELOW_PX ? CORNER_SHARE_OF_NARROW_BAR : CORNER_SHARE_OF_BAR;
  return {
    width: space.width,
    height: floor + BELOW_PX * scale,
    floor,
    reach,
    barWidth,
    corner: Math.min(LARGEST_CORNER_PX, barWidth * cornerShare),
    bars: places,
    counts: placeCounts(climb, chosen, places, { floor, barWidth, space }),
    examMarkRadius,
    examMarks: placeExamMarks(bars, chosen, places, { floor, radius: examMarkRadius, space }),
    firstAceAhead: hasAce ? null : space.width - row.padding - FIRST_ACE_FROM_EDGE_PX * scale,
  };
}

type PlacedText = Readonly<{ text: string; x: number; y: number; size: number }>;
type BarTexts = Readonly<{ inside: PlacedText | null; above: PlacedText | null }>;

/**
 * Safe cards stand inside each bar that has room, all in one size, so a short number never looks more important than a
 * long one. Fading cards stand above today's bar, above every bar of a week, and above an open one.
 */
function placeCounts(
  { bars, range, ready }: Climb,
  chosen: number | null,
  places: readonly RowBar[],
  { floor, barWidth, space }: Readonly<{ floor: number; barWidth: number; space: RowSpace }>,
) {
  const scale = textScale(space);
  const row = rowFor(space);
  const latest = bars.length - 1;
  const sizeIn = (text: string, largest: number) =>
    Math.min(largest, (barWidth - ROOM_BESIDE_COUNT_PX) / textWidth(text, 1));
  const plainSize = Math.min(...bars.map(({ safe }) => sizeIn(shortCountText(safe), row.countSize * scale)));
  const todaySize = row.todayCountSize * scale;
  const smallestSize = SMALLEST_COUNT_PX * Math.min(1, scale);
  const isReadable = plainSize >= smallestSize;

  const inside = (bar: ClimbBar, index: number): PlacedText | null => {
    const { center, safeTop, safeHeight } = places[index];
    const isToday = index === latest;
    if (bar.safe === 0 || (isToday ? bar.fading === 0 : !isReadable)) return null;
    const text = shortCountText(bar.safe);
    const size = isToday ? sizeIn(text, todaySize) : plainSize;
    const ring = index === chosen ? RING_OVER_FLOOR_PX * scale : 0;
    const hasRoom = size >= smallestSize && safeHeight > size + roomUnderCount(bar, scale) + ring;
    return hasRoom ? { text, x: center, y: safeTop + size * DIGIT_HEIGHT + COUNT_DOWN_PX * scale, size } : null;
  };

  const above = (bar: ClimbBar, index: number): PlacedText | null => {
    const { center, fadingTop, safeHeight, fadingHeight } = places[index];
    const isToday = index === latest;
    const isOpen = index === chosen;
    if (chosen !== null && !isOpen) return null;
    const showsFading = bar.fading > 0 && (isToday || (isReadable && (range === 'week' || isOpen)));
    if (!showsFading && !isToday) return null;
    const text = shortCountText(bar.fading || bar.safe);
    const loneSize = todaySize * (bar.fading > 0 ? 1 : LONE_TODAY_COUNT_IS_LARGER);
    const size = isToday ? loneSize : plainSize;
    const up = (isToday && ready > 0 ? COUNT_UP_OVER_FLECKS_PX : COUNT_UP_PX) * scale;
    const markRadius = EXAM_MARK_RADIUS_PX * scale;
    const isUnderMark = bar.exams.length > 0 && safeHeight + fadingHeight < 2 * markRadius + 2 * EXAM_MARK_UP_PX;
    const overMark = floor - 2 * markRadius - EXAM_MARK_UP_PX - COUNT_OVER_EXAM_MARK_PX;
    return {
      text,
      x: insideRow(center, textWidth(text, size), space),
      y: Math.min(fadingTop - up, isUnderMark ? overMark : Infinity),
      size,
    };
  };
  return bars.map((bar, index): BarTexts => ({ inside: inside(bar, index), above: above(bar, index) }));
}

function roomUnderCount({ exams, milestone }: ClimbBar, scale: number) {
  if (exams.length > 0) return ROOM_UNDER_COUNT_PX.examMark * scale;
  return milestone ? ROOM_UNDER_COUNT_PX.aceMark : ROOM_UNDER_COUNT_PX.plain;
}

/** A mark can be wider than its bar. One that would touch another is left out: the open bar's stays, then the later. */
function placeExamMarks(
  bars: readonly ClimbBar[],
  chosen: number | null,
  places: readonly RowBar[],
  { floor, radius, space }: Readonly<{ floor: number; radius: number; space: RowSpace }>,
) {
  const latestFirst = [...bars.keys()].toReversed().filter((index) => index !== chosen);
  const placed: { index: number; x: number; y: number }[] = [];
  for (const index of chosen === null ? latestFirst : [chosen, ...latestFirst]) {
    const edge = MARK_EDGE_PX + radius;
    const x = Math.min(space.width - edge, Math.max(edge, places[index].center));
    const isFree = placed.every((other) => Math.abs(other.x - x) >= 2 * radius + EXAM_MARK_GAP_PX);
    if (bars[index].exams.length > 0 && isFree) placed.push({ index, x, y: floor - radius - EXAM_MARK_UP_PX });
  }
  return placed;
}

export function insideRow(center: number, textWidth: number, space: Pick<RowSpace, 'width'>) {
  const half = textWidth / 2;
  return Math.min(space.width - EDGE_PX - half, Math.max(EDGE_PX + half, center));
}

export function nearestBar(centers: readonly number[], x: number) {
  return centers.reduce(
    (nearest, center, index) => (Math.abs(center - x) < Math.abs(centers[nearest] - x) ? index : nearest),
    0,
  );
}
