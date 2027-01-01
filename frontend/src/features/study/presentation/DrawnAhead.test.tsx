import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';
import { DrawnAhead } from './DrawnAhead';

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const shown = () => document.querySelector<HTMLElement>('.drawn-ahead')?.dataset.drawing;

async function drawnFor(ms: number) {
  const drawn: string[] = [];
  for (let waited = 0; waited < ms; waited += 50) {
    await pass(50);
    const name = shown();
    if (name && name !== drawn.at(-1)) drawn.push(name);
  }
  return drawn;
}

function FocusedHeading() {
  return <h2 {...useFocusOnMount<HTMLHeadingElement>()}>You practiced 5 cards.</h2>;
}

describe('Drawing ahead while the student reads', () => {
  let safari: boolean;

  beforeEach(() => {
    safari = false;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('CSS', { supports: (property: string) => safari && property === 'hanging-punctuation' });
    Object.assign(Element.prototype, { animate: () => undefined });
  });

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'animate');
    Reflect.deleteProperty(document.body, 'getAnimations');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('draws each part once, one after another, hidden from everyone', async () => {
    const drawings = [
      { name: 'first', content: 'First' },
      { name: 'second', content: 'Second' },
    ];
    const { unmount } = render(<DrawnAhead drawings={drawings} />);
    await pass(500);
    const part = screen.getByText('First');
    expect(part.hasAttribute('inert')).toBe(true);
    expect(part.getAttribute('aria-hidden')).toBe('true');
    expect(await drawnFor(3000)).toEqual(['first', 'second']);

    unmount();
    render(<DrawnAhead drawings={drawings} />);
    expect(await drawnFor(3000)).toEqual([]);
  });

  it.each([
    ['a press', () => fireEvent.pointerDown(document.body)],
    ['a scroll inside the card', () => fireEvent.scroll(screen.getByText('A long answer'))],
  ])('stops at %s, and goes on after a rest', async (input, move) => {
    render(
      <>
        <p>A long answer</p>
        <DrawnAhead drawings={[{ name: `interrupted by ${input}`, content: 'Part' }]} />
      </>,
    );
    await pass(500);
    expect(shown()).toBeDefined();
    move();
    expect(shown()).toBeUndefined();
    await pass(300);
    expect(shown()).toBeUndefined();
    await pass(200);
    expect(shown()).toBeDefined();
  });

  it('waits longer with what most students never reach', async () => {
    render(<DrawnAhead drawings={[{ name: 'sheet', content: 'Sheet', rare: true }]} />);
    expect(await drawnFor(1500)).toEqual([]);
    expect(await drawnFor(1000)).toEqual(['sheet']);
  });

  it('waits for what moves on the screen, but not for a movement in the unseen part', async () => {
    const animate = (target: Element) =>
      Object.assign(document.body, {
        getAnimations: () => [
          { playState: 'running', effect: { target, getComputedTiming: () => ({ endTime: 600 }) } },
        ],
      });
    animate(document.body);
    render(<DrawnAhead drawings={[{ name: 'moving part', content: <i>Moves</i> }]} />);
    expect(await drawnFor(3000)).toEqual([]);

    Object.assign(document.body, { getAnimations: () => [] });
    await pass(300);
    animate(screen.getByText('Moves'));
    await pass(150);
    expect(shown()).toBe('moving part');
    await pass(400);
    expect(await drawnFor(1000)).toEqual([]);
  });

  it('leaves the focus on what the student reads', async () => {
    render(
      <>
        <button type="button">Show answer</button>
        <DrawnAhead drawings={[{ name: 'focused heading', content: <FocusedHeading /> }]} />
      </>,
    );
    const button = screen.getByRole('button', { name: 'Show answer' });
    button.focus();
    await pass(500);
    expect(shown()).toBe('focused heading');
    expect(document.activeElement).toBe(button);
  });

  it('draws nothing in Safari, or for a student who asked for less motion', async () => {
    safari = true;
    const drawings = [{ name: 'never', content: 'Never' }];
    const { unmount } = render(<DrawnAhead drawings={drawings} />);
    expect(await drawnFor(3000)).toEqual([]);
    unmount();

    safari = false;
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    render(<DrawnAhead drawings={drawings} />);
    expect(await drawnFor(3000)).toEqual([]);
  });
});
