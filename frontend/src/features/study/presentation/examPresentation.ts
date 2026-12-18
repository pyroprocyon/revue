import { REVIEW_TIME_ZONE, REVIEW_TIME_ZONE_OFFSET } from '../../../shared/product/studyRules';
import type { ExamType } from '../application/exams';

export const examTypeLabels: Record<ExamType, string> = { QUIZ: 'Quiz', EXAM: 'Exam' };
export const examListTitle = 'Quizzes and exams';

/** "quiz" or "exam", for a sentence about one of them. */
export function examNoun(type: ExamType | null) {
  return type === 'QUIZ' ? 'quiz' : 'exam';
}

const weekdayDate = { weekday: 'short', month: 'short', day: 'numeric' } as const;

function dateText(date: string, parts: Intl.DateTimeFormatOptions) {
  const day = new Date(`${date}T00:00:00${REVIEW_TIME_ZONE_OFFSET}`);
  return new Intl.DateTimeFormat('en', { ...parts, timeZone: REVIEW_TIME_ZONE }).format(day);
}

/** "Mon, Dec 21" */
function examDayText(date: string) {
  return dateText(date, weekdayDate);
}

/** "Mon, Dec 21, 2026" */
export function examDayWithYearText(date: string) {
  return dateText(date, { ...weekdayDate, year: 'numeric' });
}

/** Names the year only when it isn't this one. */
export function savedExamDayText(date: string, today: string) {
  return date.slice(0, 4) === today.slice(0, 4) ? examDayText(date) : examDayWithYearText(date);
}
