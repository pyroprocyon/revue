import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { watchSizes } from '../../../shared/ui/watchSizes';
import { isFreshClimb, readClimb, type ClimbHistory } from '../application/climb';
import { mostSteps, type RowSpace } from './climbRowGeometry';

/** `chosen` is null while the card shows where the learner is now. */
export function useClimb(history: ClimbHistory, space: RowSpace) {
  // A start date, so the same card stays chosen when fresh counts arrive.
  const [chosenStart, setChosenStart] = useState<string | null>(null);
  const most = mostSteps(space, isFreshClimb(history));
  const climb = useMemo(() => readClimb(history, most), [history, most]);
  const index = climb.steps.findIndex(({ start }) => start === chosenStart);
  const chosen = index < 0 ? null : index;
  /** Past the last step is where the learner is now. */
  const choose = (wanted: number | null) =>
    setChosenStart(wanted === null ? null : (climb.steps[Math.max(0, wanted)]?.start ?? null));
  return { climb, chosen, choose };
}

function rowSpace(element: Element | null): RowSpace | null {
  if (!element?.clientWidth) return null;
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return { width: element.clientWidth, rem };
}

export function useRowSpace(card: RefObject<HTMLElement | null>) {
  // Every page has the width of the one it replaces, so the card starts whole. Measuring the new page first would make
  // the browser style and lay it out twice, which froze the tap on Today's link.
  const [space, setSpace] = useState(() => rowSpace(document.querySelector('.workspace-page')));
  useLayoutEffect(() => {
    const element = card.current;
    if (!element) return;
    const measure = () =>
      setSpace((current) => {
        const next = rowSpace(element);
        return next?.width === current?.width && next?.rem === current?.rem ? current : next;
      });
    if (!space) measure();
    return watchSizes([element], measure);
  }, [card, space]);
  return space;
}

type WayBack = Readonly<{ onEscape: () => void; onTapOutside: () => void }>;

/**
 * Escape inside, or a tap outside, but not the start of a scroll. A link or a button outside keeps its own meaning.
 */
export function useWayBack(enabled: boolean, container: RefObject<HTMLElement | null>, wayBack: WayBack) {
  const latest = useRef(wayBack);
  useEffect(() => {
    latest.current = wayBack;
  });
  useEffect(() => {
    if (!enabled) return;
    const inside = container.current;
    const pressed = ({ key }: KeyboardEvent) => {
      if (key === 'Escape') latest.current.onEscape();
    };
    const tapped = ({ target }: PointerEvent) => {
      if (!(target instanceof Element) || container.current?.contains(target) || target.closest('a, button')) return;
      latest.current.onTapOutside();
    };
    document.addEventListener('pointerup', tapped);
    inside?.addEventListener('keydown', pressed);
    return () => {
      document.removeEventListener('pointerup', tapped);
      inside?.removeEventListener('keydown', pressed);
    };
  }, [enabled, container]);
}
