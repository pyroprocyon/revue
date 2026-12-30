import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { jsonResponse, renderApp } from '../../../test/renderApp';
import { reviewKeys } from '../../../shared/cache/queryKeys';
import type { Aces } from '../application/aces';

const beforeFirstAce: Aces = {
  today: '2026-12-23',
  count: 0,
  resting: 0,
  cardsStarted: 64,
  daysStudied: 9,
  firstAceExpected: true,
  milestones: [],
  cardsMissed: 0,
  jokersCaught: 0,
  bestJoker: null,
  longestMemory: null,
};
const manyAces: Aces = {
  ...beforeFirstAce,
  count: 1204,
  resting: 433,
  cardsStarted: 1780,
  daysStudied: 1078,
  firstAceExpected: false,
  milestones: [
    { aces: 1, reachedOn: '2025-10-14' },
    { aces: 500, reachedOn: '2026-11-02' },
    { aces: 1000, reachedOn: '2026-12-23' },
  ],
  cardsMissed: 231,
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

const TURNS_OVER = 'It turns over when Revue can wait 30 days or more to ask a card again.';

function openPage(aces: Aces) {
  serve(() => jsonResponse(200, aces));
  return renderApp('/wins');
}

async function openAces(aces: Aces) {
  openPage(aces);
  return within(await screen.findByRole('region', { name: 'Milestones' }));
}

const jinxStory = () => screen.getByText(/^Jinx got you/).textContent.replaceAll('\u00a0', ' ');
const front = (shelf: Awaited<ReturnType<typeof openAces>>) =>
  shelf.getAllByRole('paragraph').find((text) => text.getAttribute('aria-live'))?.textContent;

describe('Your wins', () => {
  it('shows the count, the study facts and every milestone', async () => {
    const shelf = await openAces(manyAces);
    expect(shelf.getByText('1,204 and counting')).toBeDefined();
    expect(screen.getByText('1,078 days studied')).toBeDefined();
    expect(screen.getByText('1,780 cards started')).toBeDefined();
    const dates = shelf.getAllByRole('listitem').map((date) => date.textContent);
    expect(dates).toEqual([
      '1 Ace, Oct 14, 2025',
      '500 Aces, Nov 2',
      '1,000 Aces, Today',
      'The Queen of Hearts, 1,204 of 4,000 Aces',
    ]);
  });

  it('says what an Ace is good for, and how many rest while any does', async () => {
    for (const [change, words] of [
      [{}, 'An Ace can rest for a month or more. 433 are resting now.'],
      [{ resting: 1 }, 'An Ace can rest for a month or more. 1 is resting now.'],
      [{ resting: 0 }, 'An Ace can rest for a month or more. '],
    ] as const) {
      const page = openPage({ ...manyAces, ...change });
      await screen.findByRole('region', { name: 'Milestones' });
      expect(screen.getByText(/can rest for a month or more/).textContent).toBe(words);
      page.unmount();
    }
  });

  it('steps through the milestones and stops at both ends without losing focus', async () => {
    const shelf = await openAces(manyAces);
    const earlier = shelf.getByRole('button', { name: 'Earlier milestone' });
    const later = shelf.getByRole('button', { name: 'Later milestone' });
    expect(front(shelf)).toBe('');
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
    fireEvent.click(later);
    expect(front(shelf)).toBe('1,000 Aces, Today');
    expect(shelf.getByText('1,204 and counting')).toBeDefined();
    fireEvent.keyDown(earlier, { key: 'End' });
    expect(front(shelf)).toBe('The Queen of Hearts, 1,204 of 4,000 Aces');
    expect(shelf.getByText('The Queen of Hearts')).toBeDefined();
    expect(later.getAttribute('aria-disabled')).toBe('true');
  });

  it.each([
    { newest: 'the Queen', numbers: [2500, 4000], plank: 'The Queen of Hearts', count: 4_004 },
    { newest: 'the King', numbers: [2500, 4000, 5000], plank: 'The King of Aces', count: 5_004 },
    { newest: 'the Moon Queen', numbers: [4000, 5000, 7500], plank: 'The Moon Queen', count: 7_504 },
    { newest: 'the Sun King', numbers: [4000, 5000, 7500, 10_000], plank: 'The Sun King', count: 10_004 },
    {
      newest: 'a milestone after him',
      numbers: [4000, 5000, 7500, 10_000, 12_500],
      plank: '12,504 and counting',
      count: 12_504,
    },
  ])('opens on the newest card when it is $newest', async ({ numbers, plank, count }) => {
    const milestones = numbers.map((aces) => ({ aces, reachedOn: '2026-12-22' }));
    const shelf = await openAces({ ...manyAces, count, milestones });
    expect(shelf.getByText(plank)).toBeDefined();
  });

  it('gives each Queen and King the place of their own milestone, after the numbers', async () => {
    const milestones = [2500, 4000, 5000, 7500, 10_000, 12_500].map((aces) => ({ aces, reachedOn: '2026-12-22' }));
    const shelf = await openAces({ ...manyAces, count: 12_504, milestones });
    expect(shelf.getAllByRole('listitem').map((card) => card.textContent)).toEqual([
      '2,500 Aces, Dec 22',
      '12,500 Aces, Dec 22',
      'The Queen of Hearts, 4,000 Aces, Dec 22',
      'The King of Aces, 5,000 Aces, Dec 22',
      'The Moon Queen, 7,500 Aces, Dec 22',
      'The Sun King, 10,000 Aces, Dec 22',
    ]);
  });

  it.each([
    { after: 'the Queen', numbers: [2500, 4000], count: 4_999, name: 'The King of Aces', of: '5,000' },
    { after: 'the King', numbers: [2500, 4000, 5000], count: 7_499, name: 'The Moon Queen', of: '7,500' },
    { after: 'the Moon Queen', numbers: [4000, 5000, 7500], count: 9_999, name: 'The Sun King', of: '10,000' },
  ])('lets only the next one wait in the dark after $after', async ({ numbers, count, name, of }) => {
    const milestones = numbers.map((aces) => ({ aces, reachedOn: '2026-12-22' }));
    const shelf = await openAces({ ...manyAces, count, milestones });
    fireEvent.keyDown(shelf.getByRole('button', { name: 'Earlier milestone' }), { key: 'End' });
    expect(front(shelf)).toBe(`${name}, ${count.toLocaleString('en-US')} of ${of} Aces`);
    expect(shelf.getByText(name)).toBeDefined();
    expect(document.querySelectorAll('.royal-card:not([data-has-come])')).toHaveLength(1);
  });

  it('dresses the second Queen and King as the moon and the sun, and leaves the first ones as they were', async () => {
    const milestones = [4000, 5000, 7500, 10_000].map((aces) => ({ aces, reachedOn: '2026-12-22' }));
    await openAces({ ...manyAces, count: 10_004, milestones });
    const royals = [...document.querySelectorAll<HTMLElement>('.royal-card')];
    expect(royals.map(({ dataset }) => [dataset.finish, dataset.look])).toEqual([
      ['queen', undefined],
      ['king', undefined],
      ['queen', 'moon'],
      ['king', 'sun'],
    ]);
    for (const royal of royals.slice(2)) {
      for (const paint of ['--look-hair', '--look-crown', '--look-band']) {
        const [, id] = /^url\(#(.+)\)$/.exec(royal.style.getPropertyValue(paint)) ?? [];
        expect(royal.contains(document.getElementById(id!)), `${royal.dataset.look} ${paint}`).toBe(true);
      }
    }
  });

  it('leaves the Queen out until 10 Aces', async () => {
    const milestones = [{ aces: 1, reachedOn: '2026-12-01' }];
    const shelf = await openAces({ ...beforeFirstAce, count: 9, milestones });
    expect(shelf.getByText('9 and counting')).toBeDefined();
    expect(shelf.queryByText(/Queen/)).toBeNull();
    expect(shelf.queryByRole('button')).toBeNull();
  });

  it('never lets a drag on the shelf select or move text', async () => {
    await openAces(manyAces);
    const shelf = screen.getByRole('region', { name: 'Milestones' });
    for (const type of ['selectstart', 'dragstart'])
      expect(fireEvent(shelf, new Event(type, { bubbles: true, cancelable: true })), type).toBe(false);
  });

  it('puts a milestone reached while the page is open in front', async () => {
    let aces: Aces = { ...manyAces, milestones: manyAces.milestones.slice(0, 2) };
    serve(() => jsonResponse(200, aces));
    const { queryClient } = renderApp('/wins');
    fireEvent.click(await screen.findByRole('button', { name: 'Earlier milestone' }));
    aces = manyAces;
    await act(() => queryClient.refetchQueries());
    expect(await screen.findByText('1,000 Aces, Today')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Later milestone' }));
    expect(screen.getByText('The Queen of Hearts')).toBeDefined();
  });

  it('shows the best Joker and the longest memory', async () => {
    await openAces(manyAces);
    const records = within(screen.getByRole('region', { name: 'Your records' }));
    expect(records.getByRole('heading', { name: 'How you bounce back' })).toBeDefined();
    expect(records.getByText(/won back/).textContent).toBe('214 of 231 missed cards won back');
    expect(records.getByText('What does a foreign key do?')).toBeDefined();
    expect(jinxStory()).toBe('Jinx got you 3 times. On Dec 9, after 41 days, he couldn’t.');
    expect(records.getByRole('heading', { name: 'Remi kept this one longest' })).toBeDefined();
    expect(records.getByText('What does a primary key do?')).toBeDefined();
    expect(records.getByRole('heading', { name: 'Your longest memory' })).toBeDefined();
    expect(records.getByText(/still by heart/).textContent).toBe('64 days and still by heart');
    expect(records.getByText('Elephants can go 12 years. Beat that!')).toBeDefined();
    expect(document.querySelectorAll('.ace-record-picture > .ace-character')).toHaveLength(2);
  });

  it.each([
    [1, '2026-12-23', 1, 'Jinx got you once. Today, after 1 day, he couldn’t.'],
    [2, '2026-12-22', 4, 'Jinx got you twice. Yesterday, after 4 days, he couldn’t.'],
    [12, '2025-12-22', 1000, 'Jinx got you 12 times. On Dec 22, 2025, after 1,000 days, he couldn’t.'],
  ])('tells the story of a Joker missed %i times', async (timesMissed, caughtOn, daysBetweenReviews, story) => {
    const bestJoker = { question: 'What is a use case?', timesMissed, caughtOn, daysBetweenReviews };
    await openAces({ ...manyAces, cardsMissed: 1, jokersCaught: 1, bestJoker });
    expect(screen.getByText(/won back/).textContent).toBe('1 of 1 missed card won back');
    expect(jinxStory()).toBe(story);
  });

  it.each([
    [true, `${TURNS_OVER} The first usually comes within a month.`],
    [false, TURNS_OVER],
  ])('keeps the first Ace face down until it is reached (first month: %s)', async (firstAceExpected, rule) => {
    openPage({ ...beforeFirstAce, firstAceExpected });
    expect(await screen.findByRole('heading', { name: 'Your first Ace is still face down' })).toBeDefined();
    expect(screen.getByText(rule)).toBeDefined();
    const facts = screen.getAllByText(/ (started|studied)$/).map((fact) => fact.textContent);
    expect(facts).toEqual(['64 cards started', '9 days studied']);
    expect(screen.queryByRole('link', { name: 'Go to Today' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'How you bounce back' })).toBeNull();
  });

  it('shows the caught Joker before the first Ace', async () => {
    const { container } = openPage({
      ...beforeFirstAce,
      cardsMissed: 8,
      jokersCaught: 6,
      bestJoker: manyAces.bestJoker,
    });
    const [joker, firstAce] = await screen.findAllByRole('heading', { level: 3 });
    expect(joker?.textContent).toBe('How you bounce back');
    expect(firstAce?.textContent).toBe('Your first Ace is still face down');
    expect(container.querySelectorAll('.ace-character'), 'in his panel, never on the shelf').toHaveLength(1);
    expect(container.querySelector('.ace-shelf .ace-character')).toBeNull();
    expect(screen.getByText('What does a foreign key do?')).toBeDefined();
  });

  it('sends a learner who has not started to Today', async () => {
    openPage({ ...beforeFirstAce, cardsStarted: 0, daysStudied: 0 });
    const goToToday = await screen.findByRole('link', { name: 'Go to Today' });
    expect(goToToday.getAttribute('href')).toBe('/today');
    expect(screen.getByText(TURNS_OVER)).toBeDefined();
    expect(screen.queryByText(/ (started|studied)$/)).toBeNull();
  });

  it('keeps the days studied after every card is deleted', async () => {
    openPage({ ...beforeFirstAce, cardsStarted: 0 });
    expect(await screen.findByText('9 days studied')).toBeDefined();
    expect(screen.queryByText(/started$/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Go to Today' })).toBeDefined();
  });

  it('celebrates a lone first Ace for two weeks, and says its number only on its card', async () => {
    const firstAce = { ...beforeFirstAce, count: 1, milestones: [{ aces: 1, reachedOn: '2026-12-10' }] };
    const page = openPage(firstAce);
    const shelf = within(await screen.findByRole('region', { name: 'Milestones' }));
    expect(screen.getByText('Your first Ace!')).toBeDefined();
    expect(screen.getByText('It can rest for a month or more.')).toBeDefined();
    expect(shelf.queryByText('1 and counting')).toBeNull();
    expect(shelf.queryByRole('button')).toBeNull();
    expect(screen.getByText('64 cards started')).toBeDefined();
    page.unmount();

    for (const later of [
      { ...firstAce, today: '2026-12-24' },
      { ...firstAce, count: 2 },
    ]) {
      const laterPage = openPage(later);
      await screen.findByRole('region', { name: 'Milestones' });
      expect(screen.queryByText('Your first Ace!')).toBeNull();
      laterPage.unmount();
    }
  });

  it('leaves out the count of won back cards when an older server doesn’t send it', async () => {
    await openAces({ ...manyAces, cardsMissed: undefined });
    expect(screen.getByRole('heading', { name: 'Your best comeback' })).toBeDefined();
    expect(screen.queryByText(/won back/)).toBeNull();
  });

  it('loads again after a failed read', async () => {
    let answer = jsonResponse(500);
    serve(() => answer);
    renderApp('/wins');
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByText('Your wins couldn’t load')).toBeDefined();
    answer = jsonResponse(200, manyAces);
    tryAgain.focus();
    fireEvent.click(tryAgain);
    expect(await screen.findByText('1,204 and counting')).toBeDefined();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Your wins' }).parentElement);
  });

  it('keeps the problem and the focus in place while it tries again and fails', async () => {
    let answer: Response | Promise<Response> = jsonResponse(500);
    serve(() => answer);
    renderApp('/wins');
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
    renderApp('/wins');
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
    const { router } = renderApp('/wins');
    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(router.state.location.search).toBe('?returnTo=%2Fwins');
  });

  it.each([
    { secondsAgo: 2, savedAgo: 60, reads: 0, what: 'uses the counts that a link to Wins just loaded' },
    { secondsAgo: 20, savedAgo: 60, reads: 1, what: 'reads the counts again when they are older than that' },
    { secondsAgo: 2, savedAgo: 1, reads: 1, what: 'reads the counts again when a rating was saved after them' },
  ])('$what', async ({ secondsAgo, savedAgo, reads }) => {
    localStorage.setItem('revue.last-write', String(Date.now() - savedAgo * 1000));
    const fetcher = serve(() => jsonResponse(200, { ...manyAces, count: 1205 }));
    const { queryClient, router } = renderApp('/account');
    await screen.findByRole('heading', { level: 1, name: 'Account' });
    queryClient.setQueryData(reviewKeys.aces('learner'), manyAces, { updatedAt: Date.now() - secondsAgo * 1000 });
    await act(() => router.navigate('/wins'));
    expect(await screen.findByText(reads ? '1,205 and counting' : '1,204 and counting')).toBeDefined();
    expect(fetcher.mock.calls.filter(([path]) => path === '/api/v1/me/aces')).toHaveLength(reads);
  });

  it('keeps showing the Aces when a refresh fails', async () => {
    let answer = jsonResponse(200, manyAces);
    const fetcher = serve(() => answer);
    const { queryClient } = renderApp('/wins');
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
