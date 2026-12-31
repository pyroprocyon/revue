import type { NearestExamDay } from '../../../shared/product/nearestExamDay';
import { REVIEW_TIME_ZONE, REVIEW_TIME_ZONE_OFFSET } from '../../../shared/product/studyRules';
import { cardNoun, countText } from '../../../shared/ui/cardCount';

/** A card started this close to the test gets only one or two reviews before it. */
const LATE_START_DAYS = 3;
const WEEK_DAYS = 7;

/** Names the day rather than the test, so a long test name never lengthens the note. */
export function importExamNote(day: NearestExamDay) {
  const { startable, waiting, daysLeft } = day;
  const late = startable > 0 && daysLeft <= LATE_START_DAYS;
  const parts = [late && (startable === 1 ? 'Only 1–2 reviews' : 'Only 1–2 reviews each'), waitingText(waiting, late)];
  return {
    count: startable === 0 ? 'No new cards' : `${countText(startable)} new ${cardNoun(startable)}`,
    rest: `${startable === 1 ? 'fits' : 'fit'} before ${testDay(day)}`,
    detail: parts.filter(Boolean).join(' · ') || null,
  };
}

function waitingText(waiting: number, late: boolean) {
  if (waiting === 0) return null;
  return late ? `${countText(waiting)} waiting` : `${countText(waiting)} already waiting`;
}

/** A test is at most a year away, so a date without its year is never one already past. */
function testDay({ date, daysLeft, exams, quizzes }: NearestExamDay) {
  const noun = testNoun(exams, quizzes);
  if (daysLeft === 1) return `tomorrow’s ${noun}`;
  if (daysLeft < WEEK_DAYS) return `${dayText(date, { weekday: 'long' })}’s ${noun}`;
  return `the ${dayText(date, { month: 'short', day: 'numeric' })} ${noun}`;
}

/** An exam outranks a quiz on the same day, as it does on Today. */
function testNoun(exams: number, quizzes: number) {
  if (exams > 0) return exams === 1 ? 'exam' : 'exams';
  return quizzes === 1 ? 'quiz' : 'quizzes';
}

/** One Manila day, such as "Tue, Jan 12". */
export function dayText(date: string, parts: Intl.DateTimeFormatOptions) {
  const day = new Date(`${date}T00:00:00${REVIEW_TIME_ZONE_OFFSET}`);
  return new Intl.DateTimeFormat('en', { ...parts, timeZone: REVIEW_TIME_ZONE }).format(day);
}
