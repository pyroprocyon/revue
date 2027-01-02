import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { dayCardScene } from './dayCardScene';
import { TodaySky } from './TodaySky';
import { pathGeometry } from './todayPathGeometry';

const NIGHT_BY_THE_SEA = 24;
const MAST_TOP = 104.5;
const HULL = { left: 91, right: 118 };

it.each([
  [686, 172, 'phone', true],
  [576, 260, 'tablet', false],
  [1030, 262, 'desktop', true],
] as const)('keeps every star off the boat in a %i by %i scene', (width, height, layout, roomy) => {
  const path = pathGeometry(
    {
      width,
      height,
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
    },
    { layout, shortScreen: height < 200, roomy, days: [], cardsAreDue: true, hasDestination: true, daysLeft: 8 },
  );
  const { container } = render(
    <TodaySky scene={dayCardScene(NIGHT_BY_THE_SEA)} width={width} path={{ ...path, height }} />,
  );
  const numbersIn = (part: Element) =>
    part
      .getAttribute('transform')!
      .match(/-?[\d.]+/g)!
      .map(Number);
  const [boatX, boatY, mirroredScale, scale] = numbersIn(container.querySelector('g[transform]')!);
  const boat = {
    left: boatX + HULL.right * mirroredScale,
    right: boatX + HULL.left * mirroredScale,
    top: boatY + MAST_TOP * scale,
  };
  const stars = [...container.querySelectorAll('[fill="var(--day-star)"]')].map(numbersIn);
  expect(stars.length).toBeGreaterThan(2);
  expect(stars.filter(([x, y]) => x > boat.left && x < boat.right && y > boat.top - 6)).toEqual([]);
});
