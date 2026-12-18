import { describe, expect, it } from 'vitest';
import { nearestExamDay, type Exam, type ExamOverview } from './exams';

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
