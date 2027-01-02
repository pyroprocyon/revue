export type PathLayout = 'phone' | 'tablet' | 'desktop';

/** A label that isn't shown is 0. */
export type PathSpace = {
  width: number;
  height: number;
  gutter: number;
  examHeight: number;
  examTextWidth: number;
  examTextHeight: number;
  dayNumberWidth: number;
  dayNumberHeight: number;
  dayHourWidth: number;
  dayHourHeight: number;
  captionWidth: number;
  captionHeight: number;
  reviewedHeight: number;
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

/** Where the hill behind the path starts, rises and dips, and its highest point, as shares of the height. */
const phoneHill = [0.66, 0.4, 0.66, 0.54] as const;
const wideHill = [0.6, 0.3, 0.68, 0.48] as const;
const usualFront = { left: 30, dip: 62, right: 44 };
const shortFront = { left: 14, dip: 34, right: 24 };

const LOW_SCENE_PX = 230;
const LAST_WEEK_DAYS = 7;
const SMALLEST_DAY_DOT_GAP_PX = 14;
const LABEL_GAP_PX = 8;
const PAST_DAY_RADIUS_PX = 12;
const REVIEWED_GAP_PX = 5;
/** The distance that `.today-path-reviewed` keeps from the bottom in a low window. */
const REVIEWED_FOOT_PX = 8;
const BADGE_REACH_PX = 4;
const EXAM_TOP_PX = 8;
const EXAM_TOP_ON_SHORT_SCREEN_PX = 2;
const EXAM_PADDING_PX = 4;
const EXAM_SIDE_PADDING_PX = 8;
const DAY_GAP_PX = 10;
/** The day's taller line stands this much higher, so both first lines share a baseline. */
const DAY_ABOVE_EXAM_PX = 3;
const SMALLEST_EXAM_SHARE = 0.55;
const NARROWEST_WITH_DAY_BESIDE_EXAM_PX = 320;
const SMALLEST_CAPTION_FOOT_PX = 8;

const LONGEST_RAY_IN_RADII = 1.48;
const SHORTEST_RAY_IN_RADII = 1.25;
const RAY_GAP_PX = 3;
/** How far each glow reaches where no words are near, in radii of the sun or moon. */
const SUN_GLOW_IN_RADII = 2.05;
const MOON_GLOW_IN_RADII = 1.6;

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
  const [hillStart, hillRise, hillDip, hillPeak] = roomy ? wideHill : phoneHill;
  const front = shortScreen ? shortFront : usualFront;
  const { width, gutter } = space;
  const markerRadius = sizes.marker / 2;
  const flagRadius = sizes.flag / 2;

  const { examTop, examBottom, wordsTop, examTextBottom } = examRows(space, shortScreen);
  const inside = width - 2 * gutter;
  const roomBesideDay = inside - Math.max(space.dayNumberWidth, space.dayHourWidth) - DAY_GAP_PX;
  const examTextLeft = width - gutter - space.examTextWidth;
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
  const dayLabel = dayPlace(space, {
    gutter,
    inside,
    roomBesideDay,
    wordsTop,
    wordsBottom: examTextBottom || examBottom,
  });
  const height = Math.max(
    space.height,
    bottom + sizes.foot,
    caption.y + space.captionHeight + SMALLEST_CAPTION_FOOT_PX,
    heightWithReviewedLine(),
  );

  return {
    height,
    labelOverlap: overlapWithWords(),
    markerSize: sizes.marker,
    flagSize: sizes.flag,
    dayScale: sizes.day,
    horizonY: bottom,
    hills: {
      behindTop: height * hillPeak,
      behind: `M0 ${height * hillStart}C${width * 0.25} ${height * hillRise} ${width * 0.5} ${height * hillDip} ${width} ${top + height * 0.18}V${height}H0Z`,
      path: `M0 ${bottom}L${curve(0, 1)}L${width} ${top}V${height}H0Z`,
      front: `M0 ${height - front.left}C${width * 0.3} ${height - front.dip} ${width * 0.62} ${height + 6} ${width} ${height - front.right}V${height}H0Z`,
    },
    dayLabel,
    wordsBottom: Math.max(dayLabel.bottom, examTextBottom),
    rays: rayLength(marker, markerRadius, { left: examTextLeft, bottom: examTextBottom }),
    glow: glowBelowWords(markerRadius, [
      { beside: examTextLeft - marker.x, above: marker.y - examTextBottom },
      { beside: marker.x - dayLabel.left - dayLabel.width, above: marker.y - dayLabel.bottom },
    ]),
    walked: walkedLine(),
    ahead: hasDestination && !isExamDay ? `M${curve(today, 1)}` : null,
    pastDays,
    dayDots: dotsForDaysBetween(),
    marker,
    caption,
    flag: hasDestination ? pointAt(1) : null,
    exam: {
      hasRoomForNames: layout !== 'phone' && !shortScreen,
      place: { top: examTop, right: gutter - EXAM_SIDE_PADDING_PX },
      flagTop: top - flagRadius - examTop,
      maxWidth: (dayLabel.besideExam ? roomBesideDay : inside) + 2 * EXAM_SIDE_PADDING_PX,
    },
  };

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
    const first = shareAt(marker.x + markerRadius * LONGEST_RAY_IN_RADII + 8);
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

  function heightWithReviewedLine() {
    if (space.reviewedHeight === 0) return 0;
    const pastDaysBottom = pastDays.length > 0 ? bottom + PAST_DAY_RADIUS_PX * sizes.day : 0;
    const captionBottom = space.captionHeight > 0 ? caption.y + space.captionHeight : 0;
    const lowest = Math.max(pastDaysBottom, captionBottom);
    return lowest + REVIEWED_GAP_PX + space.reviewedHeight + REVIEWED_FOOT_PX;
  }

  function overlapWithWords() {
    const markerReach = Math.max(
      markerRadius + BADGE_REACH_PX + sizes.labelGap / 2,
      markerRadius * SHORTEST_RAY_IN_RADII + RAY_GAP_PX,
    );
    const isUnderExam = examBottom > 0 && marker.x + markerReach > examTextLeft;
    const isUnderDay = marker.x - markerReach < dayLabel.left + dayLabel.width;
    return Math.max(isUnderExam ? examBottom : 0, isUnderDay ? dayLabel.bottom : 0) - (marker.y - markerReach);
  }
}

function examRows({ examHeight, examTextHeight }: PathSpace, shortScreen: boolean) {
  const examTop = shortScreen ? EXAM_TOP_ON_SHORT_SCREEN_PX : EXAM_TOP_PX;
  const wordsTop = examTop + EXAM_PADDING_PX;
  return {
    examTop,
    examBottom: examHeight > 0 ? examTop + examHeight : 0,
    wordsTop,
    examTextBottom: examTextHeight > 0 ? wordsTop + examTextHeight : 0,
  };
}

function rayLength(marker: Point, markerRadius: number, words: Readonly<{ left: number; bottom: number }>) {
  const isClearOfWords = marker.x + markerRadius * LONGEST_RAY_IN_RADII < words.left - EXAM_SIDE_PADDING_PX;
  if (isClearOfWords) return LONGEST_RAY_IN_RADII;
  const room = (marker.y - words.bottom - RAY_GAP_PX) / markerRadius;
  return Math.min(LONGEST_RAY_IN_RADII, Math.max(SHORTEST_RAY_IN_RADII, room));
}

/**
 * The glow would lower the contrast of white words, so it ends before them and stays round, because a straight cut looks
 * like a box. The sun's keeps its lowest point and gets smaller from above. The moon's rings keep the moon's center.
 */
function glowBelowWords(markerRadius: number, words: readonly Readonly<{ beside: number; above: number }>[]) {
  const lowest = markerRadius * SUN_GLOW_IN_RADII;
  const sunRooms = words.map(({ beside, above }) => {
    const across = Math.max(0, beside);
    const up = Math.max(lowest + above, across, 1);
    return (across ** 2 + up ** 2) / (2 * up);
  });
  const moonRooms = words.map(({ beside, above }) => Math.hypot(Math.max(0, beside), Math.max(0, above)));
  const sun = Math.max((lowest + markerRadius) / 2, Math.min(lowest, ...sunRooms));
  return {
    sun: { cy: lowest - sun, r: sun },
    moon: Math.max(markerRadius, Math.min(markerRadius * MOON_GLOW_IN_RADII, ...moonRooms)),
  };
}

/** The place depends only on the screen, the day and the text size, so it stays still when the exams arrive. */
function dayPlace(
  { width, dayNumberWidth, dayNumberHeight, dayHourWidth, dayHourHeight }: PathSpace,
  exam: Readonly<{ gutter: number; inside: number; roomBesideDay: number; wordsTop: number; wordsBottom: number }>,
) {
  const besideExam =
    exam.roomBesideDay >= exam.inside * SMALLEST_EXAM_SHARE && width >= NARROWEST_WITH_DAY_BESIDE_EXAM_PX;
  const isOnFirstLine = besideExam || exam.wordsBottom === 0;
  const top = isOnFirstLine ? exam.wordsTop - DAY_ABOVE_EXAM_PX : exam.wordsBottom + EXAM_PADDING_PX;
  return {
    left: exam.gutter,
    width: besideExam ? Math.max(dayNumberWidth, dayHourWidth) : dayNumberWidth,
    top,
    bottom: top + dayNumberHeight + (besideExam ? dayHourHeight : 0),
    besideExam,
  };
}
