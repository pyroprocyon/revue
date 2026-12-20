import type { NearestExamDay } from '../../../shared/product/nearestExamDay';

export const EXAM_NAME_MAX_LENGTH = 60;

export type ExamType = 'QUIZ' | 'EXAM';

/** `covers` holds topic IDs, such as deck-4 or set-2. `daysLeft` counts Manila days and is negative after the exam. */
export type Exam = {
  id: string;
  name: string;
  date: string;
  type: ExamType;
  daysLeft: number;
  covers: readonly string[];
};

export type ExamChoice = {
  id: string;
  title: string;
  savedReviewer: boolean;
  paused: boolean;
  hasCards: boolean;
};

/** Covered cards still waiting to start, and how many new cards the daily limit lets in before exam day. */
export type ExamNewCards = { waiting: number; startable: number; dailyLimit: number };

export type ExamOverview = {
  today: string;
  latestDate: string;
  exams: readonly Exam[];
  choices: readonly ExamChoice[];
  nearest: {
    date: string;
    newCards: ExamNewCards | null;
    studyDone: { cards: number; days: number } | null;
  } | null;
  /** The nearest day a new card can still start before. On exam day, the next one. */
  nextStartDay: { date: string; newCards: ExamNewCards } | null;
};

export type ExamDraft = {
  id: string;
  name: string;
  date: string;
  type: ExamType | null;
  covers: readonly string[];
};

export interface ExamGateway {
  exams: (username: string, signal?: AbortSignal) => Promise<ExamOverview>;
  /** Saving the same draft again after a lost answer leaves one exam. */
  saveExam: (draft: ExamDraft) => Promise<ExamOverview>;
  removeExam: (id: string) => Promise<ExamOverview>;
}

export type ExamFailureReason = 'INVALID_DATE' | 'DECK_UNAVAILABLE' | 'EXAM_LIMIT' | 'unknown';

export class ExamFailure extends Error {
  constructor(readonly reason: ExamFailureReason) {
    super(reason);
  }
}

/** Every exam on the nearest day, in the server's order. */
export function nextExams(exams: readonly Exam[]) {
  const upcoming = upcomingExams(exams);
  return upcoming.filter((exam) => exam.date === upcoming[0].date);
}

export function upcomingExams(exams: readonly Exam[]) {
  return exams.filter((exam) => exam.daysLeft >= 0);
}

/** Latest day first. Exams on one day keep the server's order. */
export function pastExams(exams: readonly Exam[]) {
  return exams.filter((exam) => exam.daysLeft < 0).sort((one, other) => other.daysLeft - one.daysLeft);
}

// Filipino sorting puts "ng" after every other "n" pair, so the browser's language would list Engineering after Enzymes.
const titles = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** The server sends the Library's order, oldest first. The exam form lists decks and saved reviewers together, A to Z. */
export function choicesByTitle(choices: readonly ExamChoice[]) {
  return choices.toSorted((one, other) => titles.compare(one.title, other.title));
}

export function canAddExam({ choices }: ExamOverview) {
  return choices.some((choice) => choice.hasCards);
}

export function showsExams(overview: ExamOverview) {
  return overview.exams.length > 0 || canAddExam(overview);
}

export function cardsThatWontStart({ waiting, startable }: ExamNewCards) {
  return Math.max(0, waiting - startable);
}

/** True when Today has topics but misses the nearest exams' decks, only because none of their cards are due. */
export function nearestExamHasNothingDue(overview: ExamOverview, topicsToday: readonly Readonly<{ id: string }>[]) {
  const covered = new Set(nextExams(overview.exams).flatMap((exam) => exam.covers));
  if (topicsToday.length === 0 || topicsToday.some((topic) => covered.has(topic.id))) return false;
  const decks = overview.choices.filter((choice) => covered.has(choice.id));
  return decks.some((deck) => deck.hasCards) && !decks.some((deck) => deck.paused) && !hasUnstartedCards(overview);
}

/** Uses that day's own count, because `nearest.newCards` can include later exams. On exam day, none can start in time. */
function hasUnstartedCards({ nearest, nextStartDay }: ExamOverview) {
  return nextStartDay !== null && nextStartDay.date === nearest?.date && nextStartDay.newCards.waiting > 0;
}

export function newExamDraft(id: string, choices: readonly ExamChoice[]): ExamDraft {
  const active = choices.filter((choice) => !choice.paused);
  return { id, name: '', date: '', type: null, covers: active.length === 1 ? [active[0].id] : [] };
}

export function canUseExamDate(date: string, { today, latestDate }: ExamOverview, savedDate?: string) {
  return date === savedDate || (date >= today && date <= latestDate);
}

export function isSameExam(draft: ExamDraft, saved: Exam) {
  return (
    draft.name.trim() === saved.name &&
    draft.date === saved.date &&
    draft.type === saved.type &&
    draft.covers.length === saved.covers.length &&
    draft.covers.every((id) => saved.covers.includes(id))
  );
}

/** Null when no test is coming that a new card can still start before. */
export function nearestExamDay(overview: ExamOverview | undefined): NearestExamDay | null {
  const next = overview?.nextStartDay;
  const day = next ? overview.exams.filter((exam) => exam.date === next.date) : [];
  if (!next || day.length === 0) return null;
  const exams = day.filter((exam) => exam.type === 'EXAM').length;
  return {
    date: next.date,
    daysLeft: day[0].daysLeft,
    exams,
    quizzes: day.length - exams,
    waiting: next.newCards.waiting,
    startable: next.newCards.startable,
  };
}
