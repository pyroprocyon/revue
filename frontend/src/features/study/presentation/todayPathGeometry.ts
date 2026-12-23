export type PathLayout = 'phone' | 'tablet' | 'desktop';

/** A label that isn't shown is 0. */
export type PathSpace = {
  width: number;
  height: number;
  gutter: number;
  examHeight: number;
  examTextWidth: number;
  captionWidth: number;
  captionHeight: number;
};

export type PathDay = { date: string; studied: boolean };

export type PathContent = {
  layout: PathLayout;
  shortScreen: boolean;
  /** A tablet or a desktop window with room for the bigger circle, flag and words. */
  roomy: boolean;
  days: readonly PathDay[];
  cardsAreDue: boolean;
  hasDestination: boolean;
  daysLeft: number | null;
};

type Point = { x: number; y: number };

const layouts = {
  phone: { pastDays: 3, lastGap: 1, todayAt: 0.54, examDayAt: 0.73 },
  tablet: { pastDays: 5, lastGap: 0.5, todayAt: 0.54, examDayAt: 0.84 },
  desktop: { pastDays: 6, lastGap: 0.35, todayAt: 0.46, examDayAt: 0.84 },
} as const;
const phoneSize = { marker: 64, flag: 40, day: 1, startAt: 0.24, labelGap: 16, captionGap: 9, drop: 70, foot: 36 };
const wideSize = { marker: 92, flag: 56, day: 1.4, startAt: 0.24, labelGap: 16, captionGap: 12, drop: 96, foot: 44 };
const shortSize = { marker: 56, flag: 36, day: 1, startAt: 0.5, labelGap: 8, captionGap: 6, drop: 58, foot: 30 };
const SHORT_DROP_WITH_NOTHING_DUE = 44;

/** Where the far and the middle hills start and dip, as shares of the height. Higher hills fill the space beside the label. */
const phoneHills = { far: [0.7, 0.4, 0.44], middle: [0.66, 0.4, 0.66] } as const;
const wideHills = { far: [0.42, 0.1, 0.42], middle: [0.6, 0.3, 0.68] } as const;

const LOW_SCENE_PX = 230;
const LAST_WEEK_DAYS = 7;
const SMALLEST_DAY_DOT_GAP_PX = 14;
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
  { layout, shortScreen, roomy, days, cardsAreDue, hasDestination, daysLeft }: PathContent,
  pushedDown: number,
) {
  const usualSize = roomy ? wideSize : phoneSize;
  const sizes = { ...layouts[layout], ...(shortScreen ? shortSize : usualSize) };
  const hillShares = roomy ? wideHills : phoneHills;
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

  const caption = captionPlace();
  const height = Math.max(space.height, bottom + sizes.foot, caption.y + space.captionHeight);

  return {
    height,
    labelOverlap: examBottom > 0 ? examBottom - highestBelowExam() : 0,
    markerSize: sizes.marker,
    flagSize: sizes.flag,
    dayScale: sizes.day,
    hills: {
      far: hill(hillShares.far, Math.max(height * 0.12, top - height * 0.26)),
      middle: hill(hillShares.middle, top + height * 0.18),
      near: `M0 ${bottom}L${curve(0, 1)}L${width} ${top}V${height}H0Z`,
    },
    walked: walkedLine(),
    ahead: hasDestination && !isExamDay ? `M${curve(today, 1)}` : null,
    pastDays,
    dayDots: dotsForDaysBetween(),
    marker,
    caption,
    flag: hasDestination ? pointAt(1) : null,
    exam: {
      hasRoomForNames: layout !== 'phone' && !shortScreen,
      place: { top: 0, right: gutter - 8 },
      reach: top + flagRadius,
    },
  };

  function hill([start, rise, dip]: readonly [number, number, number], finish: number) {
    return `M0 ${height * start}C${width * 0.25} ${height * rise} ${width * 0.5} ${height * dip} ${width} ${finish}V${height}H0Z`;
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
    const markerReach = markerRadius + BADGE_REACH_PX + sizes.labelGap / 2;
    const markerIsUnderExam = marker.x + markerReach > width - gutter - space.examTextWidth;
    return markerIsUnderExam ? marker.y - markerReach : Infinity;
  }
}
