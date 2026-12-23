import { describe, expect, it } from 'vitest';
import { pathGeometry, type PathContent, type PathSpace } from './todayPathGeometry';

const phone: PathSpace = {
  width: 390,
  height: 331,
  gutter: 20,
  examHeight: 48,
  examTextWidth: 140,
  studiedWidth: 134,
  studiedHeight: 42,
  captionWidth: 138,
  captionHeight: 28,
};
const days = Array.from({ length: 30 }, (_, index) => ({
  date: `2026-11-${String(index + 1).padStart(2, '0')}`,
  studied: index % 2 === 0,
}));
const content: PathContent = {
  layout: 'phone',
  shortScreen: false,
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

  it('keeps today’s badge clear of the countdown on exam day on a 320 px phone', () => {
    const { marker } = pathGeometry(
      { ...phone, width: 320, height: 140, examHeight: 64, examTextWidth: 256 },
      { ...content, shortScreen: true, daysLeft: 0 },
    );
    expect(marker.y - 28 - 4).toBeGreaterThanOrEqual(64);
  });

  it('leaves the path where it is when the countdown ends before today’s circle', () => {
    const tablet = { ...phone, width: 744, examHeight: 130 };
    const examDay: PathContent = { ...content, layout: 'tablet', days: [], daysLeft: 0 };
    const besideCountdown = pathGeometry(tablet, examDay).marker.y;
    expect(pathGeometry({ ...tablet, examTextWidth: 640 }, examDay).marker.y).toBeGreaterThan(besideCountdown);
    expect(pathGeometry({ ...tablet, examTextWidth: 0 }, examDay).marker.y).toBe(besideCountdown);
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

  it.each(['phone', 'tablet', 'desktop'] as const)('puts the countdown on the left on a %s', (layout) => {
    expect(pathGeometry(phone, { ...content, layout }).exam.place).toEqual({ top: 0, left: 12 });
    expect(pathGeometry(phone, { ...content, layout, shortScreen: true }).exam.place).toEqual({ top: 0, left: 12 });
    expect(pathGeometry(phone, { ...content, layout, daysLeft: null }).exam.place).toEqual({ top: 0, right: 12 });
  });

  it('moves the path down until wide labels no longer meet, and keeps the caption on the screen', () => {
    const wideLabels = { ...phone, width: 320, height: 140, examHeight: 80, examTextWidth: 230, studiedWidth: 170 };
    const exam = { ...wideLabels, studiedHeight: 54, captionWidth: 190 };
    const { studied, caption } = pathGeometry(exam, { ...content, shortScreen: true, daysLeft: 0 });
    expect(studied.top).toBeGreaterThanOrEqual(exam.examHeight);
    expect(caption.x + exam.captionWidth / 2).toBeLessThanOrEqual(exam.width);
  });

  it('grows when the exam’s name wraps on a short screen, and keeps the flag below it', () => {
    const wrapped = { ...phone, width: 320, height: 140, examHeight: 90 };
    const { height, flag, flagSize, caption } = pathGeometry(wrapped, { ...content, shortScreen: true });
    expect(height).toBeGreaterThan(wrapped.height);
    expect(flag!.y - flagSize / 2).toBeGreaterThanOrEqual(wrapped.examHeight);
    expect(caption.y).toBeLessThan(height);
  });

  it('keeps the days studied above the line and left of today', () => {
    const { studied, pastDays, marker, markerSize } = pathGeometry(phone, content);
    expect(studied.left + studied.maxWidth).toBeLessThan(marker.x - markerSize / 2);
    const daysUnderLabel = pastDays.filter(({ x }) => x < studied.left + phone.studiedWidth);
    expect(daysUnderLabel.length).toBeGreaterThan(0);
    for (const day of daysUnderLabel) expect(studied.top + phone.studiedHeight).toBeLessThan(day.y - 11);
  });

  it.each([204, 223, 331])('ends below the caption before the first day studied on a %i px path', (height) => {
    const path = pathGeometry({ ...phone, height }, { ...content, days: [], daysLeft: null });
    expect(path.height).toBeGreaterThanOrEqual(path.caption.y + phone.captionHeight);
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
