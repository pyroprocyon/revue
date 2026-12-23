export type PathLayout = 'phone' | 'tablet' | 'desktop';

/** A label that isn't shown is 0. */
export type PathSpace = {
  width: number;
  height: number;
  gutter: number;
  examHeight: number;
  examTextWidth: number;
  studiedWidth: number;
  studiedHeight: number;
  captionWidth: number;
  captionHeight: number;
};

export type PathDay = { date: string; studied: boolean };

export type PathContent = {
  layout: PathLayout;
  shortScreen: boolean;
  days: readonly PathDay[];
  cardsAreDue: boolean;
  hasDestination: boolean;
  daysLeft: number | null;
};

type Point = { x: number; y: number };

const layouts = {
  phone: { pastDays: 3, lastGap: 1, todayAt: 0.54, examDayAt: 0.78 },
  tablet: { pastDays: 5, lastGap: 0.5, todayAt: 0.54, examDayAt: 0.84 },
  desktop: { pastDays: 6, lastGap: 0.35, todayAt: 0.46, examDayAt: 0.84 },
} as const;
const fullSize = { marker: 64, flag: 40, startAt: 0.24, labelGap: 8, captionGap: 9, drop: 70, foot: 36 };
const shortSize = { marker: 56, flag: 36, startAt: 0.5, labelGap: 3, captionGap: 6, drop: 58, foot: 30 };
const SHORT_DROP_WITH_NOTHING_DUE = 44;

const LOW_SCENE_PX = 230;
const LAST_WEEK_DAYS = 7;
const SMALLEST_DAY_DOT_GAP_PX = 14;
const PAST_DAY_REACH_PX = 14;
const LABEL_GAP_PX = 8;
const BADGE_REACH_PX = 4;

/**
 * The curve is the same for everyone. After the first study day only time moves today along it, so it never reads as
 * progress.
 */
export function pathGeometry(space: PathSpace, content: PathContent) {
  const path = drawPath(space, content, 0);
  return path.labelOverlap > 0 ? drawPath(space, content, path.labelOverlap) : path;
}

function drawPath(
  space: PathSpace,
  { layout, shortScreen, days, cardsAreDue, hasDestination, daysLeft }: PathContent,
  pushedDown: number,
) {
  const sizes = { ...layouts[layout], ...(shortScreen ? shortSize : fullSize) };
  const { width, gutter } = space;
  const markerRadius = sizes.marker / 2;
  const flagRadius = sizes.flag / 2;

  const examBottom = space.examHeight;
  const restingTop = Math.max(space.height * 0.36, examBottom + sizes.labelGap + flagRadius);
  const drop = shortScreen && !cardsAreDue ? SHORT_DROP_WITH_NOTHING_DUE : sizes.drop;
  const restingBottom = Math.max(space.height * (space.height < LOW_SCENE_PX ? 0.84 : 0.8), restingTop + drop);
  const top = restingTop + pushedDown;
  const bottom = restingBottom + pushedDown;

  const left = gutter + 12;
  const right = width - gutter - flagRadius;
  const xAt = (share: number) => left + share * (right - left);
  const yAt = (share: number) => bottom - (bottom - top) * share * share * (3 - 2 * share);
  const pointAt = (share: number): Point => ({ x: xAt(share), y: yAt(share) });
  const shareAt = (x: number) => (x - left) / (right - left);

  const isExamDay = daysLeft === 0;
  const countdownLeads = daysLeft !== null;
  const examEdge = gutter - 8;
  const hasStudied = days.length > 0;
  const usualToday = hasStudied || !hasDestination ? sizes.todayAt : sizes.startAt;
  const daysIntoLastWeek = daysLeft === null ? 0 : Math.max(0, LAST_WEEK_DAYS - daysLeft);
  const today = usualToday + (sizes.examDayAt - usualToday) * (daysIntoLastWeek / LAST_WEEK_DAYS);
  const marker = pointAt(today);

  const past = days.slice(-1 - sizes.pastDays, -1);
  const pastDays = past.map((day, index) => ({
    ...day,
    ...pointAt((today * index) / (past.length + sizes.lastGap)),
  }));

  const studied = studiedLabel();
  const caption = captionPlace();
  const height = Math.max(space.height, bottom + sizes.foot, caption.y + space.captionHeight);

  return {
    height,
    labelOverlap: examBottom > 0 ? examBottom - highestBelowExam() : 0,
    markerSize: sizes.marker,
    flagSize: sizes.flag,
    hills: {
      far: hill(height * 0.7, height * 0.4, height * 0.44, Math.max(height * 0.12, top - height * 0.26)),
      middle: hill(height * 0.66, height * 0.4, height * 0.66, top + height * 0.18),
      near: `M0 ${bottom}L${curve(0, 1)}L${width} ${top}V${height}H0Z`,
    },
    walked: walkedLine(),
    ahead: hasDestination && !isExamDay ? `M${curve(today, 1)}` : null,
    pastDays,
    dayDots: dotsForDaysBetween(),
    marker,
    caption,
    studied,
    flag: hasDestination ? pointAt(1) : null,
    exam: {
      countdownLeads,
      hasRoomForNames: layout !== 'phone' && !shortScreen,
      place: { top: 0, [countdownLeads ? 'left' : 'right']: examEdge },
      reach: top + flagRadius,
      flagFromExam: { x: right - examEdge, y: top },
    },
  };

  function hill(start: number, rise: number, dip: number, finish: number) {
    return `M0 ${start}C${width * 0.25} ${rise} ${width * 0.5} ${dip} ${width} ${finish}V${height}H0Z`;
  }

  /** `yAt` is a cubic in `share` and `xAt` is linear, so one Bézier segment draws any part of the curve exactly. */
  function curve(from: number, to: number) {
    const third = (to - from) / 3;
    const slopeAt = (share: number) => -(bottom - top) * 6 * share * (1 - share);
    const points = [
      pointAt(from),
      { x: xAt(from + third), y: yAt(from) + slopeAt(from) * third },
      { x: xAt(to - third), y: yAt(to) - slopeAt(to) * third },
      pointAt(to),
    ];
    const [start, ...rest] = points.map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`);
    return `${start}C${rest.join(' ')}`;
  }

  function walkedLine() {
    const start = hasStudied || !hasDestination ? 0 : today;
    const finish = isExamDay ? 1 : today;
    return finish > start ? `M${curve(start, finish)}` : null;
  }

  function dotsForDaysBetween(): Point[] {
    if (daysLeft === null || daysLeft < 2 || daysLeft > LAST_WEEK_DAYS) return [];
    const count = daysLeft - 1;
    const first = shareAt(marker.x + markerRadius + 12);
    const last = shareAt(right - flagRadius - 10);
    if (count === 1) return [pointAt((first + last) / 2)];
    const gap = (last - first) / (count - 1);
    if (gap * (right - left) < SMALLEST_DAY_DOT_GAP_PX) return [];
    return Array.from({ length: count }, (_, index) => pointAt(first + gap * index));
  }

  function captionPlace(): Point {
    const underToday = marker.y + markerRadius + sizes.captionGap;
    const lastXOnScreen = width - space.captionWidth / 2 - LABEL_GAP_PX;
    const lastDay = pastDays.at(-1);
    if (!lastDay || marker.y + markerRadius + 9 >= lastDay.y + 13)
      return { x: Math.min(marker.x, lastXOnScreen), y: underToday };
    const xClearOfLastDay = Math.max(marker.x, lastDay.x + 20 + space.captionWidth / 2);
    if (xClearOfLastDay <= lastXOnScreen) return { x: xClearOfLastDay, y: underToday };
    return { x: lastXOnScreen, y: Math.max(underToday, lastDay.y + 16) };
  }

  function highestBelowExam() {
    const labelsShareWidth =
      countdownLeads || gutter + space.studiedWidth + LABEL_GAP_PX > width - gutter - space.examTextWidth;
    const markerReach = markerRadius + BADGE_REACH_PX;
    const markerIsUnderExam = countdownLeads && marker.x - markerReach < gutter + space.examTextWidth;
    return Math.min(
      hasStudied && labelsShareWidth ? studied.top : Infinity,
      markerIsUnderExam ? marker.y - markerReach : Infinity,
    );
  }

  function studiedLabel() {
    const labelEnd = gutter + space.studiedWidth;
    const lineUnderEnd = yAt(Math.min(today, Math.max(0, shareAt(labelEnd + 4)))) - 5;
    const daysUnder = pastDays.filter((day) => day.x - PAST_DAY_REACH_PX < labelEnd).map((day) => day.y - 16);
    return {
      left: gutter,
      top: Math.min(lineUnderEnd, ...daysUnder) - space.studiedHeight,
      maxWidth: marker.x - markerRadius - 10 - gutter,
    };
  }
}
