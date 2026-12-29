import { cardNoun, countText } from '../../../shared/ui/cardCount';
import type { Climb, ClimbChange, ClimbStep } from '../application/climb';
import { aceCountText, aceNoun, daysText } from './acePresentation';
import { dateFormat } from './dateFormat';

const SHORT_FROM = 10_000;
const LONGEST_NAME_WITH_ITS_DATE = 30;
const ROW_WITH_DATES_DAYS = 32;
const ROW_WITH_YEARS_FROM_DAYS = 500;
const DAY_MS = 86_400_000;

const dayText = dateFormat({ month: 'short', day: 'numeric' });
const monthText = dateFormat({ month: 'long' });
const shortMonthText = dateFormat({ month: 'short' });

const yearOf = (date: string) => date.slice(0, 4);
const monthOf = (date: string) => date.slice(0, 7);
const dayOfMonth = (date: string) => Number(date.slice(8));

function dayWithYearText(date: string, today: string) {
  return yearOf(date) === yearOf(today) ? dayText(date) : `${dayText(date)}, ${yearOf(date)}`;
}

/** "14.6k" for 14,681, so a number stays as narrow as its card and never says more than the learner has. */
export function shortCountText(count: number) {
  if (count < 1000) return String(count);
  return count < 100_000 ? `${Math.floor(count / 100) / 10}k` : `${Math.floor(count / 1000)}k`;
}

/** A phone has no room for a large number beside the arrow. */
export function gainText(gain: number, isWide: boolean) {
  const count = gain >= SHORT_FROM && !isWide ? shortCountText(gain) : countText(gain);
  return gain > 0 ? `+${count}` : count;
}

export function gainNoun(gain: number, { counts }: Pick<Climb, 'counts'>) {
  return counts === 'aces' ? aceNoun(gain) : `${cardNoun(gain)} started`;
}

/** "2 weeks", in "12 more than the 2 weeks before" */
function stepLengthText({ stepLength }: Pick<Climb, 'stepLength'>) {
  if ('months' in stepLength) {
    if (stepLength.months === 12) return 'year';
    return stepLength.months === 1 ? 'month' : `${stepLength.months} months`;
  }
  const { days } = stepLength;
  if (days % 7 === 0) return days === 7 ? 'week' : `${days / 7} weeks`;
  return days === 1 ? 'day' : `${days} days`;
}

export type ChangeText = Readonly<{ amount: string; than: string }>;

function changeText({ way, by }: ClimbChange, span: string): ChangeText {
  if (way === 'same') return { amount: 'Same', than: `as the ${span} before` };
  const count = by >= SHORT_FROM ? shortCountText(by) : countText(by);
  return { amount: `${count} ${way === 'up' ? 'more' : 'fewer'}`, than: `than the ${span} before` };
}

export function latestChangeText(change: ClimbChange, { days }: Pick<Climb, 'days'>) {
  return changeText(change, `${days} days`);
}

export function stepChangeText(change: ClimbChange, climb: Pick<Climb, 'stepLength'>) {
  return changeText(change, stepLengthText(climb));
}

/** "Oct 5", "Oct 5 to 18", "October", "Jan to Jun 2024" or "2024" */
export function stepDateText(
  { start, end }: Pick<ClimbStep, 'start' | 'end'>,
  { stepLength }: Pick<Climb, 'stepLength'>,
  today: string,
) {
  const year = yearOf(end) === yearOf(today) ? '' : ` ${yearOf(end)}`;
  if ('months' in stepLength) {
    if (stepLength.months === 12) return yearOf(end);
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

export function backAfterText(daysAway: number) {
  return `Back after ${daysText(daysAway)} away`;
}

/** What else happened in this step. */
export function stepEvents({ exams, daysAwayBefore, isAway }: ClimbStep, today: string) {
  const [exam] = exams;
  const others = exams.length > 1 ? ` +${examsText(exams.length - 1)}` : '';
  let away = null;
  if (daysAwayBefore !== null) away = backAfterText(daysAwayBefore);
  else if (isAway) away = 'Days away from Revue';
  return { exam: exam ? { text: examText(exam, today), others } : null, away };
}

function examsText(count: number) {
  return `${count} ${count === 1 ? 'exam' : 'exams'}`;
}

function examText({ name, date }: ClimbStep['exams'][number], today: string) {
  return name.length < LONGEST_NAME_WITH_ITS_DATE
    ? `${name}, ${dayWithYearText(date, today).replaceAll(' ', '\u00a0')}`
    : name;
}

/** A new learner has nothing to compare yet, so words stand where the number will be. */
export function firstWeeksText({ counts, total }: Pick<Climb, 'counts' | 'total'>, milestone: number) {
  if (counts === 'cards') return { title: 'First steps taken', next: 'Next stop: your first Ace.' };
  return { title: 'Off the ground', next: `${countText(milestone - total)} more to reach ${aceCountText(milestone)}.` };
}

export function goalText({ counts }: Pick<Climb, 'counts'>, nextMilestone: number) {
  return counts === 'cards' ? 'First Ace' : aceCountText(nextMilestone);
}

/** The name under each card. A name is left out later when it repeats or touches the one beside it. */
export function rowNames({ steps }: Pick<Climb, 'steps'>, today: string): readonly string[] {
  const first = steps[0].start;
  const days = (Date.parse(today) - Date.parse(first)) / DAY_MS + 1;
  return steps.map(({ start }, index) => {
    if (index === steps.length - 1) return 'Today';
    if (days <= ROW_WITH_DATES_DAYS) return dayText(start);
    return days > ROW_WITH_YEARS_FROM_DAYS ? yearOf(start) : shortMonthText(start);
  });
}
