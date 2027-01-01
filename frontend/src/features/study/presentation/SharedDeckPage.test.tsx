import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rememberTriedDeck } from '../../../shared/funnel/linkSource';
import { SHARED_DECK_META } from '../../../shared/http/publicReadPaths';
import { doubleTap } from '../../../test/doubleTap';
import { jsonResponse, renderApp } from '../../../test/renderApp';
import type { SharedDeck } from '../../catalog/application/sharedDeck';

const CODE = 'k7m2qx9a';
const DECK_PATH = `/api/v1/shared-decks/${CODE}`;

const deck: SharedDeck = {
  code: CODE,
  title: 'Cell Biology midterms',
  sharer: 'mika_bio2a',
  cardCount: 48,
  nextTest: { date: '2027-01-12', type: 'EXAM', daysLeft: 14 },
  cards: [1, 2, 3, 4, 5].map((number) => ({
    key: `${number}`,
    question: `Question ${number}?`,
    answer: `Answer ${number}.`,
    explanation: null,
    memoryHook: null,
  })),
};

function openLink({
  answer = deck as SharedDeck | null,
  beingChecked = false,
  report = () => new Response(null, { status: 204 }),
  signedIn = false,
  ownDeckId = null as string | null,
  path = `/s/${CODE}`,
} = {}) {
  const fetcher = vi.fn(async (url: string) => {
    if (url === '/api/v1/auth/session') return jsonResponse(200, { signedIn });
    if (url === DECK_PATH) return answer ? jsonResponse(200, answer) : jsonResponse(404, { beingChecked });
    if (url.endsWith('/reports')) return report();
    if (url === '/api/v1/auth/csrf') return jsonResponse(200, { token: 'csrf', headerName: 'X-XSRF-TOKEN' });
    if (url === `/api/v1/deck-links/${CODE}`) return jsonResponse(200, { deckId: ownDeckId, copyId: null });
    if (url === '/api/v1/step-counts') return new Response(null, { status: 204 });
    return jsonResponse(404);
  });
  vi.stubGlobal('fetch', fetcher);
  const { router } = renderApp(path);
  return Object.assign(fetcher, { router });
}

async function tryCards() {
  fireEvent.click(await screen.findByRole('button', { name: 'Try 5 cards' }));
  await screen.findByRole('heading', { name: 'Question 1?' });
}

async function finishTrial() {
  await tryCards();
  for (const rating of ['Good', 'Easy', 'Hard', 'Good', 'Missed']) {
    fireEvent.click(screen.getByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${rating}: `) }));
  }
  await screen.findByRole('heading', { name: 'You practiced 5 cards.' });
}

describe('A shared deck', () => {
  beforeEach(() => {
    Reflect.deleteProperty(navigator, 'share');
    document.head.querySelector(`meta[name="${SHARED_DECK_META}"]`)?.remove();
  });

  it('opens on a cover with the deck, the sharer and the exam', async () => {
    openLink();

    expect(await screen.findByRole('heading', { level: 1, name: 'Cell Biology midterms' })).toBeDefined();
    expect(screen.getByText('From mika_bio2a · 48 cards')).toBeDefined();
    expect(screen.getByText('Exam in 14 days')).toBeDefined();
    expect(screen.getByText('Tuesday, January 12')).toBeDefined();
    expect(screen.getByText('No account needed to try')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Show answer' })).toBeNull();
  });

  it.each([
    [false, 'link'],
    [true, 'button'],
  ])('offers to save or report the deck only after a card was opened, signed in: %s', async (signedIn, saveRole) => {
    const fetcher = openLink({ signedIn });
    const save = { name: 'Save a copy' };
    await screen.findByRole('button', { name: 'Try 5 cards' });
    if (signedIn) {
      await waitFor(() => expect(fetcher).toHaveBeenCalledWith(`/api/v1/deck-links/${CODE}`, expect.anything()));
      await waitFor(() => expect(screen.queryByText(/^No account needed/)).toBeNull());
    }
    expect(screen.queryByRole(saveRole, save)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Report deck' })).toBeNull();

    await tryCards();
    fireEvent.click(screen.getByRole('button', { name: 'Exit trial' }));

    expect(await screen.findByRole(saveRole, save)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Report deck' })).toBeDefined();
    expect(screen.queryByText(/^No account needed/)).toBeNull();
  });

  it('still offers to save the deck on the way back from sign-up', async () => {
    const { router } = openLink();
    await tryCards();
    fireEvent.click(screen.getByRole('button', { name: 'Exit trial' }));
    fireEvent.click(await screen.findByRole('link', { name: 'Save a copy' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Try 5 cards' })).toBeNull());
    await act(() => router.navigate(-1));

    expect(await screen.findByRole('link', { name: 'Save a copy' })).toBeDefined();
  });

  it('still offers to save the first deck after another one was opened', async () => {
    rememberTriedDeck(CODE);
    rememberTriedDeck('another1');
    openLink();

    expect(await screen.findByRole('link', { name: 'Save a copy' })).toBeDefined();
  });

  it('opens another deck in the same tab without the extra buttons', async () => {
    rememberTriedDeck('another1');
    openLink();

    expect(await screen.findByText('No account needed to try')).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Save a copy' })).toBeNull();
  });

  it('opens the first card with its answer hidden after a double tap', async () => {
    openLink();
    await doubleTap(await screen.findByRole('button', { name: 'Try 5 cards' }), () =>
      screen.findByRole('button', { name: 'Show answer' }),
    );

    expect(screen.getByRole('heading', { name: 'Question 1?' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Show answer' })).toBeDefined();
  });

  it('keeps the next answer hidden after a double tap on a rating', async () => {
    openLink();
    await tryCards();
    fireEvent.click(screen.getByRole('button', { name: 'Show answer' }));
    await doubleTap(screen.getByRole('button', { name: /^Good: / }), () =>
      screen.getByRole('button', { name: 'Show answer' }),
    );

    expect(screen.getByRole('heading', { name: 'Question 2?' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Show answer' })).toBeDefined();
  });

  it('keeps the exam, the sharer and the report line off the cards', async () => {
    openLink();
    await tryCards();

    expect(screen.getByText('Trial · Progress isn’t saved')).toBeDefined();
    expect(screen.queryByText('Exam in 14 days')).toBeNull();
    expect(screen.queryByText(/^From mika_bio2a/)).toBeNull();
    expect(screen.queryByText(/^Published by/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Report/ })).toBeNull();
  });

  it('offers to report the deck after the five cards', async () => {
    openLink();
    await finishTrial();

    expect(screen.getByText('See something wrong?')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Report it' })).toBeDefined();
  });

  it('goes back from the trial to the cover, not out of the link', async () => {
    openLink();
    await tryCards();

    fireEvent.click(screen.getByRole('button', { name: 'Exit trial' }));

    const tryAgain = await screen.findByRole('button', { name: 'Try 5 cards' });
    await waitFor(() => expect(document.activeElement).toBe(tryAgain));
  });

  it.each([
    [{ type: 'EXAM', daysLeft: 0 } as const, 'Exam today'],
    [{ type: 'QUIZ', daysLeft: 1 } as const, 'Quiz tomorrow'],
  ])('names a test that is close: %o', async (test, expected) => {
    openLink({ answer: { ...deck, nextTest: { date: '2027-01-12', ...test } } });

    expect(await screen.findByText(expected)).toBeDefined();
  });

  it('shows no date when the link keeps the test private', async () => {
    openLink({ answer: { ...deck, nextTest: null } });

    await screen.findByRole('button', { name: 'Try 5 cards' });
    expect(document.querySelector('time')).toBeNull();
    expect(screen.queryByText(/Exam/)).toBeNull();
  });

  it('uses the deck in the page before asking the server', async () => {
    const meta = document.createElement('meta');
    meta.name = SHARED_DECK_META;
    meta.content = JSON.stringify(deck);
    document.head.append(meta);
    const fetcher = openLink();

    expect(await screen.findByRole('button', { name: 'Try 5 cards' })).toBeDefined();
    expect(fetcher).not.toHaveBeenCalledWith(DECK_PATH, expect.anything());
  });

  it('groups the five ratings by when each card would come back', async () => {
    openLink();
    await finishTrial();

    const schedule = within(screen.getByRole('region', { name: 'When you’d review them again' }));
    expect(schedule.getAllByRole('term').map((when) => when.textContent)).toEqual([
      'Tomorrow',
      'In a few days',
      'In a week or more',
    ]);
    expect(schedule.getAllByRole('definition').map((tiles) => tiles.textContent)).toEqual([
      'HardMissed',
      'GoodGood',
      'Easy',
    ]);
  });

  it('sends the same link to a classmate from the end of the trial', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    openLink();
    await finishTrial();

    fireEvent.click(screen.getByRole('button', { name: 'Share Send to a classmate' }));

    expect(share).toHaveBeenCalledWith({ title: deck.title, url: `${window.location.origin}/s/${CODE}` });
  });

  it('copies the link where the browser has no share sheet', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    openLink();
    await finishTrial();

    fireEvent.click(screen.getByRole('button', { name: 'Copy link Send to a classmate' }));

    await waitFor(() => expect(screen.getByText('Link copied.')).toBeDefined());
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/s/${CODE}`);
  });

  it('counts a visit without naming the deck or its owner', async () => {
    const fetcher = openLink();
    await finishTrial();

    await waitFor(() => {
      const sent = fetcher.mock.calls.filter(([url]) => url === '/api/v1/step-counts');
      const steps = sent.map((call) => String((call as unknown as [string, { body: URLSearchParams }])[1].body));
      expect(steps).toEqual(['step=trial_start&reviewer=&from=deck', 'step=trial_finish&reviewer=&from=deck']);
    });
  });

  it('stays on the end of the trial after a double tap on the last rating', async () => {
    openLink();
    await tryCards();
    for (let card = 1; card < 5; card += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Show answer' }));
      fireEvent.click(screen.getByRole('button', { name: /^Good: / }));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Show answer' }));
    await doubleTap(screen.getByRole('button', { name: /^Good: / }), () =>
      screen.findByRole('link', { name: 'Save a copy' }),
    );

    expect(screen.getByRole('heading', { name: 'You practiced 5 cards.' })).toBeDefined();
  });

  it('goes back from sign-up to the end of the trial, not to its first card', async () => {
    const { router } = openLink();
    await finishTrial();
    fireEvent.click(screen.getByRole('link', { name: 'Save a copy' }));
    await waitFor(() => expect(screen.queryByText('You practiced 5 cards.')).toBeNull());
    await act(() => router.navigate(-1));

    expect(await screen.findByRole('heading', { name: 'You practiced 5 cards.' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Save a copy' })).toBeDefined();
  });

  it('says when a deck has no cards yet', async () => {
    openLink({ answer: { ...deck, cardCount: 0, cards: [] } });

    expect(await screen.findByText(/^No cards yet/)).toBeDefined();
    expect(screen.queryByText(/Too short/)).toBeNull();
  });

  it('says when a deck is too short to try', async () => {
    openLink({ answer: { ...deck, cardCount: 3, cards: [] } });

    expect(await screen.findByText(/^Too short to try here/)).toBeDefined();
    expect(screen.queryByRole('button', { name: /^Try/ })).toBeNull();
    expect(screen.getAllByRole('link', { name: 'Save a copy' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Report deck' })).toBeDefined();
  });

  it('offers nothing to save when the deck has no cards', async () => {
    openLink({ answer: { ...deck, cardCount: 0, cards: [] } });

    expect(await screen.findByRole('link', { name: 'Browse reviewers' })).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Save a copy' })).toBeNull();
  });

  it('shows the owner a short deck as their own', async () => {
    openLink({ answer: { ...deck, cardCount: 3, cards: [] }, signedIn: true, ownDeckId: '7' });

    expect(await screen.findByText('Your deck · Link is on · 3 cards')).toBeDefined();
    expect(screen.getAllByRole('link', { name: 'Open deck' })).toHaveLength(1);
  });

  it('gives the owner a way back to the deck', async () => {
    openLink({ signedIn: true, ownDeckId: '7' });

    expect((await screen.findByRole('link', { name: 'Open deck' })).getAttribute('href')).toBe('/library/decks/7');
    expect(screen.getByText('Your deck · Link is on · 48 cards')).toBeDefined();
  });

  it('shows a signed-in classmate the deck as someone else’s', async () => {
    const fetcher = openLink({ signedIn: true });

    await waitFor(() => expect(fetcher).toHaveBeenCalledWith(`/api/v1/deck-links/${CODE}`, expect.anything()));
    expect(await screen.findByText(/^From mika_bio2a/)).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Open deck' })).toBeNull();
  });

  it.each([
    [false, `/api/v1/shared-decks/${CODE}/reports`],
    [true, `/api/v1/deck-links/${CODE}/reports`],
  ])('sends one report from the cover, signed in: %s', async (signedIn, path) => {
    rememberTriedDeck(CODE);
    const fetcher = openLink({ signedIn });
    fireEvent.click(await screen.findByRole('button', { name: 'Report deck' }));
    const send = await screen.findByRole('button', { name: 'Send report' });
    fireEvent.click(send);
    expect(fetcher).not.toHaveBeenCalledWith(path, expect.anything());

    fireEvent.click(screen.getByRole('radio', { name: /^Fake news/ }));
    fireEvent.click(send);

    const thanks = await screen.findByText('Thanks. Your report was sent.');
    expect(fetcher).toHaveBeenCalledWith(path, expect.objectContaining({ body: '{"reason":"FAKE"}' }));
    await waitFor(() => expect(document.activeElement).toBe(thanks));
    expect(screen.queryByRole('button', { name: 'Report deck' })).toBeNull();
  });

  it.each([
    [503, /^Couldn’t send your report/],
    [429, /^Too many reports from your network/],
  ])('keeps the chosen reason when a report could not be sent: %s', async (status, problem) => {
    rememberTriedDeck(CODE);
    openLink({ report: () => new Response(null, { status }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Report deck' }));
    fireEvent.click(await screen.findByRole('radio', { name: /^Wrong answers/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }));

    expect((await screen.findByRole('alert')).textContent).toMatch(problem);
    expect((screen.getByRole('radio', { name: /^Wrong answers/ }) as HTMLInputElement).checked).toBe(true);
  });

  it('does not tell a signed-in student that no account is needed', async () => {
    openLink({ signedIn: true });

    expect(await screen.findByRole('button', { name: 'Try 5 cards' })).toBeDefined();
    await waitFor(() => expect(screen.queryByText(/No account needed/)).toBeNull());
  });

  it('offers the owner no report of their own deck', async () => {
    rememberTriedDeck(CODE);
    openLink({ signedIn: true, ownDeckId: '7' });

    expect(await screen.findByText('Your classmates see this first')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Report deck' })).toBeNull();
  });

  it('says that the link may come back while Revue checks the deck', async () => {
    openLink({ answer: null, beingChecked: true });

    expect(await screen.findByRole('heading', { name: 'This link is off for now' })).toBeDefined();
    expect(screen.getByText(/the same link works again/)).toBeDefined();
  });

  it('explains a link that is off', async () => {
    openLink({ answer: null });

    expect(await screen.findByRole('heading', { name: 'This link is off' })).toBeDefined();
    expect(screen.getByText('Ask the classmate who sent it, or try another reviewer.')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Browse reviewers' })).toBeDefined();
    expect(screen.queryByRole('link', { name: 'All reviewers' }), 'the same page, twice').toBeNull();
  });

  it('leaves a reviewer’s short code to the reviewer page', async () => {
    const fetcher = openLink({ path: '/s/2a' });

    await waitFor(() =>
      expect(fetcher).toHaveBeenCalledWith('/api/v1/public-sets/share/2a/summary', expect.anything()),
    );
  });
});
