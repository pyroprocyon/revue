import type { NearestExamDay } from '../../../shared/product/nearestExamDay';
import type { ExamAces } from './examAces';
import type { NewTopic, ReviewTopic } from './reviews';

export const EXAM_NAME_MAX_LENGTH = 60;
const QUEUE_EXAM_WINDOW_DAYS = 14;
const DAY_MS = 86_400_000;

export type ExamType = 'QUIZ' | 'EXAM';

export type ExamFeel = 'BADLY' | 'NOT_WELL' | 'WELL' | 'VERY_WELL';
export type ScoreKind = 'POINTS' | 'PERCENT';
/** A percent has a total of 100. */
export type ExamScore = { score: number; total: number; scoreKind: ScoreKind };

/** `savedOn` is the Manila day the answer last changed. `studyDays` is present only on that day. */
export type ExamResult = {
  feel: ExamFeel;
  score: number | null;
  total: number | null;
  scoreKind: ScoreKind | null;
  savedOn: string;
  studyDays: number | null;
};

/**
 * `covers` holds topic IDs, such as deck-4 or set-2. `daysLeft` counts Manila days and is negative after the exam.
 * A server from before results leaves out `result` and `askAfter`. `askAfter` is the first day Today may ask again.
 * `pauseAnswered` is true once the learner chose which decks to pause, or kept them all. A server from before that
 * question leaves it out.
 */
export type Exam = {
  id: string;
  name: string;
  date: string;
  type: ExamType;
  daysLeft: number;
  covers: readonly string[];
  result?: ExamResult | null;
  askAfter?: string | null;
  pauseAnswered?: boolean;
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
  /** The date came with a classmate's deck. */
  dateFromLink?: true;
};

/** What isn't sent keeps its saved value. */
export type ExamResultDraft = { feel: ExamFeel } | ExamScore;

export interface ExamGateway {
  exams: (username: string, signal?: AbortSignal) => Promise<ExamOverview>;
  examAces: (username: string, id: string, signal?: AbortSignal) => Promise<ExamAces>;
  /** Saving the same draft again after a lost answer leaves one exam. */
  saveExam: (draft: ExamDraft) => Promise<ExamOverview>;
  removeExam: (id: string) => Promise<ExamOverview>;
  saveResult: (id: string, result: ExamResultDraft) => Promise<ExamOverview>;
  removeResult: (id: string) => Promise<ExamOverview>;
  askLater: (id: string) => Promise<ExamOverview>;
  /** Pauses these decks of a past exam, all or none. An empty list keeps every deck in Today. */
  pauseDecks: (id: string, decks: readonly string[]) => Promise<ExamOverview>;
}

export type ExamFailureReason =
  'INVALID_DATE' | 'INVALID_RESULT' | 'DECK_UNAVAILABLE' | 'EXAM_LIMIT' | 'EXAM_CHANGED' | 'unknown';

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

/**
 * The exam whose name the server gave this topic. Names can repeat. The server names only exams in the next two weeks.
 * It means the nearest one, except that new cards can't help today's exam, so for them it means a later one first.
 */
export function examOfTopic({ exams }: ExamOverview, topic: ReviewTopic | NewTopic) {
  const named = upcomingExams(exams).filter(
    (exam) => exam.name === topic.examName && exam.covers.includes(topic.id) && exam.daysLeft <= QUEUE_EXAM_WINDOW_DAYS,
  );
  const later = 'newCards' in topic ? named.find((exam) => exam.daysLeft > 0) : undefined;
  return later ?? named.at(0);
}

export function upcomingExams(exams: readonly Exam[]) {
  return exams.filter((exam) => exam.daysLeft >= 0);
}

/** Latest day first. Exams on one day keep the server's order. */
export function pastExams(exams: readonly Exam[]) {
  return exams.filter((exam) => exam.daysLeft < 0).sort((one, other) => other.daysLeft - one.daysLeft);
}

const LAST_DAY_THAT_ASKS = 7;
const FIRST_DAY_THAT_ASKS_FOR_THE_SCORE = 3;

export type TodayExamPrompt =
  | { kind: 'answered'; exam: Exam; testsToAnswer: number; next: Exam | null }
  | { kind: 'took'; exam: Exam; testsToAnswer: number }
  | { kind: 'scoreOut'; exam: Exam };

/** `saving` keeps the answered exam on Today while a newer read no longer asks about it. */
export function todayExamPrompt(
  overview: ExamOverview,
  justAnswered?: Readonly<{ id: string; saving: boolean }>,
): TodayExamPrompt | null {
  const recent = overview.exams.filter((exam) => exam.daysLeft < 0 && exam.daysLeft >= -LAST_DAY_THAT_ASKS);
  const asking = recent.filter((exam) => !exam.askAfter || exam.askAfter <= overview.today);
  const unanswered = asking.filter((exam) => exam.result === null);
  const withoutScore = asking.filter(
    (exam) =>
      exam.daysLeft <= -FIRST_DAY_THAT_ASKS_FOR_THE_SCORE && needsScore(exam) && exam.result.savedOn < overview.today,
  );

  const answered = pastExams(overview.exams).find((exam) => exam.id === justAnswered?.id);
  if (answered && (justAnswered?.saving || needsScore(answered))) {
    const others = unanswered.filter((exam) => exam !== answered);
    return {
      kind: 'answered',
      exam: answered,
      testsToAnswer: others.length + (answered.result ? 0 : 1),
      next: others.at(0) ?? withoutScore.find((exam) => exam !== answered) ?? null,
    };
  }
  if (unanswered.length > 0) return { kind: 'took', exam: unanswered[0], testsToAnswer: unanswered.length };
  return withoutScore.length > 0 ? { kind: 'scoreOut', exam: withoutScore[0] } : null;
}

/** A past exam's active decks. A later test keeps the decks it covers in Today, so those aren't offered. */
export function decksToPause({ exams, choices }: ExamOverview, exam: Exam) {
  const ahead = upcomingExams(exams);
  const active = choices.filter((choice) => exam.covers.includes(choice.id) && choice.hasCards && !choice.paused);
  const testsAhead = (deck: ExamChoice) => ahead.filter((test) => test.covers.includes(deck.id));
  const staying = active.filter((deck) => testsAhead(deck).length > 0);
  return {
    offered: active.filter((deck) => !staying.includes(deck)),
    staying,
    stayingFor: ahead.filter((test) => staying.some((deck) => test.covers.includes(deck.id))),
  };
}

/** Today asks one question at a time, so this one waits until every past test has its answer. */
export function examToPauseFor(overview: ExamOverview, prompt: TodayExamPrompt | null): Exam | null {
  if (prompt?.kind === 'took' || prompt?.kind === 'scoreOut') return null;
  if (prompt?.kind === 'answered' && (prompt.next || !prompt.exam.result)) return null;
  const asking = overview.exams.filter(
    (exam) =>
      exam.type === 'EXAM' &&
      exam.daysLeft < 0 &&
      exam.daysLeft >= -LAST_DAY_THAT_ASKS &&
      exam.result &&
      exam.pauseAnswered === false &&
      decksToPause(overview, exam).offered.length > 0,
  );
  return asking.find((exam) => exam === prompt?.exam) ?? asking.at(0) ?? null;
}

export function holdsAnswer(result: ExamResult | null | undefined, draft: ExamResultDraft) {
  if (!result) return false;
  if ('feel' in draft) return result.feel === draft.feel;
  return result.score === draft.score && result.total === draft.total && result.scoreKind === draft.scoreKind;
}

function needsScore(exam: Exam): exam is Exam & { result: ExamResult } {
  return exam.result?.score === null;
}

export function asksAgain({ daysLeft, askAfter }: Exam, today: string) {
  if (!askAfter) return true;
  const daysUntilAsked = Math.round((Date.parse(askAfter) - Date.parse(today)) / DAY_MS);
  return daysUntilAsked - daysLeft <= LAST_DAY_THAT_ASKS;
}

const SCORE_AMOUNT = /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/;
const LARGEST_TOTAL = 9999.99;

export type ScoreProblem = { field: 'score' | 'total'; message: string };

export function readScore(
  scoreKind: ScoreKind,
  typed: Readonly<{ score: string; total: string }>,
): ExamScore | ScoreProblem {
  const score = amount(typed.score);
  if (score === null) return { field: 'score', message: 'Enter a number, with up to two decimals.' };
  if (scoreKind === 'PERCENT') {
    if (score > 100) return { field: 'score', message: 'Enter a percent from 0 to 100.' };
    return { score, total: 100, scoreKind };
  }
  const total = amount(typed.total);
  if (total === null) return { field: 'total', message: 'Enter a number, with up to two decimals.' };
  if (total === 0 || total > LARGEST_TOTAL) {
    return { field: 'total', message: 'Enter a total from 0.01 to 9999.99.' };
  }
  if (score > total) return { field: 'score', message: 'Enter a score that isn’t above the total.' };
  return { score, total, scoreKind };
}

function amount(typed: string) {
  const text = typed.trim();
  return SCORE_AMOUNT.test(text) ? Number(text) : null;
}

/** Holds only what the form edits, so saving it can't send the exam's result. */
export function draftOf({ id, name, date, type, covers }: Exam): ExamDraft {
  return { id, name, date, type, covers };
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

export function hasPausedCards({ choices }: ExamOverview) {
  return choices.some((choice) => choice.paused && choice.hasCards);
}

const DECK_CHOICE = 'deck-';

export function onlyDeck({ choices }: ExamOverview) {
  const [choice, ...others] = choices;
  if (!choice || choice.savedReviewer || others.length > 0) return null;
  return { id: choice.id.slice(DECK_CHOICE.length), title: choice.title };
}

export function showsExams(overview: ExamOverview) {
  return overview.exams.length > 0 || canAddExam(overview);
}

export function cardsThatWontStart({ waiting, startable }: ExamNewCards) {
  return Math.max(0, waiting - startable);
}

/** The cards that won’t all start before a test day, or undefined when they fit. */
export function newCardsThatWontFit(overview: Pick<ExamOverview, 'nearest'> | undefined) {
  const newCards = overview?.nearest?.newCards;
  return newCards && cardsThatWontStart(newCards) > 0 ? newCards : undefined;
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
