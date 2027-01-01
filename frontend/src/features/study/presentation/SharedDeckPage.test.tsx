import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SHARED_DECK_META } from '../../../shared/http/publicReadPaths';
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
  signedIn = false,
  ownDeckId = null as string | null,
  path = `/s/${CODE}`,
} = {}) {
  const fetcher = vi.fn(async (url: string) => {
    if (url === '/api/v1/auth/session') return jsonResponse(200, { signedIn });
    if (url === DECK_PATH) return answer ? jsonResponse(200, answer) : jsonResponse(404);
    if (url === `/api/v1/deck-links/${CODE}`) return jsonResponse(200, { deckId: ownDeckId, copyId: null });
    if (url === '/api/v1/step-counts') return new Response(null, { status: 204 });
    return jsonResponse(404);
  });
  vi.stubGlobal('fetch', fetcher);
  renderApp(path);
  return fetcher;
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
    expect(screen.getByText('48 cards')).toBeDefined();
    expect(screen.getByText('From mika_bio2a')).toBeDefined();
    expect(screen.getByText('Exam in 14 days')).toBeDefined();
    expect(screen.getByText('Tuesday, January 12')).toBeDefined();
    expect(screen.getByText('No account needed')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Show answer' })).toBeNull();
  });

  it('keeps the exam, the sharer and the report line off the cards', async () => {
    openLink();
    await tryCards();

    expect(screen.getByText('Trial · Progress isn’t saved')).toBeDefined();
    expect(screen.queryByText('Exam in 14 days')).toBeNull();
    expect(screen.queryByText('From mika_bio2a')).toBeNull();
    expect(screen.queryByText(/^Published by/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Report it' })).toBeNull();
  });

  it('offers to report the deck after the five cards', async () => {
    openLink();
    await finishTrial();

    expect(screen.getByRole('link', { name: 'Report it' }).getAttribute('href')).toContain(CODE);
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

    const schedule = within(screen.getByRole('region', { name: 'Example schedule' }));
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

  it('says when a deck is too short to try', async () => {
    openLink({ answer: { ...deck, cardCount: 3, cards: [] } });

    expect(await screen.findByText('This deck is too short to try here. Save a copy to study it.')).toBeDefined();
    expect(screen.queryByRole('button', { name: /^Try/ })).toBeNull();
    expect(screen.getAllByRole('link', { name: 'Save a copy' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Report it' })).toBeDefined();
  });

  it('offers nothing to save when the deck has no cards', async () => {
    openLink({ answer: { ...deck, cardCount: 0, cards: [] } });

    expect(await screen.findByRole('link', { name: 'Browse reviewers' })).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Save a copy' })).toBeNull();
  });

  it('shows the owner a short deck as their own', async () => {
    openLink({ answer: { ...deck, cardCount: 3, cards: [] }, signedIn: true, ownDeckId: '7' });

    expect(await screen.findByText('Your deck · Link is on')).toBeDefined();
    expect(screen.getAllByRole('link', { name: 'Open deck' })).toHaveLength(1);
  });

  it('gives the owner a way back to the deck', async () => {
    openLink({ signedIn: true, ownDeckId: '7' });

    expect((await screen.findByRole('link', { name: 'Open deck' })).getAttribute('href')).toBe('/library/decks/7');
    expect(screen.getByText('Your deck · Link is on')).toBeDefined();
  });

  it('shows a signed-in classmate the deck as someone else’s', async () => {
    const fetcher = openLink({ signedIn: true });

    await waitFor(() => expect(fetcher).toHaveBeenCalledWith(`/api/v1/deck-links/${CODE}`, expect.anything()));
    expect(await screen.findByText('From mika_bio2a')).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Open deck' })).toBeNull();
  });

  it('explains a link that is off', async () => {
    openLink({ answer: null });

    expect(await screen.findByRole('heading', { name: 'This link is off' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Browse reviewers' })).toBeDefined();
  });

  it('leaves a reviewer’s short code to the reviewer page', async () => {
    const fetcher = openLink({ path: '/s/2a' });

    await waitFor(() =>
      expect(fetcher).toHaveBeenCalledWith('/api/v1/public-sets/share/2a/summary', expect.anything()),
    );
  });
});
