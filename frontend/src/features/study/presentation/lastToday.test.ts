import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExamOverview } from '../application/exams';
import type { StudyQueue } from '../application/reviews';
import { noteWrite } from '../../../shared/http/lastWrite';
import { LAST_TODAY_KEY, rememberLastLearner, saveSignedInHint } from '../../../shared/navigation/signedInHint';
import { lastToday, markStudiedToday, rememberTodayExams, rememberTodayQueue } from './lastToday';
import { rememberReview } from './pausedReview';

const evening = Date.parse('2026-12-29T20:15:00+08:00');
const nextMorning = Date.parse('2026-12-30T07:00:00+08:00');

const queue: StudyQueue = {
  totalCards: 90,
  availableCards: 90,
  dueCards: 25,
  newCards: 0,
  nextReviewDate: null,
  cards: [],
  topics: [{ id: 'deck-1', title: 'Cell Biology', dueCards: 25 }],
  studyDays: [
    { date: '2026-12-27', studied: true },
    { date: '2026-12-28', studied: false },
    { date: '2026-12-29', studied: true },
  ],
  studyDay: 5,
};

const exams: ExamOverview = {
  today: '2026-12-29',
  latestDate: '2027-12-29',
  exams: [{ id: 'midterm', name: 'Midterm', date: '2027-01-03', type: 'EXAM', daysLeft: 5, covers: ['deck-1'] }],
  choices: [],
  nearest: { date: '2027-01-03', newCards: null, studyDone: { cards: 40, days: 3 } },
  nextStartDay: null,
};

beforeEach(() => {
  localStorage.clear();
  saveSignedInHint(true);
  rememberLastLearner('ana');
  vi.useFakeTimers({ now: evening, toFake: ['Date'] });
});

function rememberToday(pausedTopic: string | null = null, shown = queue) {
  rememberTodayQueue('ana', shown, pausedTopic, evening);
  rememberTodayExams('ana', exams, evening);
}

describe('the last Today', () => {
  it('comes back whole on the same study day', () => {
    rememberToday();
    expect(lastToday('ana')).toEqual({
      queue,
      exams,
      examsAreCurrent: true,
      deckListIsCurrent: true,
      hasCounts: true,
      readAt: evening,
    });
  });

  it('moves the day, the path and the exam to the next study day, without yesterday’s counts', () => {
    rememberToday();
    const last = lastToday('ana', nextMorning);
    expect(last).toMatchObject({ hasCounts: false, examsAreCurrent: false, deckListIsCurrent: true });
    expect(last?.queue.studyDay).toBe(6);
    expect(last?.queue.studyDays).toEqual([
      { date: '2026-12-28', studied: false },
      { date: '2026-12-29', studied: true },
      { date: '2026-12-30', studied: false },
    ]);
    expect(last?.exams).toMatchObject({ today: '2026-12-30', nearest: null, exams: [{ daysLeft: 4 }] });
  });

  it('keeps the study day’s number when the last day had no review', () => {
    const quiet = { ...queue, studyDays: [{ date: '2026-12-29', studied: false }] };
    rememberToday(null, quiet);
    expect(lastToday('ana', nextMorning)?.queue.studyDay).toBe(5);
  });

  it('fills a long absence with days without a review', () => {
    rememberToday();
    const last = lastToday('ana', Date.parse('2027-03-01T08:00:00+08:00'));
    expect(last?.queue.studyDays).toEqual([
      { date: '2027-02-27', studied: false },
      { date: '2027-02-28', studied: false },
      { date: '2027-03-01', studied: false },
    ]);
  });

  it('stays valid on a new day for a learner without cards, who has nothing to count', () => {
    rememberToday(null, { ...queue, totalCards: 0 });
    expect(lastToday('ana', nextMorning)?.hasCounts).toBe(true);
  });

  it('drops its counts after a change, until newer answers are saved', () => {
    rememberToday();
    vi.setSystemTime(evening + 60_000);
    noteWrite();
    expect(lastToday('ana')).toMatchObject({ hasCounts: false, examsAreCurrent: false, deckListIsCurrent: false });
    rememberTodayQueue('ana', queue, null, Date.now());
    expect(lastToday('ana')).toMatchObject({ hasCounts: true, examsAreCurrent: false });
    rememberTodayExams('ana', exams, Date.now());
    expect(lastToday('ana')).toMatchObject({ hasCounts: true, examsAreCurrent: true });
  });

  it('forgets an older deck list when the queue becomes empty', () => {
    rememberToday();
    rememberTodayQueue('ana', { ...queue, totalCards: 0 }, null, evening);
    expect(lastToday('ana')).toMatchObject({ exams: undefined, deckListIsCurrent: false });
    rememberTodayExams('ana', exams, evening);
    expect(lastToday('ana')).toMatchObject({ exams, deckListIsCurrent: true });
  });

  it('stops calling Today empty after a change, such as a first deck', () => {
    rememberToday(null, { ...queue, totalCards: 0 });
    vi.setSystemTime(evening + 60_000);
    noteWrite();
    expect(lastToday('ana')).toBeNull();
  });

  it('marks today as studied, also over a Today saved the day before', () => {
    rememberToday();
    vi.setSystemTime(nextMorning);
    markStudiedToday('ana');
    expect(lastToday('ana')?.queue).toMatchObject({ studyDay: 6 });
    expect(lastToday('ana')?.queue.studyDays?.at(-1)).toEqual({ date: '2026-12-30', studied: true });
  });

  it('treats an answer from before midnight that arrived after it as yesterday’s', () => {
    rememberTodayQueue('ana', queue, null, Date.parse('2026-12-30T00:00:01+08:00'));
    expect(lastToday('ana', nextMorning)?.hasCounts).toBe(false);
  });

  it.each(['{', '{"username":"ana"}', '{"version":0,"username":"ana","queue":{}}'])(
    'ignores what another version saved: %s',
    (saved) => {
      localStorage.setItem(LAST_TODAY_KEY, saved);
      expect(lastToday('ana')).toBeNull();
    },
  );

  it('drops its counts when the learner paused another review since', () => {
    rememberToday();
    rememberReview('ana', 'deck-2');
    expect(lastToday('ana')?.hasCounts).toBe(false);
    rememberToday('deck-2');
    expect(lastToday('ana')?.hasCounts).toBe(true);
  });

  it('shows nothing when the device’s clock is behind the saved day', () => {
    rememberToday();
    expect(lastToday('ana', Date.parse('2026-12-28T12:00:00+08:00'))).toBeNull();
  });

  it('is kept for one learner only', () => {
    rememberToday();
    expect(lastToday('ben')).toBeNull();
    rememberLastLearner('ana');
    expect(lastToday('ana')).not.toBeNull();
    rememberLastLearner('ben');
    expect(lastToday('ana')).toBeNull();
  });

  it('goes with the sign-in', () => {
    rememberToday();
    saveSignedInHint(false);
    expect(lastToday('ana')).toBeNull();
  });

  it('forgets an older Today when the browser’s storage is full', () => {
    rememberToday();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    rememberTodayQueue('ana', { ...queue, dueCards: 3 }, null, evening);
    expect(lastToday('ana')).toBeNull();
  });
});
