import { describe, expect, it } from 'vitest';
import { handShape, placeCard } from './aceHandLayout';

const phone = { width: 358, height: 204 };
const desktop = { width: 846, height: 296 };
const placesWith = (space: typeof phone, count: number, position: number) => {
  const shape = handShape(space, count);
  return Array.from({ length: count }, (_, index) => placeCard(shape, index, position));
};

describe('the hand of cards', () => {
  it.each([
    ['phone', phone, 5],
    ['desktop', desktop, 9],
  ])('shows the cards nearest the front that fit a %s', (_, space, cards) => {
    for (const position of [0, 6, 11]) {
      const visible = placesWith(space, 12, position).map(({ opacity }) => opacity > 0);
      expect(visible.filter(Boolean)).toHaveLength(cards);
      expect(visible[position]).toBe(true);
    }
  });

  it('keeps every visible card inside the space', () => {
    for (const space of [phone, desktop, { width: 280, height: 152 }]) {
      const cardWidth = (space.height * 0.93 * 5) / 7;
      for (let position = 0; position <= 11; position += 1) {
        const shown = placesWith(space, 12, position).filter(({ opacity }) => opacity > 0.5);
        for (const { x } of shown) expect(Math.abs(x) + cardWidth / 2).toBeLessThanOrEqual(space.width / 2);
      }
    }
  });

  it('gives only the front card its words, and both cards halfway between two', () => {
    const worded = (position: number) => placesWith(phone, 7, position).map(({ frontText }) => frontText > 0);
    expect(worded(6)).toEqual([false, false, false, false, false, false, true]);
    expect(worded(5.5)).toEqual([false, false, false, false, false, true, true]);
  });

  it('narrows the shelf for a few cards when there is room', () => {
    expect(handShape(desktop, 12).shelfWidth).toBeUndefined();
    expect(handShape(phone, 2).shelfWidth).toBeUndefined();
    expect(handShape(desktop, 2).shelfWidth).toBeLessThan(400);
    expect(handShape(phone, 1).shelfWidth).toBeLessThan(220);
    expect(handShape(phone, 0).shelfWidth).toBe(handShape(phone, 1).shelfWidth);
  });
});
