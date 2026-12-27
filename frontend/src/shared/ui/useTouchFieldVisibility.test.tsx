import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useTouchFieldVisibility } from './useTouchFieldVisibility';

function PasswordForm({ paused }: Readonly<{ paused: boolean }>) {
  const form = useRef<HTMLFormElement>(null);
  useTouchFieldVisibility(form);
  return (
    <div inert={paused}>
      <form ref={form}>
        <input aria-label="Current password" />
      </form>
    </div>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  { outcome: 'scrolls to the focused field', paused: false, scrolls: 1 },
  { outcome: 'leaves a paused page where it is', paused: true, scrolls: 0 },
])('$outcome', ({ paused, scrolls }) => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => frames.push(frame));
  const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
  const { rerender } = render(<PasswordForm paused={false} />);
  screen.getByLabelText('Current password').focus();
  rerender(<PasswordForm paused={paused} />);
  expect(document.activeElement).toBe(screen.getByLabelText('Current password'));

  act(() => frames.splice(0).forEach((frame) => frame(0)));

  expect(scrollBy).toHaveBeenCalledTimes(scrolls);
});
