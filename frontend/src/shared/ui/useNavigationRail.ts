import { useMediaQuery } from './useMediaQuery';

export function useNavigationRail() {
  return useMediaQuery('(width >= 64rem)');
}
