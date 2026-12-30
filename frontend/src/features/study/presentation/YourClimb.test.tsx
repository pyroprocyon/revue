import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, renderApp } from '../../../test/renderApp';
import { reviewKeys } from '../../../shared/cache/queryKeys';
import type { Aces } from '../application/aces';
import type { ClimbDay } from '../application/climb';

const PHONE_CARD_PX = 358;
const TODAY = '2026-12-16';
const scrollIntoView = vi.fn();

function daysBefore(day: string, days: number) {
  return new Date(Date.parse(day) - days * 86_400_000).toISOString().slice(0, 10);
}

/** 100 days of 2 Aces, without the 12 days before December 10, and 4 Aces a day since then. */
const climb: ClimbDay[] = Array.from({ length: 100 }, (_, index) => daysBefore(TODAY, 99 - index))
  .filter((day) => day < '2026-11-28' || day >= '2026-12-10')
  .map((day) => ({ day, ratings: 20, goodOrEasy: 15, newCards: 6, newAces: day < '2026-12-10' ? 2 : 4 }));
const semester: Aces = {
  today: TODAY,
  count: 190,
  resting: 12,
  cardsStarted: 528,
  daysStudied: 88,
  firstAceExpected: false,
  milestones: [
    { aces: 1, reachedOn: climb[0].day },
    { aces: 25, reachedOn: '2026-09-20' },
    { aces: 100, reachedOn: '2026-10-28' },
  ],
  cardsMissed: 0,
  jokersCaught: 0,
  bestJoker: null,
  longestMemory: null,
  climb,
  exams: [{ name: 'Pharmacology midterm', date: '2026-11-20' }],
};
const firstDay: Aces = {
  ...semester,
  count: 0,
  cardsStarted: 10,
  milestones: [],
  climb: [{ day: TODAY, ratings: 12, goodOrEasy: 9, newCards: 10, newAces: 0 }],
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
const readout = (card: Card) => card.getByRole('status').textContent.replace(/\s+/g, ' ').trim();
const row = (card: Card) => card.getByRole('slider', { name: 'Look back' });
const spoken = (card: Card) => row(card).getAttribute('aria-valuetext')?.replaceAll('\u00a0', ' ');
const press = (card: Card, key: string) => fireEvent.keyDown(row(card), { key });
const NOW = '190 Aces since Sep 8 50 more in the last 30 days';
const pick = (card: Card, name: string) => fireEvent.click(card.getByRole('button', { name }));

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(PHONE_CARD_PX);
  Element.prototype.setPointerCapture = vi.fn();
  scrollIntoView.mockClear();
  Element.prototype.scrollIntoView = scrollIntoView;
});
afterEach(() => vi.restoreAllMocks());

describe('Your climb', () => {
  it('stays away before the first rating and with an older server', async () => {
    for (const none of [[], undefined]) {
      serve(() => ({ ...firstDay, climb: none }));
      const { unmount } = renderApp('/wins');
      await screen.findByText(/Your first Ace is still face down/);
      expect(screen.queryByRole('region', { name: 'Your climb' })).toBeNull();
      unmount();
    }
  });

  it('stays away while the only rating is a day ahead of the server’s today', async () => {
    serve(() => ({ ...firstDay, climb: [{ ...firstDay.climb![0], day: '2026-12-17' }] }));
    renderApp('/wins');
    await screen.findByText(/Your first Ace is still face down/);
    expect(screen.queryByRole('region', { name: 'Your climb' })).toBeNull();
  });

  it('starts with words and the first Ace as the goal, and says cards started once', async () => {
    const { climb: card } = await openClimb(firstDay);
    expect(readout(card)).toBe('First steps taken Next stop: your first Ace.');
    expect(card.getByText('Cards started')).toBeDefined();
    expect(card.getByText('First Ace')).toBeDefined();
    expect(screen.queryByText('10 cards started')).toBeNull();
    press(card, 'ArrowLeft');
    expect(spoken(card), 'one card has nothing to look back at').toBe('Now, 10 in all');
  });

  it('gives a learner with a few Aces the next goal, with nothing to compare', async () => {
    const days = climb.slice(-3).map((day) => ({ ...day, newAces: 1 }));
    const milestones = [{ aces: 1, reachedOn: days[0].day }];
    const { climb: card } = await openClimb({ ...semester, count: 3, milestones, climb: days, exams: [] });
    expect(readout(card)).toBe('Off the ground 22 more to reach 25 Aces.');
    expect(card.getByText('25 Aces')).toBeDefined();
  });

  it('opens on every Ace, beside what the last 30 days added', async () => {
    const { climb: card } = await openClimb(semester);
    expect(readout(card).replaceAll('\u00a0', ' ')).toBe(NOW);
    expect(spoken(card)).toBe('Now, 190 in all');
    expect(card.getByText('All your Aces')).toBeDefined();
  });

  it('shows the last 7 or 30 days on their own, beside the days before', async () => {
    const { climb: card } = await openClimb(semester);
    const buttons = () => card.getAllByRole('button').map((each) => [each.textContent, each.ariaPressed]);
    expect(buttons(), 'no year before a year has passed').toEqual([
      ['7 days', 'false'],
      ['Month', 'false'],
      ['All', 'true'],
    ]);
    pick(card, 'Month');
    expect(readout(card)).toBe('+50 Aces in the last 30 days 10 fewer than the 30 days before');
    expect(card.getByText('New Aces each day')).toBeDefined();
    expect(row(card).getAttribute('aria-valuemax')).toBe('30');
    press(card, 'ArrowLeft');
    expect(spoken(card)).toBe('Dec 15, +4 Aces, 186 in all');

    pick(card, '7 days');
    expect(readout(card), 'the date is closed again').toBe(
      '+28 Aces in the last 7 days 28 more than the 7 days before',
    );
    expect(spoken(card)).toBe('Dec 16, +4 Aces, 190 in all');
    pick(card, 'All');
    expect(readout(card)).toBe(NOW);
  });

  it('draws no reflection under a day without an Ace', async () => {
    const withoutToday = { ...semester, climb: climb.map((day) => (day.day === TODAY ? { ...day, newAces: 0 } : day)) };
    const { card, climb: words } = await openClimb(withoutToday);
    const reflections = () =>
      [...card.querySelectorAll('.climb-reflection:not([visibility])')].map((each) => each.getAttribute('data-look'));
    pick(words, '7 days');
    expect(reflections()).toEqual([]);
    press(words, 'ArrowLeft');
    expect(reflections()).toEqual(['shown']);
  });

  it('has no switch for a new learner', async () => {
    const { climb: card } = await openClimb(firstDay);
    expect(card.queryByRole('button')).toBeNull();
  });

  it('praises a finished collection instead of showing a drop', async () => {
    const finished = climb.map((day) => ({ ...day, newAces: day.day < '2026-11-01' ? day.newAces : 0 }));
    const count = finished.reduce((sum, day) => sum + day.newAces, 0);
    const all = await openClimb({ ...semester, climb: finished, count, cardsStarted: count });
    expect(readout(all.climb)).toBe(`All ${count} cards are Aces now.`);
    all.unmount();
    const almost = await openClimb({ ...semester, climb: finished, count, cardsStarted: count + 2 });
    expect(readout(almost.climb)).toBe(`${count} of ${count + 2} cards are Aces.`);
  });

  it('says so when the only card is an Ace', async () => {
    const [first] = climb;
    const only = { count: 1, cardsStarted: 1, milestones: [{ aces: 1, reachedOn: first.day }], exams: [] };
    const { climb: card } = await openClimb({ ...semester, ...only, climb: [{ ...first, newCards: 1, newAces: 1 }] });
    expect(readout(card)).toBe('Your only card is an Ace now.');
  });

  it('moves with the arrow keys from now to the first date, and returns with Escape', async () => {
    const { climb: card } = await openClimb(semester);
    press(card, 'ArrowRight');
    expect(spoken(card)).toBe('Now, 190 in all');
    press(card, 'ArrowLeft');
    expect(spoken(card)).toBe('Nov 30 to Dec 13, +16 Aces, 178 in all, 8 fewer than the 2 weeks before');
    press(card, 'ArrowLeft');
    expect(spoken(card)).toBe(
      'Nov 16 to 29, +24 Aces, 162 in all, Exam: Pharmacology midterm, Nov 20, 4 fewer than the 2 weeks before',
    );
    press(card, 'ArrowDown');
    expect(spoken(card)).toContain('Nov 2 to 15');
    press(card, 'ArrowUp');
    expect(spoken(card)).toContain('Nov 16 to 29');
    press(card, 'Home');
    press(card, 'ArrowLeft');
    expect(row(card).getAttribute('aria-valuenow')).toBe('1');
    expect(spoken(card)).toBe('Sep 7 to 20, +26 Aces, 26 in all');
    press(card, 'End');
    expect(spoken(card)).toBe('Now, 190 in all');
    press(card, 'Home');
    press(card, 'Escape');
    expect(spoken(card)).toBe('Now, 190 in all');
  });

  it('names an exam of the latest days while the card shows now', async () => {
    const exams = [...semester.exams!, { name: 'Ethics quiz', date: '2026-12-15' }];
    const { climb: card } = await openClimb({ ...semester, exams });
    expect(readout(card).replaceAll('\u00a0', ' ')).toContain('since Sep 8 Ethics quiz, Dec 15');
    expect(spoken(card)).toBe('Now, 190 in all, Exam: Ethics quiz, Dec 15');
  });

  it('puts the cap of an exam where the other cards have a heart, and marks the open one', async () => {
    const { climb: card } = await openClimb(semester);
    const stands = () => row(card).querySelectorAll('.climb-stand');
    const heartless = () => [...stands()].flatMap((each, index) => (each.querySelector('.climb-heart') ? [] : [index]));
    const caps = () => row(card).querySelectorAll('.climb-exam-mark:not([visibility])');
    const openCaps = () => row(card).querySelectorAll('.climb-exam-mark[data-shown]');
    const examCard = stands().length - 3;
    expect(heartless()).toContain(examCard);
    expect(heartless(), 'the card after it is as tall and has a heart').not.toContain(examCard + 1);
    expect(caps()).toHaveLength(1);
    expect(openCaps()).toHaveLength(0);
    press(card, 'ArrowLeft');
    press(card, 'ArrowLeft');
    expect(spoken(card)).toContain('Exam: Pharmacology midterm');
    expect(openCaps()).toHaveLength(1);
  });

  it('leaves the cap off the gold card when its exam is older than the latest gain', async () => {
    const older = { name: 'Ethics quiz', date: '2026-12-08' };
    const recent = { name: 'Biology quiz', date: '2026-12-15' };
    const days = climb.slice(-36).map((day, index) => ({ ...day, newAces: index % 4 === 0 ? 1 : 0 }));
    const count = days.reduce((sum, { newAces }) => sum + newAces, 0);
    const few = { ...semester, count, climb: days, milestones: [{ aces: 1, reachedOn: days[0].day }] };
    const capsWith = async (exams: Aces['exams']) => {
      const { climb: card, unmount } = await openClimb({ ...few, exams });
      const caps = [...row(card).querySelectorAll('.climb-exam-mark')].length;
      unmount();
      return caps;
    };
    expect(await capsWith([older])).toBe(0);
    expect(await capsWith([older, recent])).toBe(1);
  });

  it('opens the card under a tap, and goes back with a second tap, today’s card or Escape', async () => {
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
    expect(spoken(card)).toBe('Now, 190 in all');
    fireEvent.pointerMove(slider, { buttons: 1, clientX: 0 });
    expect(readout(card)).toContain('Sep 7 to 20');
    fireEvent.pointerCancel(slider);
    expect(spoken(card)).toBe('Now, 190 in all');
    fireEvent.pointerMove(slider, { buttons: 1, clientX: 100 });
    expect(spoken(card), 'the finger is gone').toBe('Now, 190 in all');
  });

  it('forgets a press that ended outside the row', async () => {
    const { climb: card } = await openClimb(semester);
    fireEvent.pointerDown(row(card), { button: 0, clientX: 340 });
    fireEvent.pointerMove(row(card), { buttons: 0, clientX: 300 });
    fireEvent.pointerMove(row(card), { buttons: 1, clientX: 100 });
    expect(spoken(card)).toBe('Now, 190 in all');
  });

  it('leaves the shortcuts of the browser alone', async () => {
    const { climb: card } = await openClimb(semester);
    for (const shortcut of [{ altKey: true }, { metaKey: true }, { ctrlKey: true }])
      expect(fireEvent.keyDown(row(card), { key: 'ArrowLeft', ...shortcut })).toBe(true);
    expect(spoken(card)).toBe('Now, 190 in all');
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
    aces = { ...semester, count: 199, climb: [...climb.slice(0, -1), { ...climb.at(-1)!, newAces: 13 }] };
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: reviewKeys.aces('learner') });
      // React Query tells the screen about the answer on a later timer.
      await new Promise((resolve) => setTimeout(resolve));
    });
    expect(readout(card)).toContain('Nov 30 to Dec 13');
    press(card, 'Escape');
    expect(readout(card)).toContain('199 Aces');
  });

  it('goes back to the whole climb when fresh counts no longer offer the picked range', async () => {
    let aces = semester;
    serve(() => aces);
    const { queryClient } = renderApp('/wins');
    const card = within(await screen.findByRole('region', { name: 'Your climb' }));
    pick(card, 'Month');
    const [firstAce, ...later] = semester.milestones;
    aces = { ...semester, count: 40, milestones: [{ ...firstAce, reachedOn: daysBefore(TODAY, 19) }, ...later] };
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: reviewKeys.aces('learner') });
      // React Query tells the screen about the answer on a later timer.
      await new Promise((resolve) => setTimeout(resolve));
    });
    expect(card.queryByRole('button', { name: 'Month' })).toBeNull();
    expect(card.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
    expect(readout(card)).toContain('40 Aces since Nov 27');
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
