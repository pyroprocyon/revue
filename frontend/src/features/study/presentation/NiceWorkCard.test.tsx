import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { NiceWorkCard } from './NiceWorkCard';

const openLibrary = { to: '/library', label: 'Open Library', startsCards: false, describedByMessage: false };

function openToday(username: string, day: number | null) {
  cleanup();
  render(
    <MemoryRouter>
      <NiceWorkCard username={username} day={day} nextReviewDate={null} action={openLibrary} />
    </MemoryRouter>,
  );
  return screen.getByRole('region', { name: 'Nice work today!' }).querySelector<HTMLElement>('.fireworks-sky')!;
}

// jsdom has no AnimationEvent, so React listens for the prefixed name there.
const endAnimation = (sky: HTMLElement, animationName: string) =>
  fireEvent(sky, Object.assign(new Event('webkitAnimationEnd', { bubbles: true }), { animationName }));

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it('plays the fireworks once a day for each learner', () => {
  endAnimation(openToday('ana', 23), 'firework-climb');
  expect(openToday('ana', 23).dataset.playing).toBeUndefined();
  expect(openToday('ben', 23).dataset.playing).toBe('true');
  expect(openToday('ana', 24).dataset.playing).toBe('true');
});

it('plays again for a learner who left before the first firework opened', () => {
  openToday('ana', 23);
  expect(openToday('ana', 23).dataset.playing).toBe('true');
});

it('ends the show with its last firework, even while a button still fades under the mouse', () => {
  const sky = openToday('ana', 23);
  const firework = { animationName: 'firework-open' };
  const fade = { transitionProperty: 'opacity' };
  const getAnimations = vi.fn(() => [firework, fade] as unknown as Animation[]);
  Object.assign(sky, { getAnimations });
  endAnimation(sky, 'firework-open');
  expect(sky.dataset.playing).toBe('true');

  getAnimations.mockReturnValue([fade] as unknown as Animation[]);
  endAnimation(sky, 'firework-open');
  expect(sky.dataset.playing).toBeUndefined();
});

it('keeps the fireworks still when an older server sends no study day', () => {
  expect(openToday('ana', null).dataset.playing).toBeUndefined();
});

it('keeps the fireworks still when the browser blocks storage, so they never play on every visit', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  expect(openToday('ana', 23).dataset.playing).toBeUndefined();
});
