import { focusManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { announceSessionChange } from '../../../shared/navigation/sessionChanges';
import { jsonResponse, renderApp, requestBodyJson } from '../../../test/renderApp';
import { wideLayout } from '../../../test/wideLayout';

type StoredCard = {
  id: string;
  question: string;
  answer: string;
  explanation: string | null;
  memoryHook: string | null;
  source: string | null;
  contentVersion: number;
};
type Suggestion = { card: StoredCard; rating: 'AGAIN' | 'HARD' };

const card = (id: number, question: string): StoredCard => ({
  id: String(id),
  question,
  answer: `Answer ${id}`,
  explanation: null,
  memoryHook: null,
  source: id === 31 ? 'Bio 11 notes, week 4' : null,
  contentVersion: 1,
});
const osmosis = card(31, 'What is osmosis?');
const diffusion = card(32, 'What does diffusion move?');
const pump = card(33, 'What does the sodium pump move?');
const deckCards = [
  osmosis,
  diffusion,
  pump,
  card(34, 'What is a hypotonic solution?'),
  card(35, 'What is a hypertonic solution?'),
  card(36, 'What is an isotonic solution?'),
  card(37, 'What is active transport?'),
  card(38, 'What is endocytosis?'),
];
const missedAndHard: Suggestion[] = [
  { card: osmosis, rating: 'AGAIN' },
  { card: diffusion, rating: 'HARD' },
];
const notFound = () => jsonResponse(404, { reason: 'NOT_FOUND' });
const rowQuestions = (list: HTMLElement) =>
  within(list)
    .getAllByRole('checkbox')
    .map((box) => box.closest('label')?.querySelector('span > span')?.textContent);

/** An in-memory deck server. It pages cards three at a time, so picks can come from several pages. */
function practiceServer({ cards = deckCards, suggestions = missedAndHard } = {}) {
  let stored = [...cards];
  let deckExists = true;
  let username = 'learner';
  const logged: { card: string; entry: unknown }[] = [];
  const held: { path: RegExp; release?: (response?: Response) => void }[] = [];
  const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
    const hold = held.find((entry) => !entry.release && entry.path.test(path));
    if (hold) {
      const answer = await new Promise<Response | undefined>((resolve) => {
        hold.release = resolve;
      });
      if (answer) return answer;
    }
    if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
    if (path === '/api/v1/me') return jsonResponse(200, { username });
    if (path === '/api/v1/auth/csrf') return jsonResponse(200, { token: 'csrf', headerName: 'X-XSRF-TOKEN', username });
    if (path.startsWith('/api/v1/cards/due')) {
      return jsonResponse(200, {
        totalCards: 0,
        availableCards: 0,
        dueCards: 0,
        newCards: 0,
        nextReviewDate: null,
        cards: [],
      });
    }
    if (path.startsWith('/api/v1/me/saved-sets')) return jsonResponse(200, { items: [], nextCursor: null });
    if (init?.method === 'POST' && path === '/api/v1/decks/7/cards/deletions') {
      const ids = new Set((requestBodyJson(init) as { cards: { id: string }[] }).cards.map(({ id }) => id));
      stored = stored.filter((item) => !ids.has(item.id));
      const requestId = new Headers(init.headers).get('Idempotency-Key');
      const undoUntil = new Date(Date.now() + 86_400_000).toISOString();
      return jsonResponse(200, {
        deletion: { requestId, deckId: '7', cardCount: ids.size, undoUntil, restored: false },
        serverTime: new Date().toISOString(),
      });
    }
    const edited = /^\/api\/v1\/cards\/(\d+)$/.exec(path);
    if (init?.method === 'PATCH' && edited) {
      const changes = requestBodyJson(init) as Partial<StoredCard>;
      stored = stored.map((item) =>
        item.id === edited[1] ? { ...item, ...changes, contentVersion: item.contentVersion + 1 } : item,
      );
      return jsonResponse(
        200,
        stored.find((item) => item.id === edited[1]),
      );
    }
    const reveal = /^\/api\/v1\/decks\/7\/practice\/cards\/(\d+)\/reveals$/.exec(path);
    if (init?.method === 'POST' && reveal) {
      logged.push({ card: reveal[1], entry: requestBodyJson(init) });
      return new Response(null, { status: 204 });
    }
    if ((init?.method ?? 'GET') !== 'GET') return jsonResponse(500);
    if (!deckExists || username !== 'learner') return notFound();
    const deck = { id: '7', title: 'Biology quiz', cardCount: stored.length, archived: false };
    const [route, query = ''] = path.split('?');
    if (route === '/api/v1/decks') {
      return jsonResponse(200, { items: [deck], undoableDeletions: [], serverTime: new Date().toISOString() });
    }
    if (route === '/api/v1/decks/7/cards') {
      const params = new URLSearchParams(query);
      const term = params.get('q')?.toLowerCase() ?? '';
      const matching = stored.filter((item) => item.question.toLowerCase().includes(term));
      const after = params.get('after');
      const start = after ? matching.findIndex((item) => item.id === after) + 1 : 0;
      const items = matching.slice(start, start + 3);
      return jsonResponse(200, {
        deck,
        progress: { dueCards: 0, newCards: stored.length, newCardsLeftToday: 10, nextReviewDate: null },
        items,
        dueCardIds: [],
        nextCursor: start + 3 < matching.length ? items.at(-1)!.id : null,
      });
    }
    if (route === '/api/v1/decks/7/practice/suggestions') {
      return jsonResponse(200, {
        items: suggestions.filter(({ card: rated }) =>
          stored.some((item) => item.id === rated.id && item.contentVersion === rated.contentVersion),
        ),
      });
    }
    const practiceCard = /^\/api\/v1\/decks\/7\/practice\/cards\/(\d+)$/.exec(route);
    const found = practiceCard && stored.find((item) => item.id === practiceCard[1]);
    return found ? jsonResponse(200, found) : notFound();
  });
  vi.stubGlobal('fetch', fetcher);
  return {
    fetcher,
    /** Each card revealed or skipped, in the order the browser sent them. */
    logged,
    /** The next request for a matching path waits until released, with the server's answer or the given one. */
    hold(path: RegExp) {
      const entry: (typeof held)[number] = { path };
      held.push(entry);
      return {
        get started() {
          return entry.release !== undefined;
        },
        release: (response?: Response) => act(async () => entry.release?.(response)),
      };
    },
    edit(id: string) {
      stored = stored.map((item) =>
        item.id === id
          ? { ...item, question: `${item.question} (edited)`, contentVersion: item.contentVersion + 1 }
          : item,
      );
    },
    remove(id: string) {
      stored = stored.filter((item) => item.id !== id);
    },
    removeDeck() {
      deckExists = false;
    },
    switchLearner(next: string) {
      username = next;
    },
  };
}

/** Everything the browser wrote apart from the practice log, which changes no study state. */
function otherWrites(fetcher: ReturnType<typeof practiceServer>['fetcher']) {
  return fetcher.mock.calls.filter(
    ([path, init]) =>
      (init?.method ?? 'GET') !== 'GET' && !/^\/api\/v1\/decks\/7\/practice\/cards\/\d+\/reveals$/.test(path),
  );
}

async function openSuggestions() {
  const row = await screen.findByRole('region', { name: 'Suggested practice' });
  fireEvent.click(within(row).getByRole('button', { name: 'Practice' }));
  return focusPracticeDialog();
}

/** The dialog shows a loading state with the same name until its code arrives. */
function focusPracticeDialog() {
  return waitFor(() => {
    const dialog = screen.getByRole('dialog', { name: 'Focus practice' });
    expect(dialog.dataset.actionView).toBe('select');
    return dialog;
  });
}

async function startPractice(dialog: HTMLElement, count: number) {
  fireEvent.click(within(dialog).getByRole('button', { name: new RegExp(String.raw`^Practice ${count}\scards$`) }));
  await screen.findByRole('link', { name: 'Stop practice' });
}

async function revealAnswer() {
  fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
  await screen.findByRole('button', { name: /^(Next card|Finish)$/ });
}

describe('Focus practice', () => {
  it('practices the suggested cards from the deck and writes only the practice log', async () => {
    const server = practiceServer();
    const { router } = renderApp('/library/decks/7?q=what');

    const row = await screen.findByRole('region', { name: 'Suggested practice' });
    expect(within(row).getByText('2 cards to practice')).toBeDefined();
    const dialog = await openSuggestions();
    expect(within(dialog).getByText('2 selected')).toBeDefined();
    expect(within(dialog).getByRole('checkbox', { name: /What is osmosis\?\s*Missed/ })).toHaveProperty(
      'checked',
      true,
    );
    expect(within(dialog).getByRole('checkbox', { name: /What does diffusion move\?\s*Hard/ })).toHaveProperty(
      'checked',
      true,
    );
    await startPractice(dialog, 2);

    expect(router.state.location.pathname).toBe('/library/decks/7/practice');
    expect(screen.getByRole('heading', { level: 1, name: 'Biology quiz' })).toBeDefined();
    expect(await screen.findByRole('heading', { name: 'What is osmosis?' })).toBeDefined();
    expect(screen.getByText('Practice 1 of 2')).toBeDefined();
    await revealAnswer();
    expect(screen.getByRole('heading', { name: 'Answer 31' })).toBeDefined();
    const controls = screen.getByRole('group', { name: 'Practice only. Your schedule won’t change.' });
    expect(within(controls).getByRole('button', { name: 'Repeat later' })).toBeDefined();
    expect(screen.queryByRole('button', { name: /^Missed|^Good/ })).toBeNull();
    fireEvent.click(within(controls).getByRole('button', { name: 'Next card' }));

    expect(await screen.findByRole('heading', { name: 'What does diffusion move?' })).toBeDefined();
    expect(screen.getByText('Practice 2 of 2')).toBeDefined();
    await revealAnswer();
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));

    expect(await screen.findByRole('heading', { name: 'Practice done' })).toBeDefined();
    expect(screen.getByRole('heading', { name: /^2\scards practiced$/ })).toBeDefined();
    expect(screen.getByText('Your schedule and ratings didn’t change.')).toBeDefined();
    expect(otherWrites(server.fetcher)).toEqual([]);
    const revealed = { contentVersion: 1, outcome: 'REVEALED', revealMs: expect.any(Number), answerTyped: false };
    expect(server.logged).toEqual([
      { card: '31', entry: revealed },
      { card: '32', entry: revealed },
    ]);
    fireEvent.click(screen.getByRole('link', { name: 'Back to Biology quiz' }));
    await screen.findByRole('region', { name: 'Suggested practice' });
    expect(router.state.location.search).toBe('?q=what');
  });

  it('picks suggestions one card at a time, with no Select all', async () => {
    practiceServer();
    renderApp('/library/decks/7');
    const dialog = await openSuggestions();
    const suggested = within(dialog).getByRole('group', { name: 'Suggested cards' });
    expect(within(suggested).getAllByRole('checkbox')).toHaveLength(2);

    fireEvent.click(within(dialog).getByRole('checkbox', { name: /What is osmosis/ }));
    expect(within(dialog).getByText('1 selected')).toBeDefined();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /What does diffusion move/ }));
    expect(within(dialog).getByText('0 selected')).toBeDefined();
    expect(within(dialog).getByRole('button', { name: 'Practice' })).toHaveProperty('disabled', true);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Choose other cards' }));
    await within(dialog).findByRole('group', { name: 'Cards in this deck' });
    expect(within(dialog).queryByRole('checkbox', { name: /^Select all/ })).toBeNull();
  });

  it('opens the checklist at the first card that isn’t suggested', async () => {
    practiceServer();
    renderApp('/library/decks/7');
    const dialog = await openSuggestions();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Choose other cards' }));
    const list = await within(dialog).findByRole('group', { name: 'Cards in this deck' });

    const pump = within(list).getByRole('checkbox', { name: 'What does the sodium pump move?' });
    await waitFor(() => expect(document.activeElement).toBe(pump));
  });

  it('focuses the nearest enabled card above the first other card when five suggestions fill the limit', async () => {
    const ratings = ['AGAIN', 'HARD', 'AGAIN', 'HARD', 'AGAIN'] as const;
    practiceServer({ suggestions: deckCards.slice(1, 6).map((card, index) => ({ card, rating: ratings[index] })) });
    renderApp('/library/decks/7');
    const dialog = await openSuggestions();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Choose other cards' }));
    const list = await within(dialog).findByRole('group', { name: 'Cards in this deck' });

    expect(within(list).getByRole('checkbox', { name: 'What is osmosis?' })).toHaveProperty('disabled', true);
    const lastHard = within(list).getByRole('checkbox', { name: /What is a hypertonic solution/ });
    await waitFor(() => expect(document.activeElement).toBe(lastHard));
  });

  it('keeps Show more cards focused while it loads, then focuses the first new card', async () => {
    const server = practiceServer();
    renderApp('/library/decks/7');
    const dialog = await openSuggestions();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Choose other cards' }));
    const list = await within(dialog).findByRole('group', { name: 'Cards in this deck' });

    const more = within(dialog).getByRole('button', { name: 'Show more cards' });
    const page = server.hold(/^\/api\/v1\/decks\/7\/cards\?/);
    more.focus();
    fireEvent.click(more);
    await waitFor(() => expect(page.started).toBe(true));
    expect(more.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(more);
    await page.release();
    const hypotonic = await within(list).findByRole('checkbox', { name: 'What is a hypotonic solution?' });
    await waitFor(() => expect(document.activeElement).toBe(hypotonic));

    const last = within(dialog).getByRole('button', { name: 'Show more cards' });
    last.focus();
    fireEvent.click(last);
    const transport = await within(list).findByRole('checkbox', { name: 'What is active transport?' });
    await waitFor(() => expect(document.activeElement).toBe(transport));
    expect(within(dialog).queryByRole('button', { name: 'Show more cards' })).toBeNull();
  });

  it('leaves focus alone when Show more cards brings the first other card', async () => {
    practiceServer({ suggestions: deckCards.slice(0, 3).map((card) => ({ card, rating: 'HARD' as const })) });
    renderApp('/library/decks/7');
    const dialog = await openSuggestions();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Choose other cards' }));
    const list = await within(dialog).findByRole('group', { name: 'Cards in this deck' });
    const first = within(list).getByRole('checkbox', { name: /What is osmosis/ });
    await waitFor(() => expect(document.activeElement).toBe(first));

    fireEvent.click(within(dialog).getByRole('button', { name: 'Show more cards' }));
    await within(list).findByRole('checkbox', { name: 'What is a hypotonic solution?' });
    expect(document.activeElement).toBe(first);
  });

  it('moves focus to the first other card when the cards answer later, unless the learner moved it', async () => {
    for (const learner of ['waits', 'searches', 'toggles'] as const) {
      const server = practiceServer();
      const view = renderApp('/library/decks/7?q=what');
      const dialog = await openSuggestions();
      const cards = server.hold(/^\/api\/v1\/decks\/7\/cards(\?|$)/);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Choose other cards' }));
      const list = await within(dialog).findByRole('group', { name: 'Cards in this deck' });
      await waitFor(() => expect(cards.started).toBe(true));
      expect(document.activeElement).toBe(within(list).getByRole('checkbox', { name: /What is osmosis/ }));
      const first = within(list).getByRole('checkbox', { name: /What is osmosis/ });
      const search = within(dialog).getByRole('searchbox', { name: 'Search cards' });
      if (learner === 'searches') search.focus();
      if (learner === 'toggles') fireEvent.click(first);

      await cards.release();
      const pump = await within(list).findByRole('checkbox', { name: 'What does the sodium pump move?' });
      const expected = { waits: pump, searches: search, toggles: first }[learner];
      await waitFor(() => expect(document.activeElement).toBe(expected));
      view.unmount();
    }
  });

  it('lists missed cards first, then hard ones, then the rest of the deck in one list', async () => {
    practiceServer({
      suggestions: [
        { card: osmosis, rating: 'HARD' },
        { card: diffusion, rating: 'AGAIN' },
      ],
    });
    renderApp('/library/decks/7');
    const dialog = await openSuggestions();
    expect(rowQuestions(within(dialog).getByRole('group', { name: 'Suggested cards' }))).toEqual([
      'What does diffusion move?',
      'What is osmosis?',
    ]);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Choose other cards' }));
    const list = await within(dialog).findByRole('group', { name: 'Cards in this deck' });
    expect(within(dialog).getAllByRole('group')).toEqual([list]);
    expect(rowQuestions(list)).toEqual([
      'What does diffusion move?',
      'What is osmosis?',
      'What does the sodium pump move?',
    ]);
  });

  it('keeps picks across search and pages and stops at five cards', async () => {
    practiceServer();
    renderApp('/library/decks/7');
    const dialog = await openSuggestions();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Choose other cards' }));
    expect(within(dialog).getByText('Pick up to 5 cards. Practice won’t change your schedule.')).toBeDefined();

    const allCards = await within(dialog).findByRole('group', { name: 'Cards in this deck' });
    fireEvent.click(within(allCards).getByRole('checkbox', { name: 'What does the sodium pump move?' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show more cards' }));
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: 'What is a hypotonic solution?' }));
    expect(within(dialog).getByText('4 selected')).toBeDefined();

    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Search cards' }), {
      target: { value: 'endocytosis' },
    });
    const matches = await within(dialog).findByRole('group', { name: 'Matching cards' });
    expect(within(dialog).getByText('4 more selected cards are hidden by your search.')).toBeDefined();
    fireEvent.click(within(matches).getByRole('checkbox', { name: 'What is endocytosis?' }));
    expect(within(dialog).getByText('5 selected')).toBeDefined();
    expect(
      within(dialog)
        .getAllByRole('status')
        .map((status) => status.textContent),
    ).toContain('You picked 5, the most for one practice.');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Clear card search' }));
    const everyCard = await within(dialog).findByRole('group', { name: 'Cards in this deck' });
    expect(rowQuestions(everyCard)[0]).toBe('What is endocytosis?');
    expect(within(everyCard).getByRole('checkbox', { name: 'What is a hypertonic solution?' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(within(dialog).getByText('You picked 5, the most for one practice.')).toBeDefined();
    const endocytosis = within(everyCard).getByRole('checkbox', { name: 'What is endocytosis?' });
    endocytosis.focus();
    fireEvent.click(endocytosis);
    expect(within(dialog).getByText('4 selected')).toBeDefined();
    expect(endocytosis.isConnected).toBe(true);
    expect(document.activeElement).toBe(endocytosis);
    expect(rowQuestions(everyCard)[0]).toBe('What is endocytosis?');
    fireEvent.click(within(everyCard).getByRole('checkbox', { name: 'What is a hypertonic solution?' }));

    await startPractice(dialog, 5);
    expect(await screen.findByRole('heading', { name: 'What is osmosis?' })).toBeDefined();
    expect(screen.getByText('Practice 1 of 5')).toBeDefined();
  });

  it('logs each reveal, skip and repeat once, without the typed text', async () => {
    const server = practiceServer();
    using clock = vi.spyOn(performance, 'now');
    clock.mockReturnValue(0);
    renderApp('/library/decks/7');
    await startPractice(await openSuggestions(), 2);
    fireEvent.change(await screen.findByLabelText('Your answer (optional)'), { target: { value: 'private recall' } });
    clock.mockReturnValue(3_000);
    await revealAnswer();
    fireEvent.click(screen.getByRole('button', { name: 'Back to question' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to answer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Repeat later' }));
    await screen.findByRole('heading', { name: 'What does diffusion move?' });
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await screen.findByRole('heading', { name: 'What is osmosis?' });
    server.edit('31');
    clock.mockReturnValue(5_000);
    await revealAnswer();
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
    await screen.findByRole('heading', { name: 'Practice done' });

    await waitFor(() => expect(server.logged).toHaveLength(3));
    const revealed = { contentVersion: 1, outcome: 'REVEALED' };
    expect(server.logged).toEqual([
      { card: '31', entry: { ...revealed, revealMs: 3_000, answerTyped: true } },
      { card: '32', entry: { contentVersion: 1, outcome: 'SKIPPED' } },
      { card: '31', entry: { ...revealed, revealMs: 2_000, answerTyped: false } },
    ]);
    expect(JSON.stringify(server.fetcher.mock.calls)).not.toContain('private recall');
  });

  it('carries on without a message or a resend when the practice log fails', async () => {
    const server = practiceServer();
    renderApp('/library/decks/7');
    await startPractice(await openSuggestions(), 2);
    const failed = server.hold(/practice\/cards\/31\/reveals$/);
    await revealAnswer();
    await waitFor(() => expect(failed.started).toBe(true));
    await failed.release(jsonResponse(503));
    fireEvent.click(screen.getByRole('button', { name: 'Next card' }));
    await revealAnswer();

    expect(screen.queryByRole('alert')).toBeNull();
    await waitFor(() => expect(server.logged.map(({ card }) => card)).toEqual(['32']));
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
    expect(await screen.findByRole('heading', { name: /^2\scards practiced$/ })).toBeDefined();
  });

  it('counts a card once, skips without counting and repeats a card later', async () => {
    practiceServer();
    const { router } = renderApp('/library/decks/7?q=what');
    await startPractice(await openSuggestions(), 2);

    await revealAnswer();
    fireEvent.click(screen.getByRole('button', { name: 'Repeat later' }));
    expect(await screen.findByRole('heading', { name: 'What does diffusion move?' })).toBeDefined();
    expect(screen.getByText('Practice 2 of 3')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(await screen.findByRole('heading', { name: 'What is osmosis?' })).toBeDefined();
    expect(screen.getByText('Practice 3 of 3')).toBeDefined();
    await revealAnswer();
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
    expect(await screen.findByRole('heading', { name: /^1\scard practiced$/ })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Practice again' }));
    expect(await screen.findByText('Practice 1 of 2')).toBeDefined();
    fireEvent.click(screen.getByRole('link', { name: 'Stop practice' }));
    await screen.findByRole('region', { name: 'Suggested practice' });
    expect(router.state.location.pathname + router.state.location.search).toBe('/library/decks/7?q=what');
  });

  it('reveals the answer without reading the card again, and a repeat shows the card as edited', async () => {
    const server = practiceServer();
    renderApp('/library/decks/7');
    await startPractice(await openSuggestions(), 2);
    await screen.findByRole('heading', { name: 'What is osmosis?' });
    const cardReads = () => server.fetcher.mock.calls.filter(([path]) => /practice\/cards\/\d+$/.test(path)).length;
    const reads = cardReads();

    server.edit('31');
    fireEvent.click(screen.getByRole('button', { name: 'Show answer' }));
    expect(screen.getByRole('button', { name: 'Repeat later' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Answer 31' })).toBeDefined();
    expect(cardReads()).toBe(reads);

    fireEvent.click(screen.getByRole('button', { name: 'Repeat later' }));
    expect(await screen.findByRole('heading', { name: 'What does diffusion move?' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(await screen.findByRole('heading', { name: 'What is osmosis? (edited)' })).toBeDefined();
  });

  it('skips a card that left the deck and ends practice when the deck is gone', async () => {
    const server = practiceServer();
    renderApp('/library/decks/7');
    await startPractice(await openSuggestions(), 2);
    await screen.findByRole('heading', { name: 'What is osmosis?' });

    server.remove('32');
    await revealAnswer();
    fireEvent.click(screen.getByRole('button', { name: 'Repeat later' }));
    expect(await screen.findByText('A card you picked is no longer in this deck, so it was skipped.')).toBeDefined();
    expect(await screen.findByRole('heading', { name: 'What is osmosis?' })).toBeDefined();
    expect(screen.getByText('Practice 2 of 2')).toBeDefined();

    server.removeDeck();
    await revealAnswer();
    fireEvent.click(screen.getByRole('button', { name: 'Repeat later' }));
    expect(await screen.findByRole('heading', { name: 'This deck isn’t in your Library' })).toBeDefined();
    fireEvent.click(screen.getByRole('link', { name: 'Back to Library' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Stop practice' })).toBeNull());
  });

  it('keeps the step and offers Try again when a card read fails', async () => {
    const server = practiceServer();
    renderApp('/library/decks/7');
    const dialog = await openSuggestions();
    const read = server.hold(/practice\/cards\/31$/);
    await startPractice(dialog, 2);
    await waitFor(() => expect(read.started).toBe(true));
    await read.release(jsonResponse(503));

    expect(await screen.findByText('This card couldn’t load')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'What is osmosis?' })).toBeDefined();
    expect(screen.getByText('Practice 1 of 2')).toBeDefined();
  });

  it('starts no practice from a reload or a direct visit', async () => {
    practiceServer();
    const { router } = renderApp('/library/decks/7/practice');
    await screen.findByRole('region', { name: 'Suggested practice' });
    expect(router.state.location.pathname).toBe('/library/decks/7');
  });

  it('ignores a late answer after the learner stops or another account signs in', async () => {
    const server = practiceServer();
    renderApp('/library/decks/7');
    await startPractice(await openSuggestions(), 2);
    await screen.findByRole('heading', { name: 'What is osmosis?' });

    const next = server.hold(/practice\/cards\/32$/);
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(next.started).toBe(true));
    fireEvent.click(screen.getByRole('link', { name: 'Stop practice' }));
    await screen.findByRole('region', { name: 'Suggested practice' });
    await next.release();
    expect(screen.queryByRole('heading', { name: 'What does diffusion move?' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Stop practice' })).toBeNull();

    await startPractice(await openSuggestions(), 2);
    await screen.findByRole('heading', { name: 'What is osmosis?' });
    const lateNext = server.hold(/practice\/cards\/32$/);
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(lateNext.started).toBe(true));
    server.switchLearner('other_learner');
    fireEvent.blur(window);
    announceSessionChange();
    fireEvent.focus(window);
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Stop practice' })).toBeNull());
    await lateNext.release(jsonResponse(200, diffusion));
    expect(screen.queryByRole('heading', { name: 'What does diffusion move?' })).toBeNull();
  });

  it('reads the suggestions once when they answer before the card list', async () => {
    const server = practiceServer();
    const cards = server.hold(/^\/api\/v1\/decks\/7\/cards(\?|$)/);
    renderApp('/library/decks/7');
    const suggestionReads = () =>
      server.fetcher.mock.calls.filter(([path]) => path === '/api/v1/decks/7/practice/suggestions');
    await waitFor(() => expect(cards.started).toBe(true));
    await waitFor(() => expect(suggestionReads()).toHaveLength(1));

    await cards.release();
    expect(await screen.findByText('2 cards to practice')).toBeDefined();
    expect(suggestionReads()).toHaveLength(1);
  });

  it('waits for the suggestions when the sheet opens from the phone menu before they answer', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(width < 40rem)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const server = practiceServer();
    const suggestions = server.hold(/practice\/suggestions$/);
    renderApp('/library/decks/7');
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Focus practice' }));
    await act(() => import('./FocusPracticeDialog'));
    expect(await screen.findByText('Loading focus practice…')).toBeDefined();
    expect(screen.getByRole('dialog', { name: 'Focus practice' }).dataset.actionView).not.toBe('select');

    await suggestions.release();
    const dialog = await focusPracticeDialog();
    expect(within(dialog).getByText('2 selected')).toBeDefined();
    expect(within(dialog).getByRole('checkbox', { name: /What is osmosis\?\s*Missed/ })).toHaveProperty(
      'checked',
      true,
    );
  });

  it('keeps the sheet’s suggestions when a refresh answers while it is open', async () => {
    const server = practiceServer();
    renderApp('/library/decks/7');
    const dialog = await openSuggestions();
    const suggestionReads = () =>
      server.fetcher.mock.calls.filter(([path]) => path === '/api/v1/decks/7/practice/suggestions').length;
    const readsBefore = suggestionReads();

    server.edit('31');
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 31_000);
    try {
      act(() => focusManager.setFocused(false));
      act(() => focusManager.setFocused(true));
      await waitFor(() => expect(suggestionReads()).toBe(readsBefore + 1));
    } finally {
      clock.mockRestore();
      focusManager.setFocused(undefined);
    }
    expect(await screen.findByText('1 card to practice')).toBeDefined();
    expect(within(dialog).getByText('2 selected')).toBeDefined();
    expect(within(dialog).getByRole('checkbox', { name: /What is osmosis\?\s*Missed/ })).toHaveProperty(
      'checked',
      true,
    );
  });

  it('finishes with nothing practiced when every picked card left the deck', async () => {
    const server = practiceServer();
    renderApp('/library/decks/7');
    const dialog = await openSuggestions();
    server.remove('31');
    server.remove('32');
    await startPractice(dialog, 2);

    expect(await screen.findByRole('heading', { name: 'No cards practiced' })).toBeDefined();
    expect(screen.getByText('The cards you picked are no longer in this deck.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Practice again' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to Biology quiz' })).toBeDefined();
  });

  it('updates the suggestion row after a suggested card is deleted', async () => {
    wideLayout();
    practiceServer();
    renderApp('/library/decks/7');
    expect(await screen.findByText('2 cards to practice')).toBeDefined();

    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Delete card?' })).getByRole('button', { name: 'Delete' }),
    );
    expect(await screen.findByText('1 card to practice')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Practice' }));
    const dialog = await focusPracticeDialog();
    expect(within(dialog).queryByRole('checkbox', { name: /What is osmosis/ })).toBeNull();
  });

  it('drops a suggestion once the learner edits that card', async () => {
    wideLayout();
    practiceServer();
    renderApp('/library/decks/7');
    expect(await screen.findByText('2 cards to practice')).toBeDefined();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit card' }));
    fireEvent.change(await screen.findByLabelText('Question'), { target: { value: 'What is osmosis in plants?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    expect(await screen.findByText('1 card to practice')).toBeDefined();
  });

  it('opens the checklist from the study panel when nothing is suggested', async () => {
    wideLayout();
    practiceServer({ suggestions: [] });
    renderApp('/library/decks/7');

    fireEvent.click(await screen.findByRole('button', { name: 'Focus practice' }));
    const dialog = await focusPracticeDialog();
    expect(screen.queryByRole('region', { name: 'Suggested practice' })).toBeNull();
    const allCards = await within(dialog).findByRole('group', { name: 'Cards in this deck' });
    expect(within(allCards).queryByText('Missed')).toBeNull();
    for (const box of within(allCards).getAllByRole('checkbox')) fireEvent.click(box);
    expect(within(dialog).getByText('3 selected')).toBeDefined();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close focus practice' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Focus practice' })).toBeNull());
  });
});
