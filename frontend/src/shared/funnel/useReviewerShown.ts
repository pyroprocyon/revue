import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { noteReviewerShown } from './stepCounts';

export function useReviewerShown(setKey: string) {
  const { pathname } = useLocation();
  useEffect(() => noteReviewerShown(setKey, pathname), [setKey, pathname]);
}
