import { useMemo, type ReactNode } from 'react';
import { useOutletContext } from 'react-router';
import { NearestExamDayContext } from '../../../shared/product/nearestExamDayContext';
import { nearestExamDay } from '../application/exams';
import { useExams } from './ExamProvider';

/** Lends the nearest exam day to Library screens. A failed read leaves it out, as it does on Today. */
export function NearestExamDayFacts({ children }: Readonly<{ children: ReactNode }>) {
  const { username } = useOutletContext<{ username: string }>();
  const { data } = useExams(username);
  const day = useMemo(() => nearestExamDay(data), [data]);
  return <NearestExamDayContext value={day}>{children}</NearestExamDayContext>;
}
