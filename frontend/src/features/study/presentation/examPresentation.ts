import { REVIEW_TIME_ZONE, REVIEW_TIME_ZONE_OFFSET } from '../../../shared/product/studyRules';
import type { Exam, ExamFeel, ExamResult, ExamType } from '../application/exams';
import type { Rating } from '../domain/ratings';

export const examTypeLabels: Record<ExamType, string> = { QUIZ: 'Quiz', EXAM: 'Exam' };
export const examListTitle = 'Quizzes and exams';

export const examFeels: readonly ExamFeel[] = ['BADLY', 'NOT_WELL', 'WELL', 'VERY_WELL'];
export const examFeelLabels: Record<ExamFeel, string> = {
  BADLY: 'Badly',
  NOT_WELL: 'Not well',
  WELL: 'Well',
  VERY_WELL: 'Very well',
};
export const examFeelRatings: Record<ExamFeel, Rating> = {
  BADLY: 'again',
  NOT_WELL: 'hard',
  WELL: 'good',
  VERY_WELL: 'easy',
};

export function examScoreText({ score, total, scoreKind }: ExamResult) {
  if (score === null) return null;
  return scoreKind === 'PERCENT' ? `${score}%` : `${score} of ${total}`;
}

export function examResultText(result: ExamResult) {
  return [examFeelLabels[result.feel], examScoreText(result)].filter(Boolean).join(' · ');
}

export function examDayAndTypeText({ date, type }: Exam, today: string) {
  return `${savedExamDayText(date, today)} · ${examTypeLabels[type]}`;
}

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
