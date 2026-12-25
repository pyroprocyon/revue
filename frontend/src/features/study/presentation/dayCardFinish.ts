import { countText, NON_BREAKING_SPACE } from '../../../shared/ui/cardCount';
import { dateFormat } from './dateFormat';

/** The day card as the finish first shows it. {@link isNew} is true at the first finish of the day in this browser. */
export type DayCardFinish = { day: number; isNew: boolean; next: NextStudyDay | null };
/** The next day with cards, known only when no card is left today. */
export type NextStudyDay = { date: string; today: string };

const DAY_MS = 24 * 60 * 60 * 1000;
const weekday = dateFormat({ weekday: 'long' });
const shortDate = dateFormat({ month: 'short', day: 'numeric' });

export function dayAfter(date: string): string {
  return new Date(Date.parse(date) + DAY_MS).toISOString().slice(0, 10);
}

export function finishTitle(dayCard: DayCardFinish | null): string {
  if (dayCard?.isNew) return `Day ${countText(dayCard.day)} is yours!`;
  if (dayCard?.next) return seeYouText(dayCard.next);
  return 'Nice work!';
}

function seeYouText({ date, today }: NextStudyDay): string {
  const daysAway = Math.round((Date.parse(date) - Date.parse(today)) / DAY_MS);
  if (daysAway === 1) return 'See you tomorrow!';
  return `See you ${daysAway < 7 ? weekday(date) : shortDate(date)}!`;
}

/** "Day 24 is next. Cards are ready Saturday, Dec 26." A line never breaks inside the day number or the date. */
export function nextDayText(day: number, date: string): string {
  const monthAndDay = shortDate(date).replace(' ', NON_BREAKING_SPACE);
  return `Day${NON_BREAKING_SPACE}${countText(day)} is next. Cards are ready ${weekday(date)}, ${monthAndDay}.`;
}
