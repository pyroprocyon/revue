import { useFitsWidth } from '../../../shared/ui/useFitsWidth';

const TWO_PANE_MIN_WIDTH_REM = 38;

export function useTwoPanes() {
  return useFitsWidth(TWO_PANE_MIN_WIDTH_REM);
}
