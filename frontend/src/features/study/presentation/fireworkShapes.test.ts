import { expect, it } from 'vitest';
import { showOfDay } from './fireworkShapes';

const THREE_YEARS = Array.from({ length: 1095 }, (_, index) => index + 1);
const shows = THREE_YEARS.map((day) => showOfDay(day, true));

it('mixes six ready-made fireworks into a different show on every day for three years', () => {
  const fireworks = shows.flatMap((show) => show.fireworks);
  expect(new Set(fireworks.map(({ shells }) => shells)).size).toBe(6);
  const phoneShows = shows.map((show) =>
    show.fireworks
      .filter(({ wideOnly }) => !wideOnly)
      .map(({ kind, inks, left, size }) => `${kind} ${inks.main.body} ${left.toFixed(0)} ${size.toFixed(1)}`)
      .join(),
  );
  expect(new Set(phoneShows).size).toBe(THREE_YEARS.length);
});

it('draws the same show on every visit of a day', () => {
  expect(showOfDay(23, true)).toEqual(showOfDay(23, true));
});

it('leaves out only the two extra fireworks where a card has no room for them', () => {
  const { fireworks, finale } = showOfDay(23, true);
  expect(showOfDay(23, false)).toEqual({ fireworks: fireworks.filter(({ wideOnly }) => !wideOnly), finale });
});

it('uses each firework once in a show, so its reflection finds the right shapes', () => {
  for (const { fireworks } of shows) expect(new Set(fireworks.map(({ kind }) => kind)).size).toBe(5);
});

it('ends each day with a different kind of firework than the day before, after all the others have launched', () => {
  shows.forEach(({ fireworks, finale }, index) => {
    expect(finale.kind).not.toBe(shows[index - 1]?.finale.kind);
    const otherLaunches = fireworks.filter((firework) => firework !== finale).map(({ delayMs }) => delayMs);
    expect(Math.max(...otherLaunches)).toBeLessThan(finale.delayMs);
  });
});

it('keeps purple and indigo out of every firework', () => {
  const colors = shows.flatMap(({ fireworks }) =>
    fireworks.flatMap(({ inks }) => Object.values(inks).flatMap((ink) => Object.values(ink))),
  );
  const hues = colors.map((color) => Number(/ (\d+)\)$/.exec(color)?.[1]));
  expect(Math.min(...hues)).toBeGreaterThanOrEqual(20);
  expect(Math.max(...hues)).toBeLessThanOrEqual(235);
});
