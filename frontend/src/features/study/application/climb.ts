import { nextMilestone } from './aces';

/**
 * One Manila day with at least one rating. The server leaves out the days between. An older server doesn't send
 * `newCards`.
 */
export type ClimbDay = Readonly<{
  day: string;
  ratings: number;
  goodOrEasy: number;
  newCards?: number;
  newAces: number;
}>;

export type PastExam = Readonly<{ name: string; date: string }>;

/** `aces` and `cardsStarted` can be more than the days add up to, because ratings erased long ago have no day. */
export type ClimbHistory = Readonly<{
  today: string;
  aces: number;
  cardsStarted: number;
  /** Null before the first Ace. */
  firstAceOn: string | null;
  days: readonly ClimbDay[];
  exams: readonly PastExam[];
}>;

/** `month` is the last 30 days, and `year` the last 12 calendar months with this one. */
export type ClimbRange = 'week' | 'month' | 'year' | 'all';

type StepLength = Readonly<{ days: number } | { months: number }>;

/** One card of the row. `end` is its last day so far, so the latest one ends today. */
export type ClimbStep = Readonly<{
  start: string;
  end: string;
  /** Every Ace, or every card started, up to `end`. */
  total: number;
  gain: number;
  /** Fewer new Aces than in the step before, because hardly any card was left to become one. */
  ranOutOfCards: boolean;
  exams: readonly PastExam[];
}>;

/** What the learner gained, beside the same number of days or the step before it. */
export type ClimbChange = Readonly<{ way: 'up' | 'down' | 'same'; by: number }>;

export type Climb = Readonly<{
  range: ClimbRange;
  /** What the height of a card means: everything up to its step, or only what its step added. */
  cardsShow: 'total' | 'gain';
  counts: 'aces' | 'cards';
  /** The learner has cards left on the way to the second Ace card, or has too few days to compare. */
  isFresh: boolean;
  total: number;
  /** The first day of the climb, before any chosen range. */
  startedOn: string;
  /** The window that the latest gain covers. */
  days: number;
  gain: number;
  /** Beside the same number of days before the range. Null for the whole climb, which only grows. */
  change: ClimbChange | null;
  /** New Aces slow down because few cards are left to become one, so a comparison would only look like a drop. */
  isRunningOutOfCards: boolean;
  /** The exams of the last step that are as recent as the gain. That step can be six months long. */
  recentExams: readonly PastExam[];
  cardsStarted: number;
  stepLength: StepLength;
  steps: readonly ClimbStep[];
}>;

const DAY_MS = 86_400_000;
const FIRST_COMPARISON_AFTER_DAYS = 14;
const LONG_COMPARISON_AFTER_DAYS = 60;
const SHORT_WINDOW_DAYS = 7;
const LONG_WINDOW_DAYS = 30;
const YEAR_DAYS = 365;
const NEARLY_ALL = 0.9;
/** A card needs about two weeks of reviews to become an Ace. */
const DAYS_TO_AN_ACE = 14;

const STEP_LENGTHS: readonly StepLength[] = [
  { days: 1 },
  { days: 2 },
  { days: 3 },
  { days: 7 },
  { days: 14 },
  { months: 1 },
  { months: 3 },
  { months: 6 },
  { months: 12 },
];

function addDays(date: string, days: number) {
  return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
}

function daysFrom(start: string, end: string) {
  return (Date.parse(end) - Date.parse(start)) / DAY_MS;
}

/** The latest Monday, or first day of a month, quarter, half or year, on or before this date. */
function firstStepStart(length: StepLength, date: string) {
  if ('months' in length) {
    const month = Number(date.slice(5, 7)) - 1;
    return monthStart(Number(date.slice(0, 4)), month - (month % length.months));
  }
  if (length.days < 7) return date;
  const daysSinceMonday = (new Date(date).getUTCDay() + 6) % 7;
  return addDays(date, -daysSinceMonday);
}

function nextStepStart(length: StepLength, start: string) {
  if ('days' in length) return addDays(start, length.days);
  return monthStart(Number(start.slice(0, 4)), Number(start.slice(5, 7)) - 1 + length.months);
}

function monthStart(year: number, month: number) {
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}

/** Null when more than `most` steps are needed. */
function stepStarts(length: StepLength, from: string, today: string, most: number) {
  const starts: string[] = [];
  for (let start = firstStepStart(length, from); start <= today; start = nextStepStart(length, start)) {
    if (starts.length === most) return null;
    starts.push(start);
  }
  return starts;
}

/** The shortest steps that fit, or the longest ones when none do. */
function fittingSteps(from: string, today: string, most: number) {
  for (const length of STEP_LENGTHS) {
    const starts = stepStarts(length, from, today, most);
    if (starts) return { length, starts };
  }
  const length = STEP_LENGTHS.at(-1)!;
  return { length, starts: stepStarts(length, from, today, Infinity)! };
}

function rangeSteps(range: Exclude<ClimbRange, 'all'>, today: string) {
  if (range === 'year') {
    const length = { months: 1 };
    const elevenMonthsAgo = monthStart(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 12);
    return { length, starts: stepStarts(length, elevenMonthsAgo, today, Infinity)! };
  }
  const length = { days: 1 };
  const window = range === 'week' ? SHORT_WINDOW_DAYS : LONG_WINDOW_DAYS;
  return { length, starts: stepStarts(length, addDays(today, 1 - window), today, Infinity)! };
}

function compared(now: number, before: number): ClimbChange {
  if (now === before) return { way: 'same', by: 0 };
  return { way: now > before ? 'up' : 'down', by: Math.abs(now - before) };
}

export function isFreshClimb({
  firstAceOn,
  today,
  aces,
  cardsStarted,
}: Pick<ClimbHistory, 'firstAceOn' | 'today' | 'aces' | 'cardsStarted'>) {
  if (firstAceOn === null || daysFrom(firstAceOn, today) + 1 < FIRST_COMPARISON_AFTER_DAYS) return true;
  return aces < nextMilestone(1) && aces < cardsStarted;
}

/** Only the ranges shorter than the climb. None for a new learner. */
export function climbRanges(history: ClimbHistory): readonly ClimbRange[] {
  const { firstAceOn, today } = history;
  if (firstAceOn === null || isFreshClimb(history)) return [];
  const age = daysFrom(firstAceOn, today) + 1;
  const ranges: ClimbRange[] = ['week'];
  if (age > LONG_WINDOW_DAYS) ranges.push('month');
  if (age > YEAR_DAYS) ranges.push('year');
  return [...ranges, 'all'];
}

/**
 * The learner's way up, from the first Ace to today, or from the first card before any Ace. The steps are as short as
 * they can be while no more than `mostSteps` cover it. A shorter range has its own steps.
 */
export function readClimb(history: ClimbHistory, mostSteps: number, range: ClimbRange = 'all'): Climb {
  const { today, days, exams, firstAceOn } = history;
  const counts = firstAceOn === null ? 'cards' : 'aces';
  const total = counts === 'aces' ? history.aces : history.cardsStarted;
  const countOf = (day: ClimbDay) => (counts === 'aces' ? day.newAces : (day.newCards ?? 0));
  const added = (from: string, to: string) =>
    days.reduce((sum, day) => (day.day >= from && day.day <= to ? sum + countOf(day) : sum), 0);
  const startedBy = (date: string) =>
    days.reduce((left, day) => (day.day > date ? left - (day.newCards ?? 0) : left), history.cardsStarted);
  const hasStudied = (from: string, to: string) => days.some(({ day }) => day >= from && day <= to);
  /** `aces` are all up to `end`. Without a rating, studying less is the reason for the drop, not the cards. */
  const ranOutOfCards = (start: string, end: string, aces: number, newAces: number, newAcesBefore: number) => {
    if (newAces > newAcesBefore) return false;
    if (aces >= startedBy(end)) return true;
    if (!hasStudied(start, end)) return false;
    const dayBefore = addDays(start, -1);
    const twoWeeksBefore = addDays(end, -DAYS_TO_AN_ACE);
    const latestStart = twoWeeksBefore > dayBefore ? twoWeeksBefore : dayBefore;
    const isFinishing = startedBy(latestStart) === startedBy(end) && hasStudied(addDays(latestStart, 1), end);
    if (isFinishing && aces >= startedBy(end) * NEARLY_ALL) return true;
    const cardsWithTime = startedBy(latestStart) - (aces - newAces);
    return aces >= startedBy(dayBefore) * NEARLY_ALL && cardsWithTime < Math.max(1, newAcesBefore / 2);
  };

  const firstDay = firstAceOn ?? days[0].day;
  // The server reads the day and the counts apart, so at midnight the first Ace can be a day ahead.
  const from = firstDay < today ? firstDay : today;
  const { length, starts } = range === 'all' ? fittingSteps(from, today, mostSteps) : rangeSteps(range, today);
  let running = total - added(starts[0], today);
  let gainOfLast = 0;
  const steps = starts.map((start, index): ClimbStep => {
    const next = starts[index + 1];
    const end = next ? addDays(next, -1) : today;
    const gain = added(start, end);
    running += gain;
    const ranOut = ranOutOfCards(start, end, running, gain, gainOfLast);
    gainOfLast = gain;
    return {
      start,
      end,
      total: running,
      gain,
      ranOutOfCards: ranOut,
      exams: exams.filter(({ date }) => date >= start && date <= end),
    };
  });

  const isFresh = isFreshClimb(history);
  const age = daysFrom(from, today) + 1;
  const recentDays = age < LONG_COMPARISON_AFTER_DAYS ? SHORT_WINDOW_DAYS : LONG_WINDOW_DAYS;
  const windowStart = range === 'all' ? addDays(today, 1 - recentDays) : starts[0];
  const window = daysFrom(windowStart, today) + 1;
  const windowBeforeStart = addDays(windowStart, -window);
  const gain = added(windowStart, today);
  const gainBefore = added(windowBeforeStart, addDays(windowStart, -1));
  const isRunningOutOfCards = !isFresh && ranOutOfCards(windowStart, today, history.aces, gain, gainBefore);
  const isComparable = range !== 'all' && !isFresh && !isRunningOutOfCards && windowBeforeStart >= from;
  return {
    range,
    cardsShow: range === 'all' ? 'total' : 'gain',
    counts,
    isFresh,
    total,
    startedOn: from,
    days: window,
    gain,
    change: isComparable ? compared(gain, gainBefore) : null,
    isRunningOutOfCards,
    recentExams: steps.at(-1)!.exams.filter(({ date }) => date >= windowStart),
    cardsStarted: history.cardsStarted,
    stepLength: length,
    steps,
  };
}

/**
 * How a step's gain compares with the step before it. Null while the learner is new, for the first step and the
 * unfinished one, after a first one that was cut short, when neither added anything, and when the cards ran out.
 * Single days of a range differ too much to compare.
 */
export function stepChange(climb: Climb, index: number, firstAceOn: string | null): ClimbChange | null {
  const { isFresh, range, steps } = climb;
  const before = steps[index - 1];
  const isUnfinished = index === steps.length - 1;
  const isDayOfRange = range === 'week' || range === 'month';
  if (isFresh || isDayOfRange || !before || isUnfinished || firstAceOn === null) return null;
  const { gain, ranOutOfCards } = steps[index];
  const beforeIsCutShort = before.start < firstAceOn;
  if (beforeIsCutShort || (before.gain === 0 && gain === 0) || ranOutOfCards) return null;
  return compared(gain, before.gain);
}
