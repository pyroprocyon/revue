import type { BarCounts, BarLength, ClimbMemory } from '../features/study/application/climb';

const DAY_MS = 86_400_000;
const MOST_BARS = 22;
const LENGTHS: readonly BarLength[] = [
  ...[1, 2, 3, 7, 14].map((count) => ({ count, unit: 'DAYS' as const })),
  ...[1, 3, 6, 12].map((count) => ({ count, unit: 'MONTHS' as const })),
];

export function daysAgo(today: string, days: number) {
  return new Date(Date.parse(today) - days * DAY_MS).toISOString().slice(0, 10);
}

function daysFrom(start: string, end: string) {
  return (Date.parse(end) - Date.parse(start)) / DAY_MS;
}

function monthStart(date: string, monthsLater: number) {
  const [year, month] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + monthsLater, 1)).toISOString().slice(0, 10);
}

function startsOf({ count, unit }: BarLength, first: string, today: string) {
  const starts = [first];
  for (;;) {
    const last = starts.at(-1)!;
    const next = unit === 'DAYS' ? daysAgo(last, -count) : monthStart(last, count);
    if (next > today) return starts;
    starts.push(next);
  }
}

function firstStart({ count, unit }: BarLength, firstDay: string) {
  if (unit === 'MONTHS') return monthStart(firstDay, -((Number(firstDay.slice(5, 7)) - 1) % count));
  return count < 7 ? firstDay : daysAgo(firstDay, (new Date(firstDay).getUTCDay() + 6) % 7);
}

type MadeUpClimb = Readonly<{
  today: string;
  /** How long the learner has studied, today included. Started cards grow by the same number each day. */
  days: number;
  started?: number;
  /** Today's fading cards. Earlier days end with 1 card in 20 fading. */
  fading?: number;
  /** How many faded today. */
  faded?: number;
  /** How many faded in a whole week, month or year. */
  fadedInRange?: number;
  waiting?: number;
  nextFading?: string | null;
  safeBefore?: number | null;
}>;

/** What the server answers for a made-up learner, cut into the same bars as its `ClimbDates`. */
export function climbMemory({
  today,
  days,
  started = 620,
  fading = 0,
  faded = fading,
  fadedInRange = faded,
  waiting = 0,
  nextFading = null,
  safeBefore = null,
}: MadeUpClimb): ClimbMemory {
  const firstDay = daysAgo(today, days - 1);
  const countsIn = (start: string, end: string): BarCounts => {
    if (end === today) return { start, end, started, fading, faded };
    const startedThen = Math.round((started * (daysFrom(firstDay, end) + 1)) / days);
    const fadingThen = Math.floor(startedThen / 20);
    return { start, end, started: startedThen, fading: fadingThen, faded: 3 * fadingThen };
  };
  const rowOf = (length: BarLength, first: string) => {
    const starts = startsOf(length, first, today);
    return {
      length,
      bars: starts.map((start, index) => countsIn(start, starts[index + 1] ? daysAgo(starts[index + 1], 1) : today)),
    };
  };
  const timeOf = (length: BarLength, first: string) => ({
    total: { ...countsIn(first, today), faded: fadedInRange },
    safeBefore,
    row: rowOf(length, first),
  });
  return {
    firstDay,
    today: countsIn(today, today),
    waiting,
    nextFading,
    week: days > 14 ? timeOf({ count: 1, unit: 'DAYS' }, daysAgo(today, 6)) : null,
    month: days > 30 ? timeOf({ count: 3, unit: 'DAYS' }, daysAgo(today, 29)) : null,
    year: days > 365 ? timeOf({ count: 1, unit: 'MONTHS' }, monthStart(today, -11)) : null,
    all: LENGTHS.map((length) => rowOf(length, firstStart(length, firstDay))).filter(
      ({ bars, length }) => bars.length <= MOST_BARS || length === LENGTHS.at(-1),
    ),
  };
}
