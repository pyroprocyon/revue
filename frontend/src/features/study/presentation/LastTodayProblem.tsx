import { createContext, useContext } from 'react';
import { clockTime, localTime } from '../../../shared/localTime';
import { InlineRetryPanel } from '../../../shared/ui/InlineRetryPanel';

/** Why the page still shows the last Today: this visit's check or read failed. */
export type LastTodayProblem = Readonly<{ readAt: number; onRetry: () => void }>;

export const LastTodayProblemContext = createContext<LastTodayProblem | null>(null);

export function lastTodayText({ readAt }: LastTodayProblem) {
  const read = new Date(readAt);
  const isFromToday = read.toDateString() === new Date().toDateString();
  const day = isFromToday ? '' : `${localTime(read, { month: 'short', day: 'numeric' })}, `;
  return `Couldn’t connect. This is Today from ${day}${clockTime(read)}.`;
}

export function LastTodayRetry() {
  const problem = useContext(LastTodayProblemContext);
  if (!problem) return null;
  return <InlineRetryPanel className="max-w-none!" message={lastTodayText(problem)} onRetry={problem.onRetry} />;
}
