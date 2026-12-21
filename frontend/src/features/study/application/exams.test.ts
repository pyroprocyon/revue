import { describe, expect, it } from 'vitest';
import {
  asksAgain,
  decksToPause,
  draftOf,
  examToPauseFor,
  nearestExamDay,
  readScore,
  todayExamPrompt,
  type Exam,
  type ExamOverview,
  type ExamResult,
} from './exams';

const exam = (name: string, date: string, daysLeft: number, type: Exam['type']): Exam => ({
  id: name,
  name,
  date,
  daysLeft,
  type,
  covers: ['deck-1'],
});

const overview: ExamOverview = {
  today: '2026-12-17',
  latestDate: '2027-12-17',
  exams: [
    exam('Physics quiz', '2026-12-15', -2, 'QUIZ'),
    exam('Biology midterm', '2026-12-18', 1, 'EXAM'),
    exam('Chemistry quiz', '2026-12-18', 1, 'QUIZ'),
    exam('Statistics quiz', '2026-12-18', 1, 'QUIZ'),
    exam('History exam', '2026-12-21', 4, 'EXAM'),
  ],
  choices: [],
  nearest: { date: '2026-12-18', newCards: { waiting: 40, startable: 30, dailyLimit: 10 }, studyDone: null },
  nextStartDay: { date: '2026-12-18', newCards: { waiting: 25, startable: 10, dailyLimit: 10 } },
};

describe('the nearest exam day for other screens', () => {
  it('counts the tests of the next day a new card can start before, with that day’s own new cards', () => {
    expect(nearestExamDay(overview)).toEqual({
      date: '2026-12-18',
      daysLeft: 1,
      exams: 1,
      quizzes: 2,
      waiting: 25,
      startable: 10,
    });
  });

  it('moves to the next test day on exam day', () => {
    const examDay = {
      ...overview,
      today: '2026-12-18',
      exams: overview.exams.map((saved) => ({ ...saved, daysLeft: saved.daysLeft - 1 })),
      nearest: { date: '2026-12-18', newCards: null, studyDone: null },
      nextStartDay: { date: '2026-12-21', newCards: { waiting: 12, startable: 20, dailyLimit: 10 } },
    };
    expect(nearestExamDay(examDay)).toEqual({
      date: '2026-12-21',
      daysLeft: 3,
      exams: 1,
      quizzes: 0,
      waiting: 12,
      startable: 20,
    });
  });

  it('is missing before the exams load and when no test is left to start cards for', () => {
    expect(nearestExamDay(undefined)).toBeNull();
    expect(nearestExamDay({ ...overview, exams: [overview.exams[0]], nearest: null, nextStartDay: null })).toBeNull();
  });
});

describe('what Today asks after an exam', () => {
  const today = '2026-12-17';
  const result = (more: Partial<ExamResult> = {}): ExamResult => ({
    feel: 'WELL',
    score: null,
    total: null,
    scoreKind: null,
    savedOn: '2026-12-16',
    studyDays: null,
    ...more,
  });
  const scored = { score: 42, total: 50, scoreKind: 'POINTS' } as const;
  const past = (daysAgo: number, more: Partial<Exam> = {}, name = 'Biology midterm'): Exam => ({
    ...exam(name, new Date(Date.parse(today) - daysAgo * 86_400_000).toISOString().slice(0, 10), -daysAgo, 'EXAM'),
    result: null,
    askAfter: null,
    ...more,
  });
  const ahead = exam('Science exam', '2026-12-18', 1, 'EXAM');
  const ask = (exams: Exam[], answered?: string, saving = false) =>
    todayExamPrompt({ ...overview, exams }, answered ? { id: answered, saving } : undefined);

  it.each([
    [0, undefined, undefined],
    [1, 'took', undefined],
    [2, 'took', undefined],
    [3, 'took', 'scoreOut'],
    [7, 'took', 'scoreOut'],
    [8, undefined, undefined],
  ])('%i days after it, asks %s without an answer and %s without a score', (daysAgo, unanswered, withoutScore) => {
    for (const later of [[], [ahead]]) {
      expect(ask([past(daysAgo), ...later])?.kind).toBe(unanswered);
      expect(ask([past(daysAgo, { result: result() }), ...later])?.kind).toBe(withoutScore);
    }
  });

  it('asks about the earliest exam first, and for a score only once every exam has an answer', () => {
    const waiting = [past(5, { result: result() }, 'Chemistry'), past(2, {}, 'English'), past(1, {}, 'Filipino')];
    expect(ask(waiting)).toMatchObject({ kind: 'took', exam: { name: 'English' }, testsToAnswer: 2 });
    expect(ask([waiting[0]])).toMatchObject({ kind: 'scoreOut', exam: { name: 'Chemistry' } });
  });

  it('stays quiet until the day it was put off to, after a score, and for a server without results', () => {
    expect(ask([past(3, { askAfter: '2026-12-18' })])).toBeNull();
    expect(ask([past(3, { askAfter: today })])?.kind).toBe('took');
    expect(ask([past(3, { result: result(), askAfter: '2026-12-18' })])).toBeNull();
    expect(ask([past(3, { result: result(scored) })])).toBeNull();
    expect(ask([past(3, { result: undefined, askAfter: undefined })])).toBeNull();
  });

  it('keeps the exam just answered until it has a score, then names the next one', () => {
    const answered = past(2, { result: result({ savedOn: today }) });
    const english = past(1, {}, 'English');
    expect(ask([answered, english], answered.id)).toMatchObject({
      kind: 'answered',
      exam: { name: 'Biology midterm' },
      testsToAnswer: 1,
      next: { name: 'English' },
    });
    expect(ask([answered, english])?.exam.name).toBe('English');
    expect(ask([answered, ahead], answered.id)).toMatchObject({ kind: 'answered', next: null });
    const withScore = { ...answered, result: result({ savedOn: today, ...scored }) };
    expect(ask([withScore, english], answered.id)?.exam.name).toBe('English');
    const removed = { ...answered, result: null, askAfter: '2026-12-23' };
    expect(ask([removed], answered.id)).toBeNull();
    expect(ask([removed], answered.id, true)?.kind).toBe('answered');
    expect(ask([{ ...ahead, id: answered.id, result: null }], answered.id, true)).toBeNull();
  });

  it('offers the score of an earlier exam next when every other exam has an answer', () => {
    const answered = past(1, { result: result({ savedOn: today }) });
    const chemistry = past(4, { result: result() }, 'Chemistry');
    expect(ask([chemistry, answered], answered.id)).toMatchObject({ testsToAnswer: 0, next: { name: 'Chemistry' } });
  });

  it('shows the latest exam answered today only while no exam is ahead', () => {
    const saved = result({ savedOn: today, ...scored });
    const exams = [past(5, { result: saved }, 'Chemistry'), past(2, { result: saved }, 'English')];
    expect(ask(exams)).toMatchObject({ kind: 'savedToday', exam: { name: 'English' } });
    expect(ask([...exams, ahead])).toBeNull();
    expect(ask([past(30, { result: saved })])).toBeNull();
  });

  it.each([
    [3, '2026-12-19', true],
    [5, '2026-12-19', true],
    [6, '2026-12-19', false],
    [3, null, true],
  ])('knows whether a score put off %i days after the exam is asked for again', (daysAgo, askAfter, again) => {
    expect(asksAgain(past(daysAgo, { askAfter }), today)).toBe(again);
  });

  it('keeps the result out of what the form saves', () => {
    expect(Object.keys(draftOf(past(1, { result: result() }))).sort()).toEqual([
      'covers',
      'date',
      'id',
      'name',
      'type',
    ]);
  });
});

describe('a typed score', () => {
  const decimals = 'Enter a number, with up to two decimals.';
  const total = 'Enter a total from 0.01 to 9999.99.';

  it.each([
    ['0', '50'],
    ['50', '50'],
    [' 42.5 ', '50'],
    ['.5', '1'],
    ['9999.99', '9999.99'],
  ])('reads %s of %s', (score, of) => {
    expect(readScore('POINTS', { score, total: of })).toEqual({
      score: Number(score),
      total: Number(of),
      scoreKind: 'POINTS',
    });
  });

  it.each([
    ['51', '50', 'score', 'Enter a score that isn’t above the total.'],
    ['-1', '50', 'score', decimals],
    ['42.555', '50', 'score', decimals],
    ['1e2', '500', 'score', decimals],
    ['42', 'fifty', 'total', decimals],
    ['0', '0', 'total', total],
    ['1', '10000', 'total', total],
  ])('refuses %s of %s', (score, of, field, message) => {
    expect(readScore('POINTS', { score, total: of })).toEqual({ field, message });
  });

  it('reads a percent as out of 100', () => {
    expect(readScore('PERCENT', { score: '84', total: '' })).toEqual({ score: 84, total: 100, scoreKind: 'PERCENT' });
    expect(readScore('PERCENT', { score: '100.01', total: '' })).toEqual({
      field: 'score',
      message: 'Enter a percent from 0 to 100.',
    });
  });
});

describe('the decks to pause after an exam', () => {
  const deck = (id: string, more = {}) => ({
    id,
    title: id,
    savedReviewer: false,
    paused: false,
    hasCards: true,
    ...more,
  });
  const result: ExamResult = {
    feel: 'WELL',
    score: null,
    total: null,
    scoreKind: null,
    savedOn: '2026-12-16',
    studyDays: null,
  };
  const past = (name: string, daysLeft: number, more: Partial<Exam> = {}): Exam => ({
    ...exam(name, `2026-12-${17 + daysLeft}`, daysLeft, 'EXAM'),
    result,
    askAfter: '2026-12-30',
    pauseAnswered: false,
    ...more,
  });
  const withExams = (...exams: Exam[]): ExamOverview => ({ ...overview, exams, choices: [deck('deck-1')] });
  const asksFor = (...exams: Exam[]) => {
    const saved = withExams(...exams);
    return examToPauseFor(saved, todayExamPrompt(saved))?.name;
  };

  it('leaves out paused, empty and deleted decks, and the ones a later quiz or exam covers', () => {
    const midterm = past('Midterm', -1, { covers: ['deck-1', 'deck-2', 'deck-3', 'deck-4', 'deck-5', 'deleted'] });
    const quiz = { ...exam('Quiz', '2026-12-17', 0, 'QUIZ'), covers: ['deck-2'] };
    const finals = { ...exam('Finals', '2026-12-30', 13, 'EXAM'), covers: ['deck-3', 'deck-6'] };
    const unrelated = { ...exam('Other', '2026-12-30', 13, 'EXAM'), covers: ['deck-4', 'deck-6'] };
    const choices = [
      deck('deck-1'),
      deck('deck-2'),
      deck('deck-3'),
      deck('deck-4', { paused: true }),
      deck('deck-5', { hasCards: false }),
      deck('deck-6'),
    ];
    const { offered, staying, stayingFor } = decksToPause(
      { ...overview, exams: [midterm, quiz, finals, unrelated], choices },
      midterm,
    );
    expect(offered.map(({ id }) => id)).toEqual(['deck-1']);
    expect(staying.map(({ id }) => id)).toEqual(['deck-2', 'deck-3']);
    expect(stayingFor.map(({ name }) => name)).toEqual(['Quiz', 'Finals']);
  });

  it('asks about an answered exam for seven days, the oldest one first', () => {
    expect(asksFor(past('Older', -7), past('Newer', -1))).toBe('Older');
    expect(asksFor(past('Too old', -8))).toBeUndefined();
    expect(asksFor(past('Quiz', -1, { type: 'QUIZ' }))).toBeUndefined();
    expect(asksFor(past('Answered', -1, { pauseAnswered: true }))).toBeUndefined();
    expect(asksFor(past('Old server', -1, { pauseAnswered: undefined }))).toBeUndefined();
    expect(asksFor(past('Still needed', -1), exam('Finals', '2026-12-30', 13, 'EXAM'))).toBeUndefined();
  });

  it('waits until no other past test has a question', () => {
    expect(asksFor(past('Midterm', -2), past('No result', -1, { result: null, askAfter: null }))).toBeUndefined();
    expect(asksFor(past('Score out', -4, { askAfter: null }))).toBeUndefined();
    const oneLeft = withExams(past('No result', -2, { result: null, askAfter: null }), past('Just answered', -1));
    const prompt = todayExamPrompt(oneLeft, { id: 'Just answered', saving: false });
    expect(examToPauseFor(oneLeft, prompt)).toBeNull();
  });

  it('leaves out an exam whose question was hidden without an answer', () => {
    expect(asksFor(past('Hidden', -1, { result: null }))).toBeUndefined();
  });

  it('asks about the exam just answered first, once its answer is saved', () => {
    const saved = withExams(past('Older', -3), past('Newer', -1));
    const after = (saving: boolean) => examToPauseFor(saved, todayExamPrompt(saved, { id: 'Newer', saving }))?.name;
    expect(after(false)).toBe('Newer');
    const unsaved = withExams(past('Newer', -1, { result: null }));
    expect(examToPauseFor(unsaved, todayExamPrompt(unsaved, { id: 'Newer', saving: true }))).toBeNull();
  });
});
