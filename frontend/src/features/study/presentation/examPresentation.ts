import type { Exam, ExamChoice, ExamFeel, ExamResult, ExamType } from '../application/exams';
import type { Rating } from '../domain/ratings';
import { dateFormat } from '../../../shared/product/dateFormat';
import { cardNoun, countText } from '../../../shared/ui/cardCount';

export const examTypeLabels: Record<ExamType, string> = { QUIZ: 'Quiz', EXAM: 'Exam' };
export const examListTitle = 'Quizzes and exams';

export type ExamEntryText = Readonly<{ opens: 'list' | 'form'; title: string; detail: string }>;

export function examEntryText(hasTests: boolean, canAdd: boolean): ExamEntryText | undefined {
  if (hasTests)
    return { opens: 'list', title: examListTitle, detail: canAdd ? 'Add your next date' : 'See your past tests' };
  return canAdd ? { opens: 'form', title: 'Add a quiz or exam date', detail: 'See how many days are left' } : undefined;
}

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

/** "tomorrow’s exam" or "the quiz in 5 days", for a line without room for its name. */
export function examByDayText({ type, daysLeft }: Pick<Exam, 'type' | 'daysLeft'>) {
  if (daysLeft === 0) return `today’s ${examNoun(type)}`;
  return daysLeft === 1 ? `tomorrow’s ${examNoun(type)}` : `the ${examNoun(type)} in ${daysLeft} days`;
}

/** "152 quiz cards reviewed". The word says which cards, because the day number beside it counts all studying. */
export function reviewedForTestsText(cards: number, tests: readonly Exam[]) {
  const isOneType = tests.every(({ type }) => type === tests[0].type);
  return `${countText(cards)} ${isOneType ? examNoun(tests[0].type) : 'test'} ${cardNoun(cards)} reviewed`;
}

const weekdayDate = { weekday: 'short', month: 'short', day: 'numeric' } as const;

/** "Mon, Dec 21" */
const examDayText = dateFormat(weekdayDate);

/** "Mon, Dec 21, 2026" */
export const examDayWithYearText = dateFormat({ ...weekdayDate, year: 'numeric' });

/** "December 2026" */
export const examMonthText = dateFormat({ month: 'long', year: 'numeric' });

/** Names the year only when it isn't this one. */
export function savedExamDayText(date: string, today: string) {
  return date.slice(0, 4) === today.slice(0, 4) ? examDayText(date) : examDayWithYearText(date);
}

export function daysLeftText(daysLeft: number) {
  if (daysLeft === 0) return 'Today';
  return daysLeft === 1 ? 'Tomorrow' : `${daysLeft} days left`;
}

const NAMED_DECKS = 3;

/** "2 decks · Cell Biology and Genetics", or undefined without a deck. */
export function namedDecksText(decks: readonly ExamChoice[]) {
  if (decks.length === 0) return undefined;
  const names = decks.slice(0, NAMED_DECKS).map(({ title }) => title);
  const unnamed = decks.length - names.length;
  const parts = unnamed > 0 ? [...names, `${unnamed} more`] : names;
  const listed = [parts.slice(0, -1).join(', '), parts.at(-1)].filter(Boolean).join(' and ');
  return `${decks.length} ${decks.length === 1 ? 'deck' : 'decks'} · ${listed}`;
}

export function sameDayText(others: readonly Exam[]) {
  return others.length === 1 ? `and ${others[0].name}` : `and ${others.length} more`;
}

const NAMED_SAME_DAY_EXAMS = 3;

export function sameDayNamesText(others: readonly Exam[]) {
  const names = others
    .slice(0, NAMED_SAME_DAY_EXAMS)
    .map(({ name }) => name)
    .join(' · ');
  const unnamed = others.length - NAMED_SAME_DAY_EXAMS;
  return unnamed > 0 ? `${names} and ${unnamed} more` : names;
}
