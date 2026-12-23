import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { jsonResponse, renderApp } from '../../../test/renderApp';
import { reviewKeys } from '../../../shared/cache/queryKeys';
import type { Aces } from '../application/aces';

const beforeFirstAce: Aces = {
  today: '2026-12-23',
  count: 0,
  cardsStarted: 64,
  daysStudied: 9,
  firstAceExpected: true,
  milestones: [],
  jokersCaught: 0,
  bestJoker: null,
  longestMemory: null,
};
const manyAces: Aces = {
  ...beforeFirstAce,
  count: 1204,
  cardsStarted: 1780,
  daysStudied: 1078,
  firstAceExpected: false,
  milestones: [
    { aces: 1, reachedOn: '2025-10-14' },
    { aces: 500, reachedOn: '2026-11-02' },
    { aces: 1000, reachedOn: '2026-12-23' },
  ],
  jokersCaught: 214,
  bestJoker: {
    question: 'What does a foreign key do?',
    timesMissed: 3,
    caughtOn: '2026-12-09',
    daysBetweenReviews: 41,
  },
  longestMemory: { question: 'What does a primary key do?', days: 64 },
};
function serve(aces: () => Response | Promise<Response>) {
  const fetcher = vi.fn(async (path: string) => {
    if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
    if (path === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
    if (path === '/api/v1/me/aces') return aces();
    return jsonResponse(404);
  });
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

async function openAces(aces: Aces) {
  serve(() => jsonResponse(200, aces));
  renderApp('/you');
  return within(await screen.findByRole('region', { name: 'Milestones' }));
}

const front = (shelf: Awaited<ReturnType<typeof openAces>>) =>
  shelf.getAllByRole('paragraph').find((text) => text.getAttribute('aria-live'))?.textContent;

describe('Your Aces', () => {
  it('shows the count, the study facts and every milestone', async () => {
    const shelf = await openAces(manyAces);
    expect(shelf.getByText('1,204 and counting')).toBeDefined();
    expect(screen.getByText('1,078 days studied')).toBeDefined();
    expect(screen.getByText('1,780 cards started')).toBeDefined();
    const dates = shelf.getAllByRole('listitem').map((date) => date.textContent);
    expect(dates).toEqual(['1 Ace, Oct 14, 2025', '500 Aces, Nov 2', '1,000 Aces, Today']);
    expect(screen.queryByText('Your milestones stay when you delete cards.')).toBeNull();
    expect(screen.queryByText(/A card becomes an Ace/)).toBeNull();
  });

  it('steps through the milestones and stops at both ends without losing focus', async () => {
    const shelf = await openAces(manyAces);
    const earlier = shelf.getByRole('button', { name: 'Earlier milestone' });
    const later = shelf.getByRole('button', { name: 'Later milestone' });
    expect(front(shelf)).toBe('');
    expect(later.getAttribute('aria-disabled')).toBe('true');
    earlier.focus();
    fireEvent.click(earlier);
    expect(front(shelf)).toBe('500 Aces, Nov 2');
    fireEvent.click(earlier);
    fireEvent.click(earlier);
    expect(front(shelf)).toBe('1 Ace, Oct 14, 2025');
    expect(earlier.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(earlier);
    fireEvent.keyDown(earlier, { key: 'ArrowRight' });
    expect(front(shelf)).toBe('500 Aces, Nov 2');
    fireEvent.keyDown(earlier, { key: 'End' });
    expect(front(shelf)).toBe('1,000 Aces, Today');
  });

  it('never lets a drag on the shelf select or move text', async () => {
    await openAces(manyAces);
    const shelf = screen.getByRole('region', { name: 'Milestones' });
    for (const type of ['selectstart', 'dragstart'])
      expect(fireEvent(shelf, new Event(type, { bubbles: true, cancelable: true })), type).toBe(false);
  });

  it('still explains an Ace after the only Ace is deleted', async () => {
    await openAces({
      ...beforeFirstAce,
      milestones: [{ aces: 1, reachedOn: '2026-12-01' }],
    });
    expect(screen.getByText('Your milestones stay when you delete cards.')).toBeDefined();
    expect(screen.getByText(/^A card becomes an Ace/)).toBeDefined();
  });

  it('puts a milestone reached while the page is open in front', async () => {
    let aces: Aces = { ...manyAces, milestones: manyAces.milestones.slice(0, 2) };
    serve(() => jsonResponse(200, aces));
    const { queryClient } = renderApp('/you');
    fireEvent.click(await screen.findByRole('button', { name: 'Earlier milestone' }));
    aces = manyAces;
    await act(() => queryClient.refetchQueries());
    expect(await screen.findByText('1,000 Aces, Today')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Later milestone' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('shows the best Joker and the longest memory', async () => {
    await openAces(manyAces);
    const records = within(screen.getByRole('region', { name: 'Your records' }));
    expect(records.getByRole('heading', { name: 'One of 214 Jokers caught' })).toBeDefined();
    expect(records.getByText('What does a foreign key do?')).toBeDefined();
    expect(records.getByText('It fooled you 3 times. On Dec 9, after 41 days, it couldn’t.')).toBeDefined();
    expect(records.getByRole('heading', { name: 'Your Queen of Hearts' })).toBeDefined();
    expect(records.getByText('What does a primary key do?')).toBeDefined();
    expect(records.getByText('Still by heart after 64 days, your longest gap.')).toBeDefined();
  });

  it.each([
    [1, '2026-12-23', 1, 'It fooled you once. Today, after 1 day, it couldn’t.'],
    [2, '2026-12-22', 4, 'It fooled you twice. Yesterday, after 4 days, it couldn’t.'],
    [12, '2025-12-22', 1000, 'It fooled you 12 times. On Dec 22, 2025, after 1,000 days, it couldn’t.'],
  ])('tells the story of a Joker missed %i times', async (timesMissed, caughtOn, daysBetweenReviews, story) => {
    const bestJoker = { question: 'What is a use case?', timesMissed, caughtOn, daysBetweenReviews };
    await openAces({ ...manyAces, jokersCaught: 1, bestJoker });
    expect(screen.getByRole('heading', { name: 'Your first Joker caught' })).toBeDefined();
    expect(screen.getByText(story)).toBeDefined();
  });

  it.each([
    [true, '9 days studied. Keep reviewing. Your first Ace usually comes within a month.'],
    [false, '9 days studied. Keep reviewing.'],
  ])('leads with cards started before the first Ace (first month: %s)', async (firstAceExpected, note) => {
    const shelf = await openAces({
      ...beforeFirstAce,
      firstAceExpected,
    });
    expect(screen.getByText('64 cards started')).toBeDefined();
    expect(screen.getByText(note)).toBeDefined();
    expect(shelf.getByText('Your first Ace goes here')).toBeDefined();
    expect(shelf.queryByRole('button')).toBeNull();
    expect(screen.getByText(/^A card becomes an Ace/)).toBeDefined();
    expect(screen.queryByRole('region', { name: 'Your records' })).toBeNull();
  });

  it('invites a learner who has not started', async () => {
    await openAces({ ...beforeFirstAce, cardsStarted: 0, daysStudied: 0 });
    expect(screen.getByText('No cards started yet')).toBeDefined();
    expect(screen.getByText('Review your first cards. Your first Ace usually comes within a month.')).toBeDefined();
  });

  it('says the number of a lone first Ace only on its card', async () => {
    const shelf = await openAces({
      ...beforeFirstAce,
      count: 1,
      milestones: [{ aces: 1, reachedOn: '2026-12-23' }],
    });
    expect(shelf.queryByText('1 and counting')).toBeNull();
    expect(shelf.queryByRole('button')).toBeNull();
    expect(screen.getByText('64 cards started')).toBeDefined();
    expect(screen.getByText(/^A card becomes an Ace/)).toBeDefined();
  });

  it.each([
    [320, '320 and counting'],
    [0, '1,780 cards started'],
  ])('keeps the milestones when deleting cards leaves %i Aces', async (count, nameplate) => {
    const shelf = await openAces({ ...manyAces, count });
    expect(shelf.getByText(nameplate)).toBeDefined();
    expect(screen.getAllByText('1,780 cards started')).toHaveLength(1);
    expect(screen.getByText('Your milestones stay when you delete cards.')).toBeDefined();
    expect(shelf.getAllByRole('listitem')).toHaveLength(3);
  });

  it('loads again after a failed read', async () => {
    let answer = jsonResponse(500);
    serve(() => answer);
    renderApp('/you');
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByText('Your Aces couldn’t load')).toBeDefined();
    answer = jsonResponse(200, manyAces);
    tryAgain.focus();
    fireEvent.click(tryAgain);
    expect(await screen.findByText('1,204 and counting')).toBeDefined();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Your Aces' }).parentElement);
  });

  it('keeps the problem and the focus in place while it tries again and fails', async () => {
    let answer: Response | Promise<Response> = jsonResponse(500);
    serve(() => answer);
    renderApp('/you');
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    let fail!: (response: Response) => void;
    answer = new Promise((resolve) => (fail = resolve));
    tryAgain.focus();
    fireEvent.click(tryAgain);
    expect(await screen.findByRole('button', { name: 'Retrying…' })).toBe(tryAgain);
    await act(async () => fail(jsonResponse(500)));
    expect(await screen.findByRole('button', { name: 'Try again' })).toBe(tryAgain);
    expect(document.activeElement).toBe(tryAgain);
  });

  it('leaves focus alone when the learner moved on during a retry', async () => {
    let answer = jsonResponse(500);
    serve(() => answer);
    renderApp('/you');
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    answer = jsonResponse(200, manyAces);
    fireEvent.click(tryAgain);
    const [library] = screen.getAllByRole('link', { name: 'Library' });
    library?.focus();
    expect(await screen.findByText('1,204 and counting')).toBeDefined();
    expect(document.activeElement).toBe(library);
  });

  it('sends an expired session to sign in, with the way back here', async () => {
    serve(() => jsonResponse(401));
    const { router } = renderApp('/you');
    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(router.state.location.search).toBe('?returnTo=%2Fyou');
  });

  it('keeps showing the Aces when a refresh fails', async () => {
    let answer = jsonResponse(200, manyAces);
    const fetcher = serve(() => answer);
    const { queryClient } = renderApp('/you');
    await screen.findByText('1,204 and counting');
    answer = jsonResponse(500);
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: reviewKeys.aces('learner') });
      // React Query tells the screen about the failure on a later timer.
      await new Promise((resolve) => setTimeout(resolve));
    });
    expect(fetcher.mock.calls.filter(([path]) => path === '/api/v1/me/aces')).toHaveLength(2);
    expect(screen.getByText('1,204 and counting')).toBeDefined();
  });
});
