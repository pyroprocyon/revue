import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TodayPath, type TodayPathProps } from './TodayPath';
import { pathGeometry } from './todayPathGeometry';

vi.mock('./todayPathGeometry', { spy: true });

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

const nothingStudied: TodayPathProps = {
  username: 'learner',
  day: 1,
  days: [],
  dueCards: 0,
  newCards: 0,
  hasRoomBelow: true,
  largeText: false,
};
const studiedToday = [{ date: '2026-12-26', studied: true }];
const showPath = (shown: Partial<TodayPathProps>) => render(<TodayPath {...nothingStudied} {...shown} />).container;
const picture = () => screen.getByRole('region', { name: 'Study days and next exam' });

it.each([
  ['cards due', { dueCards: 20, newCards: 10 }, '20', '20 cards due today'],
  ['one card due', { dueCards: 1 }, '1', '1 card due today'],
  ['only new cards', { newCards: 10 }, '10', '10 new cards today'],
  ['a finished day', { days: studiedToday, newCards: 10 }, '', 'Day 23 is yours!'],
  ['a finished day from an older server', { day: null, days: studiedToday }, '', 'Studied today'],
  ['a day without cards', {}, '', 'No cards due today'],
])('shows %s on today’s sun', (_, shown, count, caption) => {
  const path = showPath({ day: 23, ...shown });
  expect(path.querySelector('.today-marker')?.textContent).toBe(count);
  expect(path.querySelector('.today-path-caption')?.textContent).toBe(caption);
});

it.each([
  [8, 'sunset', 'Day 8Sunset'],
  [27, 'full-moon', 'Day 27Full Moon'],
])('draws the sky of day %i’s card and names its hour', (day, hour, label) => {
  const path = showPath({ day });
  expect(picture().dataset.hour).toBe(hour);
  expect(path.querySelector('.today-path-day')?.textContent).toBe(label.replace('Day', 'Study day Day'));
});

it('names no day when an older server doesn’t send its number', () => {
  expect(showPath({ day: null, dueCards: 3 }).textContent).not.toContain('Day');
});

it('moves the sun once when a day opens and once when it is studied, after the exams load', () => {
  const sunriseOf = (shown: Partial<TodayPathProps>) => {
    showPath({ day: 23, dueCards: 3, ...shown });
    const { sunrise } = picture().dataset;
    cleanup();
    return sunrise;
  };
  expect(sunriseOf({ examsLoading: true })).toBe('waiting');
  expect(sunriseOf({})).toBe('rising');
  expect(sunriseOf({})).toBeUndefined();
  expect(sunriseOf({ days: studiedToday })).toBe('rising');
  expect(sunriseOf({ days: studiedToday })).toBeUndefined();
  expect(sunriseOf({}), 'a cached Today from before the review').toBeUndefined();
  expect(sunriseOf({ day: 24 })).toBe('rising');
  expect(sunriseOf({ day: null })).toBeUndefined();
});

it.each([
  ['the first review', { days: studiedToday }],
  ['the next day', { day: 24 }],
])('moves the sun again when %s arrives while Today stays open', (_, next) => {
  const open = { ...nothingStudied, day: 23, dueCards: 3 };
  const today = render(<TodayPath {...open} />);
  today.unmount();
  const reopened = render(<TodayPath {...open} />);
  expect(picture().dataset.sunrise).toBeUndefined();
  reopened.rerender(<TodayPath {...open} {...next} />);
  expect(picture().dataset.sunrise).toBe('rising');
});

it('waits for slow exams for only one second', () => {
  vi.useFakeTimers();
  try {
    showPath({ day: 23, examsLoading: true });
    act(() => void vi.advanceTimersByTime(999));
    expect(picture().dataset.sunrise).toBe('waiting');
    act(() => void vi.advanceTimersByTime(1));
    expect(picture().dataset.sunrise).toBe('rising');
  } finally {
    vi.useRealTimers();
  }
});

it('starts at the last size when Today reopens', () => {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(390);
  const firstDrawnWidth = () => {
    vi.mocked(pathGeometry).mockClear();
    render(<TodayPath {...nothingStudied} />).unmount();
    return vi.mocked(pathGeometry).mock.calls[0][0].width;
  };
  expect(firstDrawnWidth()).toBe(0);
  expect(firstDrawnWidth()).toBe(390);
});
