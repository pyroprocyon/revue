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
  isAway: boolean;
  /** How many days without a rating came before the learner returned in this step. Null without a return. */
  daysAwayBefore: number | null;
  exams: readonly PastExam[];
}>;

/** What the learner gained, beside the same number of days or the step before it. */
export type ClimbChange = Readonly<{ way: 'up' | 'down' | 'same'; by: number }>;

export type Climb = Readonly<{
  counts: 'aces' | 'cards';
  /** The learner has cards left on the way to the second Ace card, or has too few days to compare. */
  isFresh: boolean;
  total: number;
  /** The window that the latest gain covers, and the one before it. */
  days: number;
  gain: number;
  change: ClimbChange | null;
  /** New Aces slow down because few cards are left to become one, so a comparison would only look like a drop. */
  isRunningOutOfCards: boolean;
  /** How long the learner was away before a return in the window. Null without one. */
  daysAwayBefore: number | null;
  cardsStarted: number;
  stepLength: StepLength;
  steps: readonly ClimbStep[];
}>;

const DAY_MS = 86_400_000;
const FIRST_COMPARISON_AFTER_DAYS = 14;
const LONG_COMPARISON_AFTER_DAYS = 60;
const SHORT_WINDOW_DAYS = 7;
const LONG_WINDOW_DAYS = 30;
/** A whole missed week, so a learner who studies every weekend is never away. */
const FEWEST_DAYS_AWAY = 7;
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

/** The days between two ratings, or since the last one, when they are enough to call it time away. */
function timesAway(days: readonly ClimbDay[], today: string) {
  return days.flatMap(({ day }, index) => {
    const back = days[index + 1]?.day ?? null;
    const daysAway = back ? daysFrom(day, back) - 1 : daysFrom(day, today);
    if (daysAway < FEWEST_DAYS_AWAY) return [];
    return [{ from: addDays(day, 1), to: back ? addDays(back, -1) : today, back, days: daysAway }];
  });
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

/**
 * The learner's way up, from the first Ace to today, or from the first card before any Ace. The steps are as short as
 * they can be while no more than `mostSteps` cover it.
 */
export function readClimb(history: ClimbHistory, mostSteps: number): Climb {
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
  const fitting = fittingSteps(from, today, mostSteps);
  const away = timesAway(days, today);
  const daysAwayBeforeReturn = (start: string, end: string) =>
    away.findLast(({ back }) => back !== null && back >= start && back <= end)?.days ?? null;
  let running = total - added(fitting.starts[0], today);
  let gainOfLast = 0;
  const steps = fitting.starts.map((start, index): ClimbStep => {
    const next = fitting.starts[index + 1];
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
      isAway: away.some((time) => start >= time.from && end <= time.to),
      daysAwayBefore: daysAwayBeforeReturn(start, end),
      exams: exams.filter(({ date }) => date >= start && date <= end),
    };
  });

  const isFresh = isFreshClimb(history);
  const age = daysFrom(from, today) + 1;
  const window = age < LONG_COMPARISON_AFTER_DAYS ? SHORT_WINDOW_DAYS : LONG_WINDOW_DAYS;
  const windowStart = addDays(today, 1 - window);
  const gain = added(windowStart, today);
  const gainBefore = added(addDays(windowStart, -window), addDays(windowStart, -1));
  const isRunningOutOfCards = !isFresh && ranOutOfCards(windowStart, today, history.aces, gain, gainBefore);
  const change = isFresh || isRunningOutOfCards ? null : compared(gain, gainBefore);
  return {
    counts,
    isFresh,
    total,
    days: window,
    gain,
    change,
    isRunningOutOfCards,
    daysAwayBefore: daysAwayBeforeReturn(windowStart, today),
    cardsStarted: history.cardsStarted,
    stepLength: fitting.length,
    steps,
  };
}

/**
 * How a step's gain compares with the step before it. Null while the learner is new, for the first step and the
 * unfinished one, after a first one that was cut short, when neither added anything, and when the cards ran out.
 */
export function stepChange(climb: Climb, index: number, firstAceOn: string | null): ClimbChange | null {
  const { isFresh, steps } = climb;
  const before = steps[index - 1];
  const isUnfinished = index === steps.length - 1;
  if (isFresh || !before || isUnfinished || firstAceOn === null) return null;
  const { gain, ranOutOfCards } = steps[index];
  const beforeIsCutShort = before.start < firstAceOn;
  if (beforeIsCutShort || (before.gain === 0 && gain === 0) || ranOutOfCards) return null;
  return compared(gain, before.gain);
}
