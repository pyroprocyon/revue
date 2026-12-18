import { describe, expect, it } from 'vitest';
import { springPositions } from './sheetSpring';

describe('sheet spring', () => {
  it('starts where the finger let go and ends at rest', () => {
    const { positions } = springPositions(120, 0, 0, 0.35);
    expect(positions[0]).toBe(120);
    expect(positions.at(-1)).toBe(0);
    expect(Math.abs(positions.at(-2)!)).toBeLessThan(1);
  });

  it('returns without passing its resting place when the finger was still', () => {
    const { positions } = springPositions(120, 0, 0, 0.35);
    expect(Math.min(...positions)).toBeGreaterThanOrEqual(0);
  });

  it("keeps the finger's speed in the first frame", () => {
    const { positions } = springPositions(100, 600, 1800, 0.3);
    const firstFrameSpeed = (positions[1] - positions[0]) * 60;
    expect(firstFrameSpeed).toBeGreaterThan(1800);
    expect(firstFrameSpeed).toBeGreaterThan((springPositions(100, 600, 0, 0.3).positions[1] - 100) * 60);
  });
});
