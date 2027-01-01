import type { AceMilestone } from './aces';

/**
 * `started` and `fading` are counted at the end of the bar. `faded` are the cards that were fading on any of its days,
 * each counted once. A card fades from its review day, or from a miss, until the next right answer.
 */
export type BarCounts = Readonly<{ start: string; end: string; started: number; fading: number; faded: number }>;

export type BarLength = Readonly<{ count: number; unit: 'DAYS' | 'MONTHS' }>;

type BarsOfOneLength = Readonly<{ length: BarLength; bars: readonly BarCounts[] }>;

/** `total` covers all the bars at once. `safeBefore` is null while there is no fair day to compare with. */
type ShorterTime = Readonly<{ total: BarCounts; safeBefore: number | null; row: BarsOfOneLength }>;

/**
 * The cards the learner studies now, as the server counts them. `waiting` are the cards fading today that come back
 * only on a later day. A time is null until the learner has studied longer than it covers.
 */
export type ClimbMemory = Readonly<{
  firstDay: string;
  today: BarCounts;
  waiting: number;
  nextFading: string | null;
  week: ShorterTime | null;
  month: ShorterTime | null;
  year: ShorterTime | null;
  /** The whole history once for every length that fits a row, from the shortest. */
  all: readonly BarsOfOneLength[];
}>;

export type PastExam = Readonly<{ name: string; date: string }>;

export type ClimbHistory = Readonly<{
  memory: ClimbMemory;
  milestones: readonly AceMilestone[];
  exams: readonly PastExam[];
}>;

/** `month` is the last 30 days, and `year` the last 12 calendar months with this one. */
export type ClimbRange = 'week' | 'month' | 'year' | 'all';

/** `safe` and `fading` at the end of a time, and how many of the cards that faded in it are safe again. */
export type CardCounts = Readonly<{ started: number; safe: number; fading: number; faded: number; rescued: number }>;

export type ClimbBar = CardCounts &
  Readonly<{
    start: string;
    end: string;
    exams: readonly PastExam[];
    /** The largest one reached in this bar. */
    milestone: AceMilestone | null;
  }>;

export type ClimbChange = Readonly<{ way: 'up' | 'down' | 'same'; by: number; sinceDays: 7 | 30 | 365 }>;

export type Climb = Readonly<{
  range: ClimbRange;
  barLength: BarLength;
  bars: readonly ClimbBar[];
  today: CardCounts;
  /** Fading cards that Today can ask now. The other ones wait for a later day. */
  ready: number;
  waiting: number;
  nextFading: string | null;
  /** What the rescue bar covers: today in the whole climb, and otherwise the whole range. */
  rescueTime: CardCounts;
  /** Safe cards now, beside an earlier day. */
  change: ClimbChange | null;
  isFirstDay: boolean;
  hasAce: boolean;
  /** The row keeps empty room ahead, because there are few bars or the first Ace is still to come. */
  isStarting: boolean;
}>;

const DAY_MS = 86_400_000;
const STARTING_DAYS = 21;
const LONG_COMPARISON_FROM_DAYS = 60;
const COMPARED_DAYS = { week: 7, month: 30, year: 365 } as const;

function addDays(date: string, days: number) {
  return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The first day is day 1. */
function dayNumber({ firstDay, today }: ClimbMemory) {
  return (Date.parse(today.end) - Date.parse(firstDay)) / DAY_MS + 1;
}

function cardCounts({ started, fading, faded }: BarCounts): CardCounts {
  return { started, safe: started - fading, fading, faded, rescued: faded - fading };
}

export function isStartingClimb({ memory, milestones }: ClimbHistory) {
  return milestones.length === 0 || dayNumber(memory) <= STARTING_DAYS;
}

/** None until there is a choice. */
export function climbRanges(memory: ClimbMemory): readonly ClimbRange[] {
  const shorter = (['week', 'month', 'year'] as const).filter((range) => memory[range] !== null);
  return shorter.length > 0 ? [...shorter, 'all'] : [];
}

function wayOf(more: number): ClimbChange['way'] {
  if (more === 0) return 'same';
  return more > 0 ? 'up' : 'down';
}

function changeOf(memory: ClimbMemory, range: ClimbRange): ClimbChange | null {
  const recent = dayNumber(memory) < LONG_COMPARISON_FROM_DAYS ? 'week' : 'month';
  const compared = range === 'all' ? recent : range;
  const safeBefore = memory[compared]?.safeBefore ?? null;
  if (safeBefore === null) return null;
  const more = cardCounts(memory.today).safe - safeBefore;
  const way = wayOf(more);
  return { way, by: Math.abs(more), sinceDays: COMPARED_DAYS[compared] };
}

/** The chosen time in the shortest bars of which no more than `mostBars` are needed. */
export function readClimb(history: ClimbHistory, mostBars: number, chosenRange: ClimbRange = 'all'): Climb {
  const { memory, milestones, exams } = history;
  const shorterTime = chosenRange === 'all' ? null : memory[chosenRange];
  const range = shorterTime ? chosenRange : 'all';
  const row = shorterTime?.row ?? memory.all.find(({ bars }) => bars.length <= mostBars) ?? memory.all.at(-1)!;
  const today = cardCounts(memory.today);
  const day = dayNumber(memory);
  // The latest bar of the whole climb can be a year long, and an old exam's mark on it would look like today's.
  const recentExamsFrom = addDays(memory.today.end, 1 - (day < LONG_COMPARISON_FROM_DAYS ? 7 : 30));
  const bars = row.bars.map((bar, index): ClimbBar => {
    const isLatest = index === row.bars.length - 1;
    const examsFrom = range === 'all' && isLatest && recentExamsFrom > bar.start ? recentExamsFrom : bar.start;
    return {
      ...cardCounts(bar),
      start: bar.start,
      end: bar.end,
      exams: exams.filter(({ date }) => date >= examsFrom && date <= bar.end),
      milestone: milestones.findLast(({ reachedOn }) => reachedOn >= bar.start && reachedOn <= bar.end) ?? null,
    };
  });
  return {
    range,
    barLength: row.length,
    bars,
    today,
    ready: today.fading - memory.waiting,
    waiting: memory.waiting,
    nextFading: memory.nextFading,
    rescueTime: shorterTime ? cardCounts(shorterTime.total) : today,
    change: changeOf(memory, range),
    isFirstDay: day === 1,
    hasAce: milestones.length > 0,
    isStarting: isStartingClimb(history),
  };
}
