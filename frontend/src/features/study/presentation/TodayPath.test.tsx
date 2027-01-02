import type { ReactElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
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
  newCardsLeft: false,
  hasRoomBelow: true,
  largeText: false,
};
const studiedToday = [{ date: '2026-12-26', studied: true }];
const renderPath = (path: ReactElement) => render(path, { wrapper: MemoryRouter });
const showPath = (shown: Partial<TodayPathProps>) => renderPath(<TodayPath {...nothingStudied} {...shown} />).container;
const picture = () => screen.getByRole('region', { name: 'Study days and next exam' });

it.each([
  ['cards due', { dueCards: 20, newCards: 10 }, '20', '20 cards due today'],
  ['one card due', { dueCards: 1 }, '1', '1 card due today'],
  ['only new cards', { newCards: 10 }, '10', '10 new cards today'],
  ['a finished day', { days: studiedToday }, '', 'All clear'],
  ['a finished day with new cards left', { days: studiedToday, newCardsLeft: true }, '', undefined],
  ['a day without cards', {}, '', 'No cards due today'],
])('shows %s on today’s sun', (_, shown, count, caption) => {
  const path = showPath({ day: 23, ...shown });
  expect(path.querySelector('.today-marker')?.textContent).toBe(count);
  expect(path.querySelector('.today-path-caption')?.textContent).toBe(caption);
});

it.each([
  ['cards due', { dueCards: 20 }, 'Day 23 · 20 cards due today'],
  ['a finished day', { days: studiedToday }, 'Day 23 · All clear'],
  ['a finished day with new cards left', { days: studiedToday, newCardsLeft: true }, 'Day 23'],
])('says it below the sky with large text: %s', (_, shown, words) => {
  const path = showPath({ day: 23, largeText: true, reviewed: '152 quiz cards reviewed', ...shown });
  expect(path.querySelector('.today-path-due')?.textContent).toBe(words);
  expect(screen.queryByText('152 quiz cards reviewed')).toBeNull();
});

it.each([
  [8, 'sunset'],
  [27, 'full-moon'],
])('draws the sky of day %i’s card', (day, hour) => {
  showPath({ day });
  expect(picture().dataset.hour).toBe(hour);
});

it('names the sky of day 1 until its first rating, then opens the study history', () => {
  const path = showPath({ day: 1 });
  expect(path.querySelector('.today-path-day')?.textContent).toBe('Study day Day 1First Light');
  expect(screen.queryByRole('link')).toBeNull();
  cleanup();

  for (const studied of [{ day: 1, days: studiedToday }, { day: 2 }]) {
    const preloadWins = vi.fn();
    showPath({ ...studied, preloadWins });
    const link = screen.getByRole('link', { name: `Study day ${studied.day}, See your climb` });
    expect(link.getAttribute('href')).toBe('/wins#your-climb');
    expect(preloadWins).not.toHaveBeenCalled();
    fireEvent.pointerEnter(link);
    expect(preloadWins).toHaveBeenCalledOnce();
    cleanup();
  }
});

it('keeps the link’s name when only its number and arrow fit', async () => {
  const { pathGeometry: place } = await vi.importActual<typeof import('./todayPathGeometry')>('./todayPathGeometry');
  for (const besideExam of [true, false]) {
    vi.mocked(pathGeometry).mockImplementation((...space) => {
      const path = place(...space);
      return { ...path, dayLabel: { ...path.dayLabel, besideExam } };
    });
    const path = showPath({ day: 1097 });
    expect(screen.getByRole('link', { name: 'Study day 1,097, See your climb' })).toBeDefined();
    expect(path.querySelector('.today-path-day-arrow') !== null, 'the arrow beside the number').toBe(!besideExam);
    cleanup();
  }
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
  const today = renderPath(<TodayPath {...open} />);
  today.unmount();
  const reopened = renderPath(<TodayPath {...open} />);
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
    renderPath(<TodayPath {...nothingStudied} />).unmount();
    return vi.mocked(pathGeometry).mock.calls[0][0].width;
  };
  expect(firstDrawnWidth()).toBe(0);
  expect(firstDrawnWidth()).toBe(390);
});
