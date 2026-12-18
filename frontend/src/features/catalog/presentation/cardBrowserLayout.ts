import type { CSSProperties } from 'react';

export const twoPanes =
  'mt-2 grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] items-start gap-4 @min-[60rem]:grid-cols-[minmax(22rem,26rem)_minmax(0,1fr)] @min-[60rem]:gap-6';
export const onePane = 'mt-2 grid gap-3';
export const cardListColumn = 'grid min-w-0 content-start gap-3';
export const cardListBesidePanes = `${cardListColumn} col-start-1 row-start-1`;
export const cardPaneGutters = 'px-5 @min-[60rem]:px-8';

const pixels = (name: string, value: number | null) =>
  (value === null ? undefined : { [name]: `${value}px` }) as CSSProperties | undefined;

export const belowToolbar = (toolbarBottom: number | null) => pixels('--deck-toolbar-bottom', toolbarBottom);
export const besideCardSideHeight = (cardSideHeight: number | null) => pixels('--card-side-height', cardSideHeight);
export const studySideOffsets = (
  studyPanelHeight: number | null,
  aboveKeyboard: { top: number; height: number } | null,
) => ({
  ...pixels('--study-panel-height', studyPanelHeight),
  ...pixels('--keyboard-area-top', aboveKeyboard?.top ?? null),
  ...pixels('--keyboard-area-height', aboveKeyboard?.height ?? null),
});

const pinnedBelowToolbar =
  'sticky top-[calc(var(--deck-toolbar-bottom)_+_0.5rem)] max-h-[calc(100dvh_-_var(--deck-toolbar-bottom)_-_1.5rem)]';

const paneBelowStickyToolbar = `${pinnedBelowToolbar} min-w-0 overflow-y-auto`;
export const paneBesideEmptyDeck = (pinned: boolean) => (pinned ? paneBelowStickyToolbar : 'min-w-0');

const besideCardList = 'col-start-2 row-start-1 min-w-0';
const cardSide = `${besideCardList} flex flex-col gap-3`;

export const studyPanelBesideCardList = (pinned: boolean) =>
  pinned
    ? `${besideCardList} sticky top-[calc(var(--deck-toolbar-bottom)_+_0.5rem)] z-1 mb-[calc(var(--card-side-height)_+_0.75rem)]`
    : besideCardList;

export type StudySidePlacement = 'scrollsWithPage' | 'belowPanel' | 'overPanel' | 'overHeading';

const belowStudyPanel = `${cardSide} mt-[calc(var(--study-panel-height)_+_0.75rem)]`;
const pinnedStudySideHeight =
  'max-h-[calc(100dvh_-_var(--deck-toolbar-bottom)_-_var(--study-panel-height)_-_1.25rem_-_var(--workspace-end-space))]';
const aboveKeyboard = `${cardSide} sticky top-[calc(var(--keyboard-area-top)_+_0.5rem)] max-h-[calc(var(--keyboard-area-height)_-_1rem_-_var(--study-side-lowered-by,0px))]`;
const studySidePlacements: Record<StudySidePlacement, string> = {
  scrollsWithPage: belowStudyPanel,
  belowPanel: `${belowStudyPanel} sticky top-[calc(var(--deck-toolbar-bottom)_+_var(--study-panel-height)_+_1.25rem)] ${pinnedStudySideHeight}`,
  overPanel: `${aboveKeyboard} z-2`,
  overHeading: `${aboveKeyboard} z-[calc(var(--layer-sticky)+1)] -mt-[100dvh]`,
};

export const cardSideBesideStudyPanel = (placement: StudySidePlacement) => studySidePlacements[placement];

export const cardSideWithoutStudyPanel = cardSide;

export const paneInCardSide = 'min-h-0 min-w-0 overflow-y-auto';
