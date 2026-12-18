/**
 * The nearest quiz or exam day, for screens outside Today. `waiting` counts new cards in what that day's tests cover,
 * and `startable` how many new cards the daily limit lets start before that day, across every deck.
 */
export type NearestExamDay = {
  date: string;
  daysLeft: number;
  exams: number;
  quizzes: number;
  waiting: number;
  startable: number;
};
