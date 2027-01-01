import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  drawCrossingAhead,
  drawLightAhead,
  enterCard,
  forgetPressedCard,
  noteCardLeft,
  rememberPressedCard,
} from './cardLight';

const animated: { element: Element; frames: Keyframe[] }[] = [];

function addCard() {
  const frame = document.createElement('div');
  frame.innerHTML = `<div><section class="review-face review-front"><h2>Question</h2></section></div>
    <button data-rating="good">Good</button>`;
  document.body.append(frame);
  const button = frame.querySelector('button')!;
  frame.getBoundingClientRect = () => new DOMRect(20, 80, 350, 475);
  button.getBoundingClientRect = () => new DOMRect(120, 690, 80, 60);
  return { frame, button };
}

function rateAndEnterNextCard() {
  const old = addCard();
  rememberPressedCard(old.frame, old.button);
  noteCardLeft(old.frame);
  old.frame.remove();
  const next = addCard();
  return { next, stop: enterCard(next.frame) };
}

describe('The light after a rating', () => {
  beforeEach(() => {
    animated.length = 0;
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    Element.prototype.animate = vi.fn(function (this: Element, frames: Keyframe[]) {
      animated.push({ element: this, frames });
      return { finished: new Promise(() => {}), cancel: vi.fn(), finish: vi.fn() } as unknown as Animation;
    }) as typeof Element.prototype.animate;
  });

  afterEach(() => {
    forgetPressedCard();
    document.body.replaceChildren();
    Reflect.deleteProperty(Element.prototype, 'animate');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('uncovers the next card in the color of the pressed rating, and is gone once stopped', () => {
    const { next, stop } = rateAndEnterNextCard();

    expect(next.frame.querySelector<HTMLElement>('.card-light')?.dataset.light).toBe('good');
    expect(next.frame.querySelector('.card-light-old')).not.toBeNull();
    stop?.();
    expect(next.frame.querySelector('[class*="card-light"]')).toBeNull();
  });

  it('moves only transform and opacity, so a busy page cannot make it stutter', () => {
    rateAndEnterNextCard();

    const moved = new Set(animated.flatMap(({ frames }) => frames.flatMap((frame) => Object.keys(frame))));
    moved.delete('offset');
    expect([...moved].sort()).toEqual(['opacity', 'transform']);
  });

  it('keeps the card still while the circle around it grows', () => {
    rateAndEnterNextCard();

    const scales = (name: string) =>
      animated
        .find(({ element }) => element.className === name)!
        .frames.map(({ transform }) => Number.parseFloat(String(transform).slice('scale('.length)));
    const inner = scales('card-light-still');
    for (const [step, outer] of scales('card-light-window').entries()) expect(outer * inner[step]).toBeCloseTo(1);
  });

  it('shows no light for a first card, a rating that was not saved, or a card that took over a second to load', () => {
    expect(enterCard(addCard().frame)).toBeNull();

    const edited = addCard();
    rememberPressedCard(edited.frame, edited.button);
    noteCardLeft(edited.frame);
    forgetPressedCard();
    expect(enterCard(addCard().frame)).toBeNull();

    vi.useFakeTimers({ toFake: ['performance'] });
    const slow = addCard();
    rememberPressedCard(slow.frame, slow.button);
    noteCardLeft(slow.frame);
    vi.advanceTimersByTime(1001);
    expect(enterCard(addCard().frame)).toBeNull();
  });

  it('only fades the edge for a learner who asked for less motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { next } = rateAndEnterNextCard();

    expect(next.frame.querySelector('.card-light-old')).toBeNull();
    expect(animated.flatMap(({ frames }) => frames.flatMap((frame) => Object.keys(frame)))).not.toContain('transform');
  });

  it('draws every part of the light ahead on copies, and leaves the card and a pressed rating alone', () => {
    const { frame, button } = addCard();
    const answer = document.createElement('section');
    answer.className = 'review-face review-back';
    frame.firstElementChild!.append(answer);
    const before = frame.innerHTML;
    rememberPressedCard(frame, button);
    const ghost = document.createElement('div');
    const paused = { pause: vi.fn(), currentTime: 0 };
    Object.assign(ghost, { getAnimations: () => [paused] });
    document.body.append(ghost);

    drawLightAhead(frame, ghost);
    const partsIn = (element: Element) =>
      [...element.querySelectorAll('[class*="card-light-"]')].map(({ classList }) => classList[classList.length - 1]);
    expect(partsIn(ghost)).toEqual([
      'card-light-floor',
      'card-light-old',
      'card-light-window',
      'card-light-still',
      'card-light-new',
      'card-light-edge',
      'card-light-front',
    ]);
    expect(paused.pause).toHaveBeenCalled();
    expect(paused.currentTime).toBeGreaterThan(300);

    drawCrossingAhead(frame, ghost);
    expect(partsIn(ghost)).toEqual(['card-light-old', 'card-light-window', 'card-light-still', 'card-light-new']);

    expect(frame.innerHTML).toBe(before);
    noteCardLeft(frame);
    expect(enterCard(addCard().frame)).not.toBeNull();
  });
});
