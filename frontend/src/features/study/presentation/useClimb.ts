import { useLayoutEffect, useMemo, useState, type RefObject } from 'react';
import { useMediaQuery } from '../../../shared/ui/useMediaQuery';
import { watchSizes } from '../../../shared/ui/watchSizes';
import { climbRanges, isStartingClimb, readClimb, type ClimbHistory, type ClimbRange } from '../application/climb';
import { mostBars, rowSpace, type RowSpace } from './climbRowGeometry';

const TALL_WINDOW = '(min-height: 56rem)';

/** `chosen` is null while the card shows where the learner is now. */
export function useClimb(history: ClimbHistory, space: RowSpace) {
  const [pickedRange, setPickedRange] = useState<ClimbRange>('all');
  const ranges = useMemo(() => climbRanges(history.memory), [history]);
  // A start date, so the same bar stays chosen when fresh counts arrive.
  const [chosenStart, setChosenStart] = useState<string | null>(null);
  const most = mostBars(space, { isStarting: isStartingClimb(history), started: history.memory.today.started });
  const climb = useMemo(() => readClimb(history, most, pickedRange), [history, most, pickedRange]);
  const index = climb.bars.findIndex(({ start }) => start === chosenStart);
  const latest = climb.bars.length - 1;
  const chosen = index < 0 || index === latest ? null : index;
  /** The latest bar is where the learner is now, so choosing it goes back. */
  const choose = (wanted: number | null) =>
    setChosenStart(wanted === null || wanted >= latest ? null : climb.bars[Math.max(0, wanted)].start);
  const pickRange = (picked: ClimbRange) => {
    setPickedRange(picked);
    setChosenStart(null);
  };
  return { climb, chosen, choose, ranges, pickRange };
}

function measuredCard(element: Element | null) {
  if (!element?.clientWidth) return null;
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return { width: element.clientWidth, rem };
}

export function useRowSpace(card: RefObject<HTMLElement | null>): RowSpace | null {
  const isInTallWindow = useMediaQuery(TALL_WINDOW);
  // Every page has the width of the one it replaces, so the card starts whole. Measuring the new page first would make
  // the browser style and lay it out twice, which froze the tap on Today's link.
  const [size, setSize] = useState(() => measuredCard(document.querySelector('.workspace-page')));
  useLayoutEffect(() => {
    const element = card.current;
    if (!element) return;
    const measure = () =>
      setSize((current) => {
        const next = measuredCard(element);
        return next?.width === current?.width && next?.rem === current?.rem ? current : next;
      });
    if (!size) measure();
    return watchSizes([element], measure);
  }, [card, size]);
  return size && rowSpace(size, isInTallWindow);
}
