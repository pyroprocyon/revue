import { cardNoun, countText } from '../../../shared/ui/cardCount';
import type { Climb, ClimbChange, ClimbStep } from '../application/climb';
import { aceCountText, aceNoun } from './acePresentation';
import { dateFormat } from '../../../shared/product/dateFormat';

const SHORT_FROM = 10_000;
const SHORT_TOTAL_FROM = 100_000;
const LONGEST_NAME_WITH_ITS_DATE = 30;
const ROW_WITH_DATES_DAYS = 32;
const ROW_WITH_YEARS_FROM_DAYS = 500;
const DAY_MS = 86_400_000;

const dayText = dateFormat({ month: 'short', day: 'numeric' });
const weekdayText = dateFormat({ weekday: 'short' });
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

export function phoneTotalText(total: number) {
  return total < SHORT_TOTAL_FROM ? countText(total) : shortCountText(total);
}

export function gainNoun(gain: number, { counts }: Pick<Climb, 'counts'>) {
  if (counts === 'cards') return `${cardNoun(gain)} started`;
  return gain === 0 ? 'new Aces' : aceNoun(gain);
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

type Window = Pick<Climb, 'range' | 'days'>;

function windowText({ range, days }: Window) {
  return range === 'year' ? '12 months' : `${days} days`;
}

export function inTheLastText(climb: Window) {
  return `in the last ${windowText(climb)}`;
}

export function latestChangeText(change: ClimbChange, climb: Window) {
  return changeText(change, windowText(climb));
}

export function sinceText({ startedOn }: Pick<Climb, 'startedOn'>, today: string) {
  return `since ${dayWithYearText(startedOn, today)}`;
}

export function rowNameText({ range, counts }: Pick<Climb, 'range' | 'counts'>) {
  if (range === 'year') return 'New Aces each month';
  if (range !== 'all') return 'New Aces each day';
  return counts === 'aces' ? 'All your Aces' : 'Cards started';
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

export function stepTagText({ start }: Pick<ClimbStep, 'start'>, { stepLength }: Pick<Climb, 'stepLength'>) {
  if ('days' in stepLength) return dayText(start);
  return stepLength.months === 12 ? yearOf(start) : `${shortMonthText(start)} ${yearOf(start)}`;
}

export function firstExam(exams: ClimbStep['exams'], today: string) {
  return exams.length > 0 ? { text: examText(exams[0], today), others: exams.length - 1 } : null;
}

export function spokenExamText({ text, others }: NonNullable<ReturnType<typeof firstExam>>) {
  if (others === 0) return `Exam: ${text}`;
  return `Exam: ${text}, and ${others} more ${others === 1 ? 'exam' : 'exams'}`;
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
export function rowNames({ range, steps }: Pick<Climb, 'range' | 'steps'>, today: string): readonly string[] {
  const first = steps[0].start;
  const days = (Date.parse(today) - Date.parse(first)) / DAY_MS + 1;
  return steps.map(({ start }, index) => {
    if (index === steps.length - 1) return 'Today';
    if (range === 'week') return weekdayText(start);
    if (days <= ROW_WITH_DATES_DAYS) return dayText(start);
    return days > ROW_WITH_YEARS_FROM_DAYS ? yearOf(start) : shortMonthText(start);
  });
}
