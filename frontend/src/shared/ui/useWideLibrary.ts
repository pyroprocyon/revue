import { useMediaQuery } from './useMediaQuery';

export function useWideLibrary() {
  return useMediaQuery('(min-width: 40rem)');
}
