export const STAR_OUTLINE = 'M0 -5 C.5 -1.2 1.2 -.5 5 0 1.2 .5 .5 1.2 0 5 -.5 1.2 -1.2 .5 -5 0 -1.2 -.5 -.5 -1.2 0 -5Z';

export function turnsAround(count: number) {
  return Array.from({ length: count }, (_, index) => (index * 360) / count);
}
