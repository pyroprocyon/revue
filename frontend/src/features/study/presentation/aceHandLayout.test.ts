import { describe, expect, it } from 'vitest';
import { handShape, placeCard, placeShelfLight } from './aceHandLayout';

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

  it('stands every card on the shelf by its lowest corner', () => {
    for (const space of [phone, desktop]) {
      const { cardWidth } = handShape(space, 12);
      for (const position of [0, 5.5, 11]) {
        const lowestPoints = placesWith(space, 12, position).map(({ lift, scale, turn }) => {
          const cornerDrop = (cardWidth / 2) * scale * Math.sin((Math.abs(turn) * Math.PI) / 180);
          return cornerDrop - lift;
        });
        for (const lowest of lowestPoints) expect(lowest).toBeCloseTo(1);
      }
    }
  });

  it('puts the light under the front card, and turns it off halfway to the next one', () => {
    const shape = handShape(phone, 7);
    expect(placeShelfLight(shape, 6, 0)).toEqual({ x: placeCard(shape, 6, 6).x, strength: 1 });
    expect(placeShelfLight(shape, 5.75, 0).strength).toBeCloseTo(0.5);
    expect(placeShelfLight(shape, 5.5, 0).strength).toBe(0);
  });

  it('keeps the light on when a drag pulls the last or first card past the end', () => {
    const shape = handShape(phone, 7);
    expect(placeShelfLight(shape, 6.4, 0)).toEqual(placeShelfLight(shape, 6, 0));
    expect(placeShelfLight(shape, -0.4, 0)).toEqual(placeShelfLight(shape, 0, 0));
  });

  it('dims the light on a jump across several cards, but not on a move to the next card', () => {
    const shape = handShape(phone, 7);
    const strengthAt = (cardsPerMs: number) => placeShelfLight(shape, 3, cardsPerMs).strength;
    expect(strengthAt(-0.0055)).toBe(1);
    expect(strengthAt(0.0105)).toBeCloseTo(0.5);
    expect(strengthAt(-0.02)).toBe(0);
  });

  it('narrows the shelf for a few cards when there is room', () => {
    expect(handShape(desktop, 12).shelfWidth).toBeUndefined();
    expect(handShape(phone, 2).shelfWidth).toBeUndefined();
    expect(handShape(desktop, 2).shelfWidth).toBeLessThan(400);
    expect(handShape(phone, 1).shelfWidth).toBeLessThan(220);
    expect(handShape(phone, 0).shelfWidth).toBe(handShape(phone, 1).shelfWidth);
  });
});
