import { describe, expect, it } from 'vitest';
import { foilOf, followingLight, leanToward } from './foilLean';

const FRAME_MS = 16;

function framesUntilStill(light: ReturnType<typeof followingLight>) {
  const across = [light.spot().across];
  while (light.keepsMovingAfter(FRAME_MS)) across.push(light.spot().across);
  return [...across, light.spot().across];
}

describe('the light on an earned card', () => {
  it('glides to the finger without a jump, stays on the card, and glides back', () => {
    const light = followingLight();
    light.moveTo({ across: 3, down: -0.5 });
    const there = framesUntilStill(light);
    expect(light.spot()).toEqual({ across: 1, down: -0.5 });
    light.rest();
    const back = framesUntilStill(light);
    expect(light.spot()).toEqual({ across: 0, down: 0 });
    for (const path of [there, back])
      for (const [index, across] of path.slice(1).entries()) expect(Math.abs(across - path[index]!)).toBeLessThan(0.1);
  });

  it('leans the card away from the finger, and not at all at rest', () => {
    expect(leanToward({ across: 1, down: 1 })).toBe(' perspective(700px) rotateY(13.00deg) rotateX(-9.00deg)');
    expect(leanToward({ across: 0, down: 0 })).toBe('');
  });

  it('slides the foil’s colors and enlarges the sparkles nearest to it', () => {
    const card = document.createElement('div');
    card.innerHTML =
      '<i class="royal-foil-colors"></i><i class="royal-sparkle" style="--across: 0.1"></i><i class="royal-sparkle" style="--across: 0.9"></i>';
    foilOf(card)!.shine(-1);
    const [colors, near, far] = [...card.children].map((part) => (part as HTMLElement).style.transform);
    expect(colors).toBe('translateX(-26.00%)');
    expect([near, far]).toEqual(['scale(1.230)', 'scale(0.550)']);
    expect(foilOf(document.createElement('div'))).toBeUndefined();
  });
});
