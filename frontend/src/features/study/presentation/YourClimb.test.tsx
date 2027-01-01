import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, renderApp } from '../../../test/renderApp';
import { reviewKeys } from '../../../shared/cache/queryKeys';
import type { Aces } from '../application/aces';
import { climbMemory } from '../../../test/climbMemory';

const PHONE_CARD_PX = 358;
const TODAY = '2026-12-16';
const scrollIntoView = vi.fn();

const semester: Aces = {
  today: TODAY,
  count: 190,
  resting: 12,
  cardsStarted: 620,
  daysStudied: 88,
  firstAceExpected: false,
  milestones: [
    { aces: 1, reachedOn: '2026-09-20' },
    { aces: 25, reachedOn: '2026-10-28' },
    { aces: 100, reachedOn: '2026-11-18' },
  ],
  cardsMissed: 0,
  jokersCaught: 0,
  bestJoker: null,
  longestMemory: null,
  memory: climbMemory({ today: TODAY, days: 100, fading: 64, fadedInRange: 152, safeBefore: 489 }),
  exams: [{ name: 'Pharmacology midterm', date: '2026-11-20' }],
};
const firstDay: Aces = {
  ...semester,
  count: 0,
  cardsStarted: 10,
  milestones: [],
  memory: climbMemory({ today: TODAY, days: 1, started: 10, nextFading: '2026-12-19' }),
  exams: [],
};

function serve(aces: () => Aces) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
      if (path === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
      return path === '/api/v1/me/aces' ? jsonResponse(200, aces()) : jsonResponse(404);
    }),
  );
}

async function openClimb(aces: Aces, path = '/wins') {
  serve(() => aces);
  const page = renderApp(path);
  const card = await screen.findByRole('region', { name: 'Your climb' });
  return { ...page, card, climb: within(card) };
}

type Card = Awaited<ReturnType<typeof openClimb>>['climb'];
function readout(card: Card) {
  const words = card.getByRole('status').cloneNode(true) as HTMLElement;
  words.querySelectorAll('[hidden]').forEach((each) => each.remove());
  return words.textContent.replace(/\s+/g, ' ').trim();
}
const row = (card: Card) => card.getByRole('slider', { name: 'Look back' });
const spoken = (card: Card) => row(card).getAttribute('aria-valuetext')?.replaceAll('\u00a0', ' ');
const press = (card: Card, key: string) => fireEvent.keyDown(row(card), { key });
const NOW = '64 cards slipping away Get them right and all 620 stay yours. 67 more are yours than 30 days ago';
const SPOKEN_NOW = 'Today, 556 cards still yours, 64 slipping away';
const pick = (card: Card, name: string) => fireEvent.click(card.getByRole('button', { name }));

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(PHONE_CARD_PX);
  Element.prototype.setPointerCapture = vi.fn();
  scrollIntoView.mockClear();
  Element.prototype.scrollIntoView = scrollIntoView;
});
afterEach(() => vi.restoreAllMocks());

describe('Your climb', () => {
  it('stays away without a card in study and with an older server', async () => {
    for (const memory of [null, undefined]) {
      serve(() => ({ ...firstDay, memory }));
      const { unmount } = renderApp('/wins');
      await screen.findByText(/Your first Ace is still face down/);
      expect(screen.queryByRole('region', { name: 'Your climb' })).toBeNull();
      expect(screen.getByText('10 cards started')).toBeDefined();
      unmount();
    }
  });

  it('starts with the learner’s cards, the day they slip away and the first Ace ahead', async () => {
    const { card, climb: words } = await openClimb(firstDay);
    expect(readout(words)).toBe('10 cards still yours They start to slip away on Saturday.');
    expect(words.getByText('First Ace')).toBeDefined();
    expect(words.queryByRole('button'), 'no time to choose yet').toBeNull();
    expect(card.querySelectorAll('.climb-ace-mark')).toHaveLength(1);
    press(words, 'ArrowLeft');
    expect(spoken(words), 'one bar has nothing to look back at').toBe('Today, 10 cards still yours, 0 slipping away');
  });

  it('opens on the cards that fade today, beside the safe ones of a month ago', async () => {
    const { climb: card } = await openClimb(semester);
    expect(readout(card)).toBe(NOW);
    expect(spoken(card)).toBe(SPOKEN_NOW);
  });

  it('promises only the cards that today can ask', async () => {
    const memory = climbMemory({ today: TODAY, days: 20, fading: 64, waiting: 2 });
    const { climb: card } = await openClimb({ ...semester, memory });
    expect(readout(card)).toContain('64 cards slipping away Get today’s 62 right and 618 stay yours.');
  });

  it('fills the rescue bar with each right answer, and counts safe cards once none is left', async () => {
    const after = (fading: number, waiting: number) =>
      openClimb({
        ...semester,
        memory: climbMemory({ today: TODAY, days: 20, fading, faded: 64, waiting }),
      });
    const filled = (card: HTMLElement) => card.querySelector<HTMLElement>('.climb-rescue-bar > i')!.style.width;
    const half = await after(32, 0);
    expect(readout(half.climb)).toBe('32 cards slipping away 32 of 64 caught in time today');
    expect(filled(half.card)).toBe('50%');
    half.unmount();
    const oneMissed = await after(1, 1);
    expect(readout(oneMissed.climb)).toBe('619 cards still yours 63 of 64 caught in time today');
    oneMissed.unmount();
    const all = await after(0, 0);
    expect(readout(all.climb)).toBe('620 cards still yours All 64 caught in time today');
    expect(filled(all.card)).toBe('100%');
  });

  it('shows the last 7 or 30 days on their own, with what was rescued in them', async () => {
    const { climb: card } = await openClimb(semester);
    const buttons = () => card.getAllByRole('button').map((each) => [each.textContent, each.ariaPressed]);
    expect(buttons(), 'no year before a year has passed').toEqual([
      ['7 days', 'false'],
      ['Month', 'false'],
      ['All', 'true'],
    ]);
    pick(card, 'Month');
    expect(readout(card)).toBe('64 cards slipping away 88 of 152 caught in time 67 more are yours than 30 days ago');
    expect(row(card).getAttribute('aria-valuemax')).toBe('10');
    press(card, 'ArrowLeft');
    expect(spoken(card)).toContain('Dec 11 to 13');

    pick(card, '7 days');
    expect(readout(card), 'the date is closed again').toBe(
      '64 cards slipping away 88 of 152 caught in time 67 more are yours than 7 days ago',
    );
    expect(row(card).getAttribute('aria-valuemax')).toBe('7');
    pick(card, 'All');
    expect(readout(card)).toBe(NOW);
  });

  it('moves with the arrow keys from now to the first date, and returns with Escape', async () => {
    const { climb: card } = await openClimb(semester);
    press(card, 'ArrowRight');
    expect(spoken(card)).toBe(SPOKEN_NOW);
    press(card, 'ArrowLeft');
    expect(spoken(card)).toBe('Nov 30 to Dec 13, 571 cards still yours, 30 slipping away, 60 of 90 caught in time');
    expect(readout(card)).toBe('571 cards still yours Nov 30 to Dec 13 60 of 90 caught in time');
    press(card, 'ArrowLeft');
    expect(spoken(card)).toBe(
      'Nov 16 to 29, 490 cards still yours, 25 slipping away, 50 of 75 caught in time, 100 Aces, Nov 18, Exam: Pharmacology midterm, Nov 20',
    );
    expect(readout(card)).toBe(
      '490 cards still yours Nov 16 to 29 50 of 75 caught in time 100 Aces, Nov 18 Pharmacology midterm',
    );
    press(card, 'ArrowDown');
    expect(spoken(card)).toContain('Nov 2 to 15');
    press(card, 'ArrowUp');
    expect(spoken(card)).toContain('Nov 16 to 29');
    press(card, 'Home');
    press(card, 'ArrowLeft');
    expect(row(card).getAttribute('aria-valuenow')).toBe('1');
    expect(spoken(card)).toContain('Sep 7 to 20');
    press(card, 'End');
    expect(spoken(card)).toBe(SPOKEN_NOW);
    press(card, 'Home');
    press(card, 'Escape');
    expect(spoken(card)).toBe(SPOKEN_NOW);
  });

  it('says how many were fading on a day without a rescue', async () => {
    const memory = climbMemory({ today: TODAY, days: 100, fading: 64 });
    const skipped = memory.week!.row.bars.map((bar, index) => (index === 1 ? { ...bar, fading: 32, faded: 32 } : bar));
    const week = { ...memory.week!, row: { ...memory.week!.row, bars: skipped } };
    const { climb: card } = await openClimb({ ...semester, memory: { ...memory, week } });
    pick(card, '7 days');
    press(card, 'Home');
    press(card, 'ArrowRight');
    expect(readout(card)).toMatch(/Dec 11 32 slipping away$/);
  });

  it('marks a recent exam on today’s bar without naming it beside the cards', async () => {
    const exams = [...semester.exams!, { name: 'Ethics quiz', date: '2026-12-15' }, { name: 'Finals', date: TODAY }];
    const { climb: card } = await openClimb({ ...semester, exams });
    expect(readout(card)).toBe(NOW);
    expect(spoken(card)).toBe(SPOKEN_NOW);
    expect(row(card).querySelectorAll('.climb-exam-mark:not([visibility])')).toHaveLength(2);
  });

  it('ends with the quote of the day, and leaves out an unknown year', async () => {
    const quoteOf = (card: HTMLElement) => card.querySelector('figure')?.textContent;
    const text = 'Few things are impossible to diligence and skill.';
    const known = await openClimb({ ...semester, quote: { text, author: 'Samuel Johnson', year: 1759 } });
    expect(quoteOf(known.card)).toBe(`“${text}”Samuel Johnson, 1759`);
    known.unmount();
    const ancient = await openClimb({ ...semester, quote: { text, author: 'Seneca', year: null } });
    expect(quoteOf(ancient.card)).toBe(`“${text}”Seneca`);
    ancient.unmount();
    expect(quoteOf((await openClimb(semester)).card), 'an older server sends none').toBeUndefined();
  });

  it('marks exams and Ace milestones at the foot of their bars, and the open exam', async () => {
    const { climb: card } = await openClimb(semester);
    const marks = (selector: string) => row(card).querySelectorAll(selector);
    expect(marks('.climb-ace-mark')).toHaveLength(3);
    expect(marks('.climb-exam-mark:not([visibility])')).toHaveLength(1);
    expect(marks('.climb-exam-mark[data-shown]')).toHaveLength(0);
    press(card, 'ArrowLeft');
    press(card, 'ArrowLeft');
    expect(spoken(card)).toContain('Exam: Pharmacology midterm');
    expect(marks('.climb-exam-mark[data-shown]')).toHaveLength(1);
  });

  it('opens the bar under a tap, and goes back with a second tap or a tap on today’s bar', async () => {
    const { climb: card } = await openClimb(semester);
    const tapAt = (clientX: number) => {
      fireEvent.pointerDown(row(card), { button: 0, clientX });
      fireEvent.pointerUp(row(card), { clientX });
    };
    tapAt(PHONE_CARD_PX);
    expect(readout(card), 'today is already shown').toBe(NOW);

    tapAt(0);
    expect(readout(card)).toContain('Sep 7 to 20');
    tapAt(0);
    expect(readout(card)).toBe(NOW);

    tapAt(0);
    tapAt(PHONE_CARD_PX);
    expect(readout(card)).toBe(NOW);

    tapAt(0);
    const title = screen.getByRole('heading', { level: 1 });
    fireEvent.pointerDown(title);
    fireEvent.pointerUp(title);
    fireEvent.click(title);
    expect(readout(card), 'a tap outside keeps the date open').toContain('Sep 7 to 20');
  });

  it('follows a drag, and goes back when the browser takes the finger over', async () => {
    const { climb: card } = await openClimb(semester);
    const slider = row(card);
    fireEvent.pointerDown(slider, { button: 0, clientX: 340 });
    fireEvent.pointerMove(slider, { buttons: 1, clientX: 337 });
    expect(spoken(card)).toBe(SPOKEN_NOW);
    fireEvent.pointerMove(slider, { buttons: 1, clientX: 0 });
    expect(readout(card)).toContain('Sep 7 to 20');
    fireEvent.pointerCancel(slider);
    expect(spoken(card)).toBe(SPOKEN_NOW);
    fireEvent.pointerMove(slider, { buttons: 1, clientX: 100 });
    expect(spoken(card), 'the finger is gone').toBe(SPOKEN_NOW);
  });

  it('forgets a press that ended outside the row', async () => {
    const { climb: card } = await openClimb(semester);
    fireEvent.pointerDown(row(card), { button: 0, clientX: 340 });
    fireEvent.pointerMove(row(card), { buttons: 0, clientX: 300 });
    fireEvent.pointerMove(row(card), { buttons: 1, clientX: 100 });
    expect(spoken(card)).toBe(SPOKEN_NOW);
  });

  it('leaves the shortcuts of the browser alone', async () => {
    const { climb: card } = await openClimb(semester);
    for (const shortcut of [{ altKey: true }, { metaKey: true }, { ctrlKey: true }])
      expect(fireEvent.keyDown(row(card), { key: 'ArrowLeft', ...shortcut })).toBe(true);
    expect(spoken(card)).toBe(SPOKEN_NOW);
  });

  it('announces a choice once: as the row’s own value, or in the words above it', async () => {
    const { climb: card } = await openClimb(semester);
    const live = () => card.getByRole('status').getAttribute('aria-live');
    expect(live()).toBe('polite');
    act(() => row(card).focus());
    expect(live()).toBe('off');
    act(() => row(card).blur());
    expect(live()).toBe('polite');
  });

  it('keeps the chosen date when fresh counts arrive', async () => {
    let aces = semester;
    serve(() => aces);
    const { queryClient } = renderApp('/wins');
    const card = within(await screen.findByRole('region', { name: 'Your climb' }));
    press(card, 'ArrowLeft');
    aces = { ...semester, memory: climbMemory({ today: TODAY, days: 100, fading: 0, faded: 64 }) };
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: reviewKeys.aces('learner') });
      // React Query tells the screen about the answer on a later timer.
      await new Promise((resolve) => setTimeout(resolve));
    });
    expect(readout(card)).toContain('Nov 30 to Dec 13');
    press(card, 'Escape');
    expect(readout(card)).toContain('620 cards still yours All 64 caught in time today');
  });

  it('goes back to the whole climb when fresh counts no longer offer the picked range', async () => {
    let aces = semester;
    serve(() => aces);
    const { queryClient } = renderApp('/wins');
    const card = within(await screen.findByRole('region', { name: 'Your climb' }));
    pick(card, 'Month');
    aces = { ...semester, memory: climbMemory({ today: TODAY, days: 20, fading: 64 }) };
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: reviewKeys.aces('learner') });
      // React Query tells the screen about the answer on a later timer.
      await new Promise((resolve) => setTimeout(resolve));
    });
    expect(card.queryByRole('button', { name: 'Month' })).toBeNull();
    expect(card.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('takes the focus from the title when the link on Today opened it, and not otherwise', async () => {
    const plain = await openClimb(semester);
    expect(document.activeElement).not.toBe(plain.card);
    expect(scrollIntoView).not.toHaveBeenCalled();
    plain.unmount();

    const linked = await openClimb(semester, '/wins#your-climb');
    expect(document.activeElement).toBe(linked.card);
    expect(scrollIntoView).toHaveBeenCalled();
  });
});
