import { lastWriteTime } from '../../../shared/http/lastWrite';
import { LAST_TODAY_KEY } from '../../../shared/navigation/signedInHint';
import { studyDayAt } from '../../../shared/product/studyRules';
import type { ExamOverview } from '../application/exams';
import type { StudyDay, StudyQueue } from '../application/reviews';
import { pausedReview } from './pausedReview';

const DAY_MS = 86_400_000;

type SavedToday = Readonly<{
  /** Raise it with every change to this shape. An app update or a rollback can find what another version saved. */
  version: 1;
  username: string;
  queue: StudyQueue;
  pausedTopic: string | null;
  readAt: number;
  exams: Readonly<{ overview: ExamOverview; readAt: number }> | null;
}>;

export type LastToday = Readonly<{
  queue: StudyQueue;
  exams: ExamOverview | undefined;
  /** False on a later day or after any change. The exams' dates still hold, but not what they ask or count. */
  examsAreCurrent: boolean;
  /** False only after a change. Which decks exist, are paused or have cards doesn't depend on the day. */
  deckListIsCurrent: boolean;
  /** False on a new study day or after any change. The day, the path and the exam still hold, but no topic or count. */
  hasCounts: boolean;
  readAt: number;
}>;

export function lastToday(username: string, now = Date.now()): LastToday | null {
  const saved = savedToday(username);
  if (!saved) return null;
  const { queue, exams, readAt } = saved;
  const today = studyDayAt(now);
  const days = daysBetween(studyDayOf(saved), today);
  const examDays = exams ? daysBetween(exams.overview.today, today) : 0;
  if (days < 0 || examDays < 0) return null;
  const changedAt = lastWriteTime();
  const paused = pausedReview(username);
  const countsTheSamePause = paused === null || paused === saved.pausedTopic;
  const deckListIsCurrent = exams !== null && exams.readAt >= changedAt;
  const isEmpty = queue.totalCards === 0;
  const hasCounts = (days === 0 || isEmpty) && readAt >= changedAt && countsTheSamePause;
  // The message about having no cards is most of an empty Today, and it can be wrong now.
  if (isEmpty && !hasCounts) return null;
  return {
    queue: queueAfter(queue, days),
    exams: exams ? examsAfter(exams.overview, examDays) : undefined,
    examsAreCurrent: deckListIsCurrent && examDays === 0,
    deckListIsCurrent,
    hasCounts,
    readAt,
  };
}

export function rememberTodayQueue(username: string, queue: StudyQueue, pausedTopic: string | null, readAt: number) {
  // An older deck list would explain a new empty queue wrongly, such as after a pause on another device.
  const exams = queue.totalCards === 0 ? null : (savedToday(username)?.exams ?? null);
  save({ version: 1, username, queue, pausedTopic, readAt, exams });
}

export function rememberTodayExams(username: string, overview: ExamOverview, readAt: number) {
  const saved = savedToday(username);
  if (saved) save({ ...saved, exams: { overview, readAt } });
}

/** The day was won, so the next open can say so before the server does. */
export function markStudiedToday(username: string) {
  const saved = savedToday(username);
  if (!saved) return;
  const today = studyDayAt(Date.now());
  const queue = queueAfter(saved.queue, daysBetween(studyDayOf(saved), today));
  const studyDays = queue.studyDays?.map((day) => (day.date === today ? { ...day, studied: true } : day));
  save({ ...saved, queue: { ...queue, studyDays } });
}

function savedToday(username: string): SavedToday | null {
  try {
    const saved = JSON.parse(localStorage.getItem(LAST_TODAY_KEY) ?? 'null') as SavedToday | null;
    return saved?.version === 1 && saved.username === username ? saved : null;
  } catch {
    return null;
  }
}

function save(today: SavedToday) {
  try {
    localStorage.setItem(LAST_TODAY_KEY, JSON.stringify(today));
  } catch {
    forgetOlderToday();
  }
}

/** A full browser storage refuses the newer Today, and the one before it would then come back as the last. */
function forgetOlderToday() {
  try {
    localStorage.removeItem(LAST_TODAY_KEY);
  } catch {
    // With storage blocked, nothing was saved either.
  }
}

/** The server's own day, because an answer sent before midnight can arrive after it. */
function studyDayOf({ queue, readAt }: SavedToday) {
  return queue.studyDays?.at(-1)?.date ?? studyDayAt(readAt);
}

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

function dayAfter(date: string, days: number) {
  return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
}

function queueAfter(queue: StudyQueue, days: number): StudyQueue {
  const { studyDays = [], studyDay } = queue;
  const last = studyDays.at(-1);
  if (!last || days <= 0) return queue;
  const since: StudyDay[] = [];
  for (let ago = Math.min(days, studyDays.length) - 1; ago >= 0; ago--) {
    since.push({ date: dayAfter(last.date, days - ago), studied: false });
  }
  return {
    ...queue,
    studyDay: studyDay != null && last.studied ? studyDay + 1 : studyDay,
    studyDays: [...studyDays, ...since].slice(-studyDays.length),
  };
}

function examsAfter(overview: ExamOverview, days: number): ExamOverview {
  if (days === 0) return overview;
  return {
    ...overview,
    today: dayAfter(overview.today, days),
    exams: overview.exams.map((exam) => ({ ...exam, daysLeft: exam.daysLeft - days })),
    nearest: null,
    nextStartDay: null,
  };
}
