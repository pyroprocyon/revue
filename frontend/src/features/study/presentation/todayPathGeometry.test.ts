import { describe, expect, it } from 'vitest';
import { pathGeometry, type PathContent, type PathSpace } from './todayPathGeometry';

const phone: PathSpace = {
  width: 390,
  height: 331,
  gutter: 20,
  examHeight: 48,
  examTextWidth: 140,
  examTextHeight: 42,
  dayNumberWidth: 64,
  dayNumberHeight: 28,
  dayHourWidth: 76,
  dayHourHeight: 20,
  captionWidth: 138,
  captionHeight: 28,
  reviewedHeight: 0,
};
const days = Array.from({ length: 30 }, (_, index) => ({
  date: `2026-11-${String(index + 1).padStart(2, '0')}`,
  studied: index % 2 === 0,
}));
const content: PathContent = {
  layout: 'phone',
  shortScreen: false,
  roomy: false,
  days,
  cardsAreDue: true,
  hasDestination: true,
  daysLeft: 8,
};

describe('Today’s path', () => {
  it.each([
    ['phone', 390, 3],
    ['tablet', 744, 5],
    ['desktop', 1190, 6],
  ] as const)('shows the last days before today that fit a %s', (layout, width, count) => {
    const { pastDays, marker } = pathGeometry({ ...phone, width }, { ...content, layout });
    expect(pastDays.map(({ date }) => date)).toEqual(days.slice(-1 - count, -1).map(({ date }) => date));
    expect(pastDays.every(({ x }) => x < marker.x)).toBe(true);
  });

  it.each([
    [1, 0],
    [2, 1],
    [7, 6],
    [8, 0],
    [null, 0],
  ])('with %s days left, puts %i dots between today and the exam', (daysLeft, count) => {
    const { dayDots, marker, flag } = pathGeometry({ ...phone, width: 744 }, { ...content, daysLeft });
    expect(dayDots).toHaveLength(count);
    expect(dayDots.every(({ x }) => x > marker.x + 32 && x < flag!.x - 20)).toBe(true);
  });

  it.each([
    ['phone', { width: 390 }, 0],
    ['phone', { width: 320, examHeight: 72, examTextHeight: 66, examTextWidth: 256 }, 1],
    ['desktop', { width: 900, height: 260 }, 0],
    ['desktop', { width: 900, height: 260, examTextWidth: 500 }, 1],
  ] as const)('keeps a round glow below the exam’s words on a %s with %o', (layout, size, daysLeft) => {
    const space = { ...phone, ...size };
    const roomy = layout === 'desktop';
    const { glow, marker, markerSize } = pathGeometry(space, { ...content, layout, roomy, daysLeft });
    const words = { left: space.width - space.gutter - space.examTextWidth, bottom: 12 + space.examTextHeight };
    const beside = Math.max(0, words.left - marker.x);
    const above = marker.y - words.bottom;
    expect(Math.hypot(beside, above + glow.sun.cy)).toBeGreaterThanOrEqual(glow.sun.r - 0.01);
    expect(Math.hypot(beside, above)).toBeGreaterThanOrEqual(glow.moon - 0.01);
    expect(glow.sun.r - glow.sun.cy, 'above the sun').toBeGreaterThan(markerSize / 2);
  });

  it('keeps today’s badge clear of the countdown on exam day on a 320 px phone', () => {
    const { marker } = pathGeometry(
      { ...phone, width: 320, height: 140, examHeight: 64, examTextWidth: 256 },
      { ...content, shortScreen: true, daysLeft: 0 },
    );
    expect(marker.y - 28 - 4).toBeGreaterThanOrEqual(64);
  });

  it('leaves the path where it is when the countdown starts after today’s circle', () => {
    const tablet = { ...phone, width: 744, examHeight: 130, examTextWidth: 60 };
    const examDay: PathContent = { ...content, layout: 'tablet', days: [], daysLeft: 0 };
    const besideCountdown = pathGeometry(tablet, examDay).marker.y;
    expect(pathGeometry({ ...tablet, examTextWidth: 640 }, examDay).marker.y).toBeGreaterThan(besideCountdown);
    expect(pathGeometry({ ...tablet, examTextWidth: 0 }, examDay).marker.y).toBe(besideCountdown);
  });

  it('keeps the day in one place while the exams load, however long the exam’s name is', () => {
    const labelWith = (exam: Partial<PathSpace>) => pathGeometry({ ...phone, ...exam }, content).dayLabel;
    const loading = labelWith({ examTextWidth: 0, examTextHeight: 0 });
    expect(loading).toMatchObject({ besideExam: true, left: phone.gutter });
    expect(labelWith({ examTextWidth: 250, examTextHeight: 82, examHeight: 88 })).toEqual(loading);
  });

  it('leaves the exam’s words the rest of the first line, and all of it on a 320 px phone', () => {
    const { exam, dayLabel } = pathGeometry(phone, content);
    const examStart = phone.width - exam.place.right - exam.maxWidth;
    expect(examStart).toBeGreaterThanOrEqual(dayLabel.left + phone.dayHourWidth);
    const small = pathGeometry({ ...phone, width: 288, gutter: 16, height: 140 }, { ...content, shortScreen: true });
    expect(small.exam.maxWidth).toBe(288 - 2 * small.exam.place.right);
    expect(small.dayLabel.besideExam).toBe(false);
    expect(small.dayLabel.top).toBeGreaterThanOrEqual(small.exam.place.top + phone.examTextHeight);
  });

  it('moves the sun below a day number that would touch it on a 320 px phone at 125% text', () => {
    const small = { ...phone, width: 280, gutter: 16, height: 140, examHeight: 80, examTextHeight: 74 };
    const { marker, markerSize, dayLabel } = pathGeometry(
      { ...small, dayNumberWidth: 128 },
      { ...content, shortScreen: true },
    );
    expect(dayLabel.left + dayLabel.width).toBeGreaterThan(marker.x - markerSize / 2);
    expect(marker.y - markerSize / 2).toBeGreaterThanOrEqual(dayLabel.bottom);
  });

  it('shortens the sun’s rays only when the exam’s words stand above it', () => {
    const examDay: PathContent = { ...content, layout: 'tablet', roomy: true, daysLeft: 0 };
    const tablet = { ...phone, width: 680, examHeight: 130, examTextHeight: 126 };
    const clear = pathGeometry({ ...tablet, examTextWidth: 20 }, examDay);
    const under = pathGeometry({ ...tablet, examTextWidth: 500 }, examDay);
    expect(under.rays).toBeLessThan(clear.rays);
    expect(under.marker.y - (under.markerSize / 2) * under.rays).toBeGreaterThanOrEqual(under.wordsBottom);
  });

  it('leaves out the day dots when they would touch', () => {
    expect(pathGeometry({ ...phone, width: 320 }, { ...content, daysLeft: 7 }).dayDots).toEqual([]);
  });

  it('moves today toward the flag by the same step each day of the last week', () => {
    const todayWith = (daysLeft: number) => pathGeometry(phone, { ...content, daysLeft }).marker.x;
    const steps = [6, 5, 4, 3, 2, 1, 0].map((daysLeft) => todayWith(daysLeft) - todayWith(daysLeft + 1));
    expect(todayWith(60)).toBe(todayWith(7));
    expect(steps.every((step) => step > 8 && Math.abs(step - steps[0]) < 0.001)).toBe(true);
  });

  it('reaches the flag on exam day', () => {
    const { walked, ahead, marker, flag } = pathGeometry(phone, { ...content, daysLeft: 0 });
    expect(ahead).toBeNull();
    expect(walked?.endsWith(`${flag!.x.toFixed(1)} ${flag!.y.toFixed(1)}`)).toBe(true);
    expect(marker.x).toBeGreaterThan(phone.width / 2);
  });

  it('draws no walked line before the first day studied, and no line ahead without an exam to add', () => {
    expect(pathGeometry(phone, { ...content, days: [] }).walked).toBeNull();
    const ended = pathGeometry(phone, { ...content, hasDestination: false, daysLeft: null });
    expect(ended.ahead).toBeNull();
    expect(ended.flag).toBeNull();
    expect(ended.walked).not.toBeNull();
  });

  it('draws the same path whatever was studied or is due', () => {
    const { hills } = pathGeometry(phone, content);
    const rested = days.map((day) => ({ ...day, studied: false }));
    expect(pathGeometry(phone, { ...content, days: rested, cardsAreDue: false }).hills).toEqual(hills);
  });

  it.each(['phone', 'tablet', 'desktop'] as const)('puts every label over the flag on a %s', (layout) => {
    const places = [content, { ...content, shortScreen: true }, { ...content, daysLeft: null }].map(
      (shown) => pathGeometry(phone, { ...shown, layout }).exam.place,
    );
    expect(places).toEqual([8, 2, 8].map((top) => ({ top, right: 12 })));
  });

  it('keeps a wide caption on the screen on exam day', () => {
    const exam = { ...phone, width: 320, height: 140, examHeight: 80, examTextWidth: 230, captionWidth: 190 };
    const { caption } = pathGeometry(exam, { ...content, shortScreen: true, daysLeft: 0 });
    expect(caption.x + exam.captionWidth / 2).toBeLessThanOrEqual(exam.width);
  });

  it('grows when the exam’s name wraps on a short screen, and keeps the flag below it', () => {
    const wrapped = { ...phone, width: 320, height: 140, examHeight: 90 };
    const { height, flag, flagSize, caption } = pathGeometry(wrapped, { ...content, shortScreen: true });
    expect(height).toBeGreaterThan(wrapped.height);
    expect(flag!.y - flagSize / 2).toBeGreaterThanOrEqual(wrapped.examHeight);
    expect(caption.y).toBeLessThan(height);
  });

  it.each([204, 223, 331])('ends below the caption before the first day studied on a %i px path', (height) => {
    const path = pathGeometry({ ...phone, height }, { ...content, days: [], daysLeft: null });
    expect(path.height).toBeGreaterThanOrEqual(path.caption.y + phone.captionHeight + 8);
  });

  it.each([
    ['a short phone', { width: 288, gutter: 16, height: 140 }, { shortScreen: true }],
    ['an iPhone 12', { height: 276 }, {}],
    ['a laptop', { width: 900, height: 260 }, { layout: 'desktop', roomy: true }],
  ] as const)('ends below the reviewed cards, which touch no day or caption, on %s', (_, size, screen) => {
    const space = { ...phone, ...size, reviewedHeight: 20 };
    const { height, caption, pastDays, dayScale } = pathGeometry(space, { ...content, ...screen, daysLeft: 0 });
    const lineTop = height - 8 - space.reviewedHeight;
    expect(lineTop).toBeGreaterThanOrEqual(caption.y + space.captionHeight + 5);
    expect(lineTop).toBeGreaterThanOrEqual(pastDays[0].y + 12 * dayScale + 5);
  });

  it('keeps its height when the reviewed cards already fit', () => {
    const tall = { ...phone, height: 340 };
    expect(pathGeometry({ ...tall, reviewedHeight: 20 }, content).height).toBe(pathGeometry(tall, content).height);
  });

  it('keeps the caption clear of the last day before today', () => {
    const { caption, pastDays } = pathGeometry(phone, content);
    expect(caption.x - phone.captionWidth / 2).toBeGreaterThanOrEqual(pastDays.at(-1)!.x + 20);
  });

  it('moves a caption too wide to fit beside the last day below it', () => {
    const largerText = { ...phone, width: 320, height: 360, captionWidth: 200 };
    const { caption, pastDays, height } = pathGeometry(largerText, { ...content, daysLeft: 0 });
    expect(caption.x + largerText.captionWidth / 2).toBeLessThanOrEqual(largerText.width);
    expect(caption.y).toBeGreaterThan(pastDays.at(-1)!.y + 11);
    expect(caption.y + 36).toBeLessThan(height);
  });
});
