import { createContext, use } from 'react';
import type { NearestExamDay } from './nearestExamDay';

export const NearestExamDayContext = createContext<NearestExamDay | null>(null);

export function useNearestExamDay() {
  return use(NearestExamDayContext);
}
