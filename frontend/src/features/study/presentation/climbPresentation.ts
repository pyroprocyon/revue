import { cardNoun, countText } from '../../../shared/ui/cardCount';
import type { Climb, ClimbBar, ClimbChange } from '../application/climb';
import { aceCountText } from './acePresentation';
import { dateFormat } from '../../../shared/product/dateFormat';

const SHORT_FROM = 10_000;
const LONGEST_NAME_WITH_ITS_DATE = 30;
const ROW_WITH_DATES_DAYS = 32;
const ROW_WITH_YEARS_FROM_DAYS = 500;
const DAY_MS = 86_400_000;
const DAYS_WITH_ONE_MEANING_OF_A_WEEKDAY = 6;
const CAUGHT_IN_TIME = 'caught\u00a0in\u00a0time';

const dayText = dateFormat({ month: 'short', day: 'numeric' });
const weekdayText = dateFormat({ weekday: 'short' });
const longWeekdayText = dateFormat({ weekday: 'long' });
const monthText = dateFormat({ month: 'long' });
const shortMonthText = dateFormat({ month: 'short' });

const yearOf = (date: string) => date.slice(0, 4);
const monthOf = (date: string) => date.slice(0, 7);
const dayOfMonth = (date: string) => Number(date.slice(8));
const daysFrom = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / DAY_MS;

function dayWithYearText(date: string, today: string) {
  return yearOf(date) === yearOf(today) ? dayText(date) : `${dayText(date)}, ${yearOf(date)}`;
}

/** "14.6k" for 14,681, so a number stays as narrow as its bar and never says more than the learner has. */
export function shortCountText(count: number) {
  if (count < 1000) return String(count);
  return count < 100_000 ? `${Math.floor(count / 100) / 10}k` : `${Math.floor(count / 1000)}k`;
}

/** "64 cards slipping away" before today's reviews, and "609 cards still yours" after them. */
export function headline({ today, ready }: Pick<Climb, 'today' | 'ready'>) {
  return ready > 0 ? { count: today.fading, state: 'fading' as const } : { count: today.safe, state: 'safe' as const };
}

/** What today still asks, in one or two lines. The rescue bar takes its place after the first right answer. */
export function todayLines(
  climb: Pick<Climb, 'today' | 'ready' | 'waiting' | 'isFirstDay' | 'nextFading'>,
  date: string,
): readonly string[] {
  const { today, ready, waiting, isFirstDay, nextFading } = climb;
  if (ready > 0) return [promiseText(climb)];
  if (waiting > 0) return [`out of ${countText(today.started)}.`, `${countText(waiting)} slipped and will be back.`];
  if (isFirstDay && nextFading)
    return [`${today.safe === 1 ? 'It starts' : 'They start'} to slip away ${soonText(nextFading, date)}.`];
  return ['Nothing slipped today.', today.started === 1 ? 'That’s your only card.' : 'That’s every card.'];
}

/** Counts only what today can change: a card missed earlier may come back on a later day. */
function promiseText({ today, ready, waiting }: Pick<Climb, 'today' | 'ready' | 'waiting'>) {
  const safeAfterwards = countText(today.safe + ready);
  const verb = today.safe + ready === 1 ? 'stays' : 'stay';
  if (waiting > 0) return `Get today’s ${countText(ready)} right and ${safeAfterwards} ${verb} yours.`;
  if (today.started === 1) return 'Get it right and it stays yours.';
  return `Get ${ready === 1 ? 'it' : 'them'} right and all ${safeAfterwards} stay yours.`;
}

function soonText(date: string, today: string) {
  const days = daysFrom(today, date);
  if (days === 1) return 'tomorrow';
  return `on ${days <= DAYS_WITH_ONE_MEANING_OF_A_WEEKDAY ? longWeekdayText(date) : dayText(date)}`;
}

/** "53 of 64 caught in time", or "All 64 caught in time". On a phone, the line breaks before "caught". */
export function rescueText({ faded, rescued }: Pick<ClimbBar, 'faded' | 'rescued'>) {
  if (rescued < faded) return `${countText(rescued)} of ${countText(faded)} ${CAUGHT_IN_TIME}`;
  return faded === 1 ? `1 ${CAUGHT_IN_TIME}` : `All ${countText(faded)} ${CAUGHT_IN_TIME}`;
}

/** "67 more" and "are yours than 30 days ago" */
export function changeText({ way, by, sinceDays }: ClimbChange) {
  const before = sinceDays === 365 ? 'a year ago' : `${sinceDays} days ago`;
  if (way === 'same') return { amount: 'Same', than: `as ${before}` };
  const count = by >= SHORT_FROM ? shortCountText(by) : countText(by);
  return {
    amount: `${count} ${way === 'up' ? 'more' : 'fewer'}`,
    than: `${by === 1 ? 'is' : 'are'} yours than ${before}`,
  };
}

/** "Oct 5", "Oct 5 to 18", "October", "Jan to Jun 2024" or "2024" */
export function barDateText(
  { start, end }: Pick<ClimbBar, 'start' | 'end'>,
  { barLength }: Pick<Climb, 'barLength'>,
  today: string,
) {
  const year = yearOf(end) === yearOf(today) ? '' : ` ${yearOf(end)}`;
  if (barLength.unit === 'MONTHS') {
    if (barLength.count === 12) return yearOf(end);
    if (monthOf(start) === monthOf(end)) return monthText(start) + year;
    return `${shortMonthText(start)} to ${shortMonthText(end)}${year}`;
  }
  if (start === end) return dayWithYearText(end, today);
  if (monthOf(start) === monthOf(end)) {
    const days = `${dayText(start)} to ${dayOfMonth(end)}`;
    return year ? `${days},${year}` : days;
  }
  const from = yearOf(start) === yearOf(end) ? dayText(start) : dayWithYearText(start, today);
  return `${from} to ${dayWithYearText(end, today)}`;
}

export function barTagText({ start }: Pick<ClimbBar, 'start'>, { barLength }: Pick<Climb, 'barLength'>) {
  if (barLength.unit === 'DAYS') return dayText(start);
  return barLength.count === 12 ? yearOf(start) : `${shortMonthText(start)} ${yearOf(start)}`;
}

/** "First Ace, Oct 16" */
export function milestoneText({ aces, reachedOn }: NonNullable<ClimbBar['milestone']>) {
  return `${aces === 1 ? 'First Ace' : aceCountText(aces)}, ${dayText(reachedOn)}`;
}

function spokenExamText([exam, ...others]: ClimbBar['exams'], today: string) {
  const { name, date } = exam;
  const text = name.length < LONGEST_NAME_WITH_ITS_DATE ? `${name}, ${dayWithYearText(date, today)}` : name;
  if (others.length === 0) return `Exam: ${text}`;
  return `Exam: ${text}, and ${others.length} more ${others.length === 1 ? 'exam' : 'exams'}`;
}

/** "Dec 24 to 26, 612 cards still yours, 8 slipping away, 99 of 107 caught in time, 100 Aces, Dec 25, Exam: Midterms, Dec 24" */
export function spokenBar(bar: ClimbBar, climb: Pick<Climb, 'barLength' | 'bars'>, today: string) {
  const isToday = bar === climb.bars.at(-1);
  return [
    isToday ? 'Today' : barDateText(bar, climb, today),
    `${countText(bar.safe)} ${cardNoun(bar.safe)} still yours`,
    `${countText(bar.fading)} slipping away`,
    bar.rescued > 0 && !isToday && rescueText(bar),
    bar.milestone && milestoneText(bar.milestone),
    bar.exams.length > 0 && !isToday && spokenExamText(bar.exams, today),
  ]
    .filter(Boolean)
    .join(', ');
}

/** The name under each bar. A name is left out later when it repeats or touches the one beside it. */
export function rowNames({ range, bars }: Pick<Climb, 'range' | 'bars'>, today: string): readonly string[] {
  const days = daysFrom(bars[0].start, today) + 1;
  return bars.map(({ start }, index) => {
    if (index === bars.length - 1) return 'Today';
    if (range === 'week') return weekdayText(start);
    if (days <= ROW_WITH_DATES_DAYS) return dayText(start);
    return days > ROW_WITH_YEARS_FROM_DAYS ? yearOf(start) : shortMonthText(start);
  });
}
