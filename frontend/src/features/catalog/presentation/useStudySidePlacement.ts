import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { isTextEntryField } from '../../../shared/ui/textEntryField';
import { useSoftwareKeyboard } from '../../../shared/ui/useSoftwareKeyboard';
import type { StudySidePlacement } from './cardBrowserLayout';

const minimumRoomBelowPinnedRem = 18;
const studySideAttribute = 'data-study-side';
export const studySideMarker = { [studySideAttribute]: '' };
const loweredByProperty = '--study-side-lowered-by';

type VisibleArea = { top: number; height: number };
type StudySideRoom = {
  viewportHeight: number;
  remPixels: number;
  toolbarBottom: number | null;
  studyPanelHeight: number | null;
  keyboard: VisibleArea | null;
  lowHeadingLeavesTooLittleRoom: boolean;
};
export type StudySide = { placement: StudySidePlacement; aboveKeyboard: VisibleArea | null };

const inFlow: StudySide = { placement: 'scrollsWithPage', aboveKeyboard: null };
const belowPanel: StudySide = { placement: 'belowPanel', aboveKeyboard: null };

export function useStudySidePlacement(
  toolbarBottom: number | null,
  studyPanelHeight: number | null,
  studyPanel: HTMLElement | null,
  cardSide: HTMLElement | null,
) {
  const viewport = useLayoutViewportBeforeTyping();
  const keyboard = useSoftwareKeyboard(useMemo(() => ({ current: cardSide }), [cardSide]));
  const roomToSpare =
    keyboard && toolbarBottom !== null
      ? keyboard.height - toolbarBottom - minimumRoomBelowPinnedRem * viewport.remPixels
      : null;
  const lowHeadingLeavesTooLittleRoom = usePanelLoweredBeyond(studyPanel, roomToSpare);
  const studySide = chooseStudySidePlacement({
    viewportHeight: viewport.height,
    remPixels: viewport.remPixels,
    toolbarBottom,
    studyPanelHeight,
    keyboard,
    lowHeadingLeavesTooLittleRoom,
  });
  const typingTop = studySide.aboveKeyboard?.top ?? null;
  useLayoutEffect(() => followStudySideTop(cardSide, typingTop), [cardSide, studySide.placement, typingTop]);
  return studySide;
}

export function chooseStudySidePlacement(room: StudySideRoom): StudySide {
  const { viewportHeight, remPixels, toolbarBottom, studyPanelHeight, keyboard, lowHeadingLeavesTooLittleRoom } = room;
  const minimumRoom = minimumRoomBelowPinnedRem * remPixels;
  if (toolbarBottom === null || studyPanelHeight === null) return inFlow;
  if (viewportHeight - toolbarBottom - studyPanelHeight < minimumRoom) return inFlow;
  if (!keyboard) return belowPanel;
  const coversHeading = keyboard.height - toolbarBottom < minimumRoom || lowHeadingLeavesTooLittleRoom;
  if (coversHeading) return { placement: 'overHeading', aboveKeyboard: keyboard };
  const top = Math.max(toolbarBottom, keyboard.top);
  return { placement: 'overPanel', aboveKeyboard: { top, height: keyboard.top + keyboard.height - top } };
}

function followStudySideTop(column: HTMLElement | null, typingTop: number | null) {
  if (!column) return;
  if (typingTop === null) {
    column.style.removeProperty(loweredByProperty);
    return;
  }
  const measure = () => column.style.setProperty(loweredByProperty, `${loweredBelowStickyTop(column)}px`);
  measure();
  return onPageLayoutChange(measure);
}

function usePanelLoweredBeyond(studyPanel: HTMLElement | null, roomToSpare: number | null) {
  const [loweredBeyond, setLoweredBeyond] = useState(false);
  useLayoutEffect(() => {
    if (!studyPanel || roomToSpare === null) return;
    const measure = () => setLoweredBeyond(loweredBelowStickyTop(studyPanel) > roomToSpare);
    measure();
    return onPageLayoutChange(measure);
  }, [studyPanel, roomToSpare]);
  return roomToSpare !== null && loweredBeyond;
}

function loweredBelowStickyTop(element: HTMLElement) {
  const stickyTop = Number.parseFloat(getComputedStyle(element).top) || 0;
  return Math.max(0, element.getBoundingClientRect().top - stickyTop);
}

function onPageLayoutChange(measure: () => void) {
  const pageResize = new ResizeObserver(measure);
  pageResize.observe(document.body);
  window.addEventListener('scroll', measure, { passive: true });
  return () => {
    pageResize.disconnect();
    window.removeEventListener('scroll', measure);
  };
}

export function typingInStudySide() {
  const active = document.activeElement;
  const touch = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return touch && isTextEntryField(active) && active.closest(`[${studySideAttribute}]`) !== null;
}

export function useHeightBeforeTyping(height: number | null, typing: boolean) {
  const [heightBeforeTyping, setHeightBeforeTyping] = useState(height);
  if (!typing && heightBeforeTyping !== height) setHeightBeforeTyping(height);
  return typing ? heightBeforeTyping : height;
}

// Chrome for Android shrinks innerHeight for the keyboard, because index.html asks for interactive-widget=resizes-content,
// while iOS shrinks only the visual viewport. Holding the height while typing in the right column keeps both pinned.
function useLayoutViewportBeforeTyping() {
  const [viewport, setViewport] = useState(measureLayoutViewport);
  useEffect(() => {
    const measure = () => {
      const next = measureLayoutViewport();
      const keyboardResize = typingInStudySide();
      setViewport((current) => {
        if (keyboardResize && current.width === next.width) return current;
        const unchanged =
          current.width === next.width && current.height === next.height && current.remPixels === next.remPixels;
        return unchanged ? current : next;
      });
    };
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  return viewport;
}

function measureLayoutViewport() {
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    remPixels: Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16,
  };
}
