import { readFileSync } from 'node:fs';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BrandMark } from './BrandMark';

function artwork(svg: Element) {
  return Array.from(svg.querySelectorAll('path'), (path) => {
    const gradientId = /^url\(#(.+)\)$/.exec(path.getAttribute('fill') ?? '')?.[1] ?? '';
    const gradient = Array.from(svg.querySelectorAll('linearGradient')).find(({ id }) => id === gradientId);
    return {
      shape: path.getAttribute('d'),
      transform: path.getAttribute('transform'),
      line: ['gradientUnits', 'x1', 'y1', 'x2', 'y2'].map((name) => gradient?.getAttribute(name)),
      stops: Array.from(gradient?.children ?? [], (stop) => [
        stop.getAttribute('offset'),
        stop.getAttribute('stop-color'),
      ]),
    };
  });
}

describe('BrandMark', () => {
  it('draws the favicon artwork immediately without loading an image', () => {
    const favicon = new DOMParser().parseFromString(readFileSync('public/favicon.svg', 'utf8'), 'image/svg+xml');
    const { container } = render(<BrandMark />);
    const mark = container.querySelector('svg')!;

    expect(mark.getAttribute('aria-hidden')).toBe('true');
    expect(mark.getAttribute('focusable')).toBe('false');
    const expected = artwork(favicon.documentElement);
    expect(expected.map(({ stops }) => stops.length)).toEqual([2, 2]);
    expect(artwork(mark)).toEqual(expected);
  });

  it('keeps the colors of one logo when another on the page is hidden', () => {
    const { container } = render(
      <>
        <BrandMark />
        <BrandMark />
      </>,
    );
    const ids = Array.from(container.querySelectorAll('linearGradient'), ({ id }) => id);

    expect(new Set(ids).size).toBe(4);
  });
});
