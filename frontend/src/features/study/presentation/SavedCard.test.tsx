import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InteractionPausedContext } from '../../../shared/ui/FocusRequestContext';
import type { AnswerTimes } from '../application/reviews';
import { SavedCard } from './SavedCard';

const card = {
  id: '23',
  question: 'What do plants need?',
  answer: 'Water',
  explanation: null,
  memoryHook: null,
  source: null,
  setTitle: 'Plant life',
  publisherName: 'Revue',
  contentVersion: 1,
  version: 0,
};

/** A card inside the session check, as the account layout draws it. */
function studyCard({ checking = false } = {}) {
  const rated: AnswerTimes[] = [];
  const cardDuring = (sessionCheck: boolean, contentVersion: number) => (
    <InteractionPausedContext value={sessionCheck}>
      <SavedCard
        key={contentVersion}
        card={card}
        position={{ index: 0, total: 1 }}
        renderControls={(_, timesAtRating) => (
          <button type="button" onClick={() => rated.push(timesAtRating())}>
            Rate
          </button>
        )}
      />
    </InteractionPausedContext>
  );
  const view = render(cardDuring(checking, 1));
  return {
    check: (running: boolean) => view.rerender(cardDuring(running, 1)),
    showEdited: () => view.rerender(cardDuring(false, 2)),
    rate() {
      fireEvent.click(screen.getByRole('button', { name: 'Rate' }));
      return rated.at(-1);
    },
  };
}

function wait(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

const reveal = (button = 'Show answer') => fireEvent.click(screen.getByRole('button', { name: button }));

function setPageVisibility(state: DocumentVisibilityState) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  fireEvent(document, new Event('visibilitychange'));
}

describe('answer times', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout', 'Date'] });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each(['Show answer', 'I don’t know'])('measures both parts of the card after %s', (button) => {
    const study = studyCard();
    wait(4_200.4);
    reveal(button);
    wait(7_500);
    expect(study.rate()).toEqual({ revealMs: 4_200, ratingMs: 7_500, answerTyped: false });
  });

  it('caps each time at five minutes', () => {
    const study = studyCard();
    wait(300_001);
    reveal();
    wait(900_000);
    expect(study.rate()).toMatchObject({ revealMs: 300_000, ratingMs: 300_000 });
  });

  it('drops only the part during which the page was hidden', () => {
    const study = studyCard();
    setPageVisibility('hidden');
    setPageVisibility('visible');
    reveal();
    wait(800);
    expect(study.rate()).toMatchObject({ revealMs: null, ratingMs: 800 });
  });

  it('keeps the reveal time when the page is hidden after it', () => {
    const study = studyCard();
    wait(3_000);
    reveal();
    setPageVisibility('hidden');
    setPageVisibility('visible');
    expect(study.rate()).toMatchObject({ revealMs: 3_000, ratingMs: null });
  });

  it('drops the time of a card that appeared while the page was already hidden', () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const study = studyCard();
    wait(60_000);
    setPageVisibility('visible');
    reveal();
    expect(study.rate()).toMatchObject({ revealMs: null, ratingMs: 0 });
  });

  it.each(['blur', 'focus'] as const)('drops the time after a window %s while the page stays visible', (event) => {
    const study = studyCard();
    fireEvent(window, new Event(event));
    wait(2_000);
    reveal();
    wait(500);
    expect(study.rate()).toMatchObject({ revealMs: null, ratingMs: 500 });
  });

  it('keeps the time when focus moves inside the page, as when the answer field opens', () => {
    const study = studyCard();
    const field = screen.getByLabelText('Your answer (optional)');
    act(() => field.focus());
    act(() => field.blur());
    wait(2_000);
    reveal();
    expect(study.rate()).toMatchObject({ revealMs: 2_000 });
  });

  it.each([
    { lasts: 1_000, revealMs: 3_000 },
    { lasts: 1_001, revealMs: null },
  ])('counts from the mount when the opening session check lasts $lasts ms: $revealMs', ({ lasts, revealMs }) => {
    const study = studyCard({ checking: true });
    wait(lasts);
    study.check(false);
    wait(3_000 - lasts);
    reveal();
    wait(400);
    expect(study.rate()).toMatchObject({ revealMs, ratingMs: 400 });
  });

  it('drops the current part when a session check starts while the card is open', () => {
    const study = studyCard();
    wait(1_000);
    study.check(true);
    study.check(false);
    reveal();
    wait(600);
    expect(study.rate()).toMatchObject({ revealMs: null, ratingMs: 600 });
    study.check(true);
    study.check(false);
    expect(study.rate()).toMatchObject({ revealMs: null, ratingMs: null });
  });

  it('drops only the rating time when the session check starts after the reveal', () => {
    const study = studyCard({ checking: true });
    wait(200);
    study.check(false);
    wait(800);
    reveal();
    study.check(true);
    study.check(false);
    expect(study.rate()).toMatchObject({ revealMs: 1_000, ratingMs: null });
  });

  it('keeps timing the rating from the first reveal while the learner rereads the question', () => {
    const study = studyCard();
    wait(2_000);
    reveal();
    wait(1_000);
    fireEvent.click(screen.getByRole('button', { name: 'Back to question' }));
    wait(1_000);
    fireEvent.click(screen.getByRole('button', { name: 'Back to answer' }));
    wait(1_000);
    expect(study.rate()).toMatchObject({ revealMs: 2_000, ratingMs: 3_000 });
  });

  it('starts over when the card shows again with edited text', () => {
    const study = studyCard();
    fireEvent.change(screen.getByLabelText('Your answer (optional)'), { target: { value: 'Sunlight' } });
    wait(5_000);
    reveal();
    wait(5_000);
    study.showEdited();
    wait(700);
    reveal();
    wait(300);
    expect(study.rate()).toEqual({ revealMs: 700, ratingMs: 300, answerTyped: false });
  });

  it.each([
    { draft: 'Water', answerTyped: true },
    { draft: ' \n ', answerTyped: false },
  ])('says whether "$draft" counts as a typed answer', ({ draft, answerTyped }) => {
    const study = studyCard();
    fireEvent.change(screen.getByLabelText('Your answer (optional)'), { target: { value: draft } });
    reveal('I don’t know');
    expect(study.rate()).toMatchObject({ answerTyped });
  });
});
