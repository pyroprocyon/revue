import { useContext, useLayoutEffect, useRef } from 'react';
import { InteractionPausedContext } from '../../../shared/ui/FocusRequestContext';

const LEAST_ROOM_UNDER_TITLE_REM = 13;
const LEAST_GAP_UNDER_ANSWERS_PX = 8;
const AIM_AGAIN_MS = 500;
const FIT_MARKS = ['scrollsAsOne', 'answersFirst', 'contentAbove', 'contentBelow'] as const;

/**
 * Fits a past exam's sheet around its hand. The four answers show without scrolling where the screen allows it, and
 * only one part of the sheet ever scrolls. A hand that loads after the sheet opened moves the answers, so taps wait
 * until the learner can aim again. Returns the ref for the part under the title.
 */
export function useExamHandSheet(hasHand: boolean) {
  const content = useRef<HTMLDivElement>(null);
  const openedWithoutHand = useRef<HTMLDivElement>(null);
  const paused = useContext(InteractionPausedContext);

  // An answer changes the content's height. Fitting again would move the answers from under the learner's finger.
  useLayoutEffect(() => {
    const sheet = content.current?.closest('dialog');
    if (hasHand && content.current && sheet) markScrollEdges(content.current, sheet);
  });

  // DeckActionModal is a child, so its own layout effect has already opened the sheet, also after a session check.
  useLayoutEffect(() => {
    const area = content.current;
    const sheet = area?.closest('dialog');
    if (!area || !sheet) return;
    if (!hasHand) {
      for (const mark of FIT_MARKS) delete area.dataset[mark];
      openedWithoutHand.current = area;
      return;
    }
    fitSheet(area);
    const arrivedLate = openedWithoutHand.current === area;
    openedWithoutHand.current = null;
    const focused = document.activeElement;
    if (arrivedLate && area.contains(focused)) focused?.scrollIntoView?.({ block: 'nearest' });
    const aimsAgainAt = arrivedLate ? performance.now() + AIM_AGAIN_MS : 0;
    const ignoreTapAimedBefore = (event: MouseEvent) => {
      const fromKeyboard = event.detail === 0;
      if (fromKeyboard || performance.now() >= aimsAgainAt) return;
      event.preventDefault();
      event.stopPropagation();
    };
    const fit = () => fitSheet(area);
    const mark = () => markScrollEdges(area, sheet);
    window.addEventListener('resize', fit);
    area.addEventListener('click', ignoreTapAimedBefore, { capture: true });
    area.addEventListener('scroll', mark, { passive: true });
    sheet.addEventListener('scroll', mark, { passive: true });
    return () => {
      window.removeEventListener('resize', fit);
      area.removeEventListener('click', ignoreTapAimedBefore, { capture: true });
      area.removeEventListener('scroll', mark);
      sheet.removeEventListener('scroll', mark);
    };
  }, [hasHand, paused]);

  return content;
}

function fitSheet(area: HTMLElement) {
  const sheet = area.closest('dialog');
  if (!sheet?.open) return;
  const scrolled = scroller(area, sheet).scrollTop;
  delete area.dataset.scrollsAsOne;
  delete area.dataset.answersFirst;
  const scrollsAsOne = roomUnderTitle(area, sheet) < Math.min(area.scrollHeight, leastRoomPx());
  area.toggleAttribute('data-answers-first', scrollsAsOne || !answersFitUnderHand(area, sheet));
  area.toggleAttribute('data-scrolls-as-one', scrollsAsOne);
  scroller(area, sheet).scrollTop = scrolled;
  markScrollEdges(area, sheet);
}

function scroller(area: HTMLElement, sheet: HTMLElement) {
  return 'scrollsAsOne' in area.dataset ? sheet : area;
}

function leastRoomPx() {
  return LEAST_ROOM_UNDER_TITLE_REM * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
}

function roomUnderTitle(area: HTMLElement, sheet: HTMLElement) {
  const titleHeight = area.getBoundingClientRect().top - sheet.getBoundingClientRect().top + sheet.scrollTop;
  return Number.parseFloat(getComputedStyle(sheet).maxHeight) - titleHeight;
}

function answersFitUnderHand(area: HTMLElement, sheet: HTMLElement) {
  const answers = area.querySelector('fieldset');
  if (!answers) return true;
  const answersEnd = answers.getBoundingClientRect().bottom + area.scrollTop + sheet.scrollTop;
  return answersEnd <= sheet.getBoundingClientRect().bottom - LEAST_GAP_UNDER_ANSWERS_PX;
}

function markScrollEdges(area: HTMLElement, sheet: HTMLElement) {
  const { scrollHeight, clientHeight, scrollTop } = scroller(area, sheet);
  const left = scrollHeight - clientHeight - scrollTop;
  area.toggleAttribute('data-content-above', scrollTop > 1);
  area.toggleAttribute('data-content-below', left > 1);
}
