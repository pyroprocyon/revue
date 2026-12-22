import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TodayPath } from './TodayPath';
import { pathGeometry } from './todayPathGeometry';

vi.mock('./todayPathGeometry', { spy: true });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('starts at the last size when Today reopens', () => {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(390);
  const firstDrawnWidth = () => {
    vi.mocked(pathGeometry).mockClear();
    render(<TodayPath days={[]} dueCards={3} largeText={false} />).unmount();
    return vi.mocked(pathGeometry).mock.calls[0][0].width;
  };
  expect(firstDrawnWidth()).toBe(0);
  expect(firstDrawnWidth()).toBe(390);
});
