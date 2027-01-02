import { focusManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { loadPage, reloadPage } from '../../../shared/navigation/pageLoads';
import { jsonResponse, renderApp, requestBodyJson } from '../../../test/renderApp';
import { wideLayout } from '../../../test/wideLayout';

vi.mock(import('../../../shared/navigation/pageLoads'), async (importOriginal) => ({
  ...(await importOriginal()),
  loadPage: vi.fn(),
  reloadPage: vi.fn(),
}));

type StoredCard = {
  id: string;
  question: string;
  answer: string;
  explanation: string | null;
  memoryHook: string | null;
  source: string | null;
  contentVersion: number;
};
type Write = { method: string; path: string; body: unknown; csrf: string | null };

const deckPage = '/library/decks/7';
const osmosis: StoredCard = {
  id: '31',
  question: 'What is osmosis?',
  answer: 'Water moving across a selectively permeable membrane.',
  explanation: null,
  memoryHook: null,
  source: null,
  contentVersion: 1,
};
const photosynthesis: StoredCard = {
  ...osmosis,
  id: '32',
  question: 'What is photosynthesis?',
  answer: 'Making sugar.',
};
const cardsBeyondThisPage = { nextCursor: '31' };
const emptyQueue = { totalCards: 0, availableCards: 0, dueCards: 0, newCards: 0, nextReviewDate: null, cards: [] };

function recordSwitchStates(toggle: HTMLElement) {
  const changes: MutationRecord[] = [];
  const observer = new MutationObserver((records) => changes.push(...records));
  observer.observe(toggle, { attributeFilter: ['aria-checked'], attributeOldValue: true });
  return () =>
    [...changes, ...observer.takeRecords()].map(({ oldValue }) => oldValue).concat(toggle.getAttribute('aria-checked'));
}

function deletedCardResponse(requestId: string | null, cardCount: number) {
  return jsonResponse(200, {
    deletion: {
      requestId,
      deckId: '7',
      cardCount,
      undoUntil: new Date(Date.now() + 86_400_000).toISOString(),
      restored: false,
    },
    serverTime: new Date().toISOString(),
  });
}

const savedReviewer = {
  id: '1',
  setKey: 'statistics',
  title: 'Statistics practice',
  description: 'Practice descriptive statistics.',
  publisherName: 'Revue',
  cardCount: 1,
  retired: false,
  saveAllowed: true,
  savedAt: '2026-11-13T00:00:00Z',
};

/** A small in-memory server: writes change what later reads return, like the real one. */
function api({
  cards = [] as StoredCard[],
  failWrite = undefined as (() => Promise<Response>) | undefined,
  failRefresh = false,
  anotherDeck = false,
  pausedDeck = false,
  paused = false,
  due = [] as string[],
  caughtUpUntil = null as string | null,
  initialTitle = 'Biology quiz',
  oldCardPages = false,
  newCardsLeftToday = 10,
  allowanceUnknown = false,
  nextCursor = null as string | null,
} = {}) {
  let deckTitle: string | null = initialTitle;
  let leftToday = newCardsLeftToday;
  let archived = paused;
  let cursor = nextCursor;
  let stored = [...cards];
  let today = emptyQueue;
  let savedCardsRead: Promise<void> | undefined;
  const writes: Write[] = [];
  let deletion:
    { requestId: string; deckIds: string[]; deletedAt: string; undoUntil: string; restored: boolean } | undefined;
  let deletedTitle: string | null = null;
  function restoreDeck() {
    if (deletion) {
      deckTitle = deletedTitle;
      deletion.restored = true;
    }
  }
  const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
    if (path === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
    if (path === '/api/v1/auth/csrf')
      return jsonResponse(200, { token: 'csrf', headerName: 'X-XSRF-TOKEN', username: 'learner' });
    if (path === '/api/v1/me/saved-sets?limit=50&paused=false')
      return jsonResponse(200, { items: [], nextCursor: null });
    if (path === '/api/v1/me/saved-sets/1') return jsonResponse(200, savedReviewer);
    if (path === '/api/v1/me/saved-sets/1/cards') {
      if (savedCardsRead) await savedCardsRead;
      return jsonResponse(200, {
        deck: { id: '1', title: savedReviewer.title, cardCount: 1, archived: false },
        progress: { dueCards: 0, newCards: 1, newCardsLeftToday: leftToday, nextReviewDate: null },
        items: [{ id: '40', question: 'What is the median?', answer: 'The middle value in order.' }],
        dueCardIds: [],
        nextCursor: null,
      });
    }
    if (path.split('?')[0] === '/api/v1/cards/due') return jsonResponse(200, today);
    const deck = { id: '7', title: deckTitle, cardCount: stored.length, archived };
    if (method === 'GET') {
      if (path === '/api/v1/decks') {
        const items = deckTitle === null ? [] : [deck];
        if (anotherDeck) items.push({ id: '8', title: 'Chemistry', cardCount: 0, archived: false });
        if (pausedDeck) items.push({ id: '9', title: 'Physics past exam', cardCount: 3, archived: true });
        return jsonResponse(200, {
          items,
          undoableDeletions:
            deletion && !deletion.restored && Date.parse(deletion.undoUntil) > Date.now() ? [deletion] : [],
          serverTime: new Date().toISOString(),
        });
      }
      if (path.split('?')[0] === '/api/v1/decks/7/cards' && deckTitle !== null) {
        const dueIds = archived ? [] : due.filter((id) => stored.some((card) => card.id === id));
        const progress = {
          dueCards: dueIds.length,
          newCards: archived || caughtUpUntil ? 0 : stored.length - dueIds.length,
          newCardsLeftToday: allowanceUnknown ? undefined : leftToday,
          nextReviewDate: caughtUpUntil,
        };
        if (oldCardPages) return jsonResponse(200, { deck, items: stored, nextCursor: null });
        return failRefresh && writes.length
          ? jsonResponse(503)
          : jsonResponse(200, { deck, progress, items: stored, dueCardIds: dueIds, nextCursor: cursor });
      }
      return deckNotFound();
    }
    const body = init?.body ? requestBodyJson(init) : undefined;
    writes.push({ method, path, body, csrf: new Headers(init?.headers).get('X-XSRF-TOKEN') });
    if (failWrite) return failWrite();
    if (method === 'POST' && path === '/api/v1/decks') {
      deckTitle = (body as { title: string }).title;
      return jsonResponse(201, { id: '7', title: deckTitle, cardCount: 0 });
    }
    if (method === 'PATCH' && path === '/api/v1/decks/7/rename') {
      deckTitle = (body as { title: string }).title;
      return jsonResponse(200, { ...deck, title: deckTitle });
    }
    if (path === '/api/v1/decks/7/archive') {
      archived = method === 'PUT';
      return jsonResponse(204);
    }
    if (method === 'POST' && path === '/api/v1/decks/deletions') {
      const requestId = new Headers(init?.headers).get('Idempotency-Key')!;
      if (deletion?.requestId !== requestId) {
        deletedTitle = deckTitle;
        deckTitle = null;
        deletion = {
          requestId,
          deckIds: ['7'],
          deletedAt: new Date().toISOString(),
          undoUntil: new Date(Date.now() + 60_000).toISOString(),
          restored: false,
        };
      }
      return jsonResponse(200, { deletion, serverTime: new Date().toISOString() });
    }
    if (method === 'POST' && deletion && path === `/api/v1/decks/deletions/${deletion.requestId}/undo`) {
      restoreDeck();
      return jsonResponse(200, { items: [{ ...deck, title: deckTitle }] });
    }
    if (method === 'POST' && path === '/api/v1/decks/bulk') return jsonResponse(204);
    if (method === 'POST' && path === '/api/v1/decks/7/cards') {
      const added = { ...osmosis, ...(body as object), id: String(40 + stored.length) };
      stored = [...stored, added];
      return jsonResponse(201, added);
    }
    if (method === 'PATCH' && path === '/api/v1/cards/31') {
      const edited = { ...osmosis, ...(body as object), contentVersion: 2 };
      stored = stored.map((card) => (card.id === '31' ? edited : card));
      return jsonResponse(200, edited);
    }
    if (method === 'POST' && path === '/api/v1/decks/7/cards/deletions') {
      const ids = new Set((body as { cards: { id: string }[] }).cards.map(({ id }) => id));
      stored = stored.filter((card) => !ids.has(card.id));
      return deletedCardResponse(new Headers(init?.headers).get('Idempotency-Key'), ids.size);
    }
    return deckNotFound();
  });
  vi.stubGlobal('fetch', fetcher);
  return {
    writes,
    fetcher,
    restoreDeck,
    holdSavedCardsRead: (pending: Promise<void>) => {
      savedCardsRead = pending;
    },
    setToday: (queue: typeof emptyQueue & { unintroducedCards?: number }) => {
      today = queue;
    },
    replaceCards: (next: StoredCard[]) => {
      stored = [...next];
    },
    setNextCursor: (next: string | null) => {
      cursor = next;
    },
    removeDeck: () => {
      deckTitle = null;
    },
    setNewCardsLeftToday: (left: number) => {
      leftToday = left;
    },
  };
}

/** jsdom has no layout. The list starts phone-sized and widen() reports a tablet-or-wider list, like a turned phone. */
function resizableLayout() {
  const watched = new Map<object, { report: ResizeObserverCallback; target: Element }>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      readonly report: ResizeObserverCallback;
      constructor(report: ResizeObserverCallback) {
        this.report = report;
      }
      observe(target: Element) {
        watched.set(this, { report: this.report, target });
      }
      unobserve() {}
      disconnect() {
        watched.delete(this);
      }
    },
  );
  return {
    widen: () =>
      act(async () => {
        for (const { report, target } of watched.values()) {
          report([{ target, contentRect: { width: 1000 } } as unknown as ResizeObserverEntry], {} as never);
        }
      }),
  };
}

function firstWriteHeld(answer: () => Response, later: () => Response = answer) {
  const held: { release?: () => void } = {};
  let writes = 0;
  const failWrite = () => {
    writes += 1;
    if (writes > 1) return Promise.resolve(later());
    return new Promise<Response>((resolve) => {
      held.release = () => resolve(answer());
    });
  };
  return { held, failWrite };
}

function isLocked(label: string) {
  return screen.getByLabelText<HTMLInputElement | HTMLTextAreaElement>(label).readOnly;
}

/** fireEvent would also change a locked field, which a learner can't type into. */
function type(label: string, text: string) {
  expect(isLocked(label), `${label} is locked`).toBe(false);
  fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
}

/** The deck API answers a missing deck or card with its own reason, unlike a server that lacks the route. */
function deckNotFound() {
  return jsonResponse(404, { reason: 'NOT_FOUND' });
}

/** The older server's token names no learner and it has no deck routes. An unverifiable one can't answer for its token. */
function serverThatRollsBack(fetcher: ReturnType<typeof api>['fetcher']) {
  const respond = fetcher.getMockImplementation()!;
  const server = { state: 'current' as 'current' | 'older' | 'unverifiable' };
  fetcher.mockImplementation(async (path: string, init?: RequestInit) => {
    if (server.state === 'current') return respond(path, init);
    if (path === '/api/v1/auth/csrf') {
      return server.state === 'older'
        ? jsonResponse(200, { token: 'older', headerName: 'X-XSRF-TOKEN' })
        : jsonResponse(503);
    }
    return path.startsWith('/api/v1/decks') ? jsonResponse(404) : respond(path, init);
  });
  return server;
}

function editorRecovery() {
  return screen.getByText(/^Revue changed while this page was open, so this wasn’t sent/).closest('[role="alert"]')!
    .parentElement!;
}

function clickWithFocus(button: HTMLElement) {
  button.focus();
  fireEvent.click(button);
}

async function openNewCard() {
  const action = await screen.findByRole('button', { name: /^Add cards?$/ });
  fireEvent.click(action);
  const menu = screen.queryByRole('dialog', { name: 'Add cards' });
  if (menu) fireEvent.click(within(menu).getByRole('button', { name: 'Add card' }));
  await screen.findByRole('heading', { name: 'New card' });
}

async function openDeckSettings() {
  fireEvent.click(await screen.findByTitle('Deck settings'));
}

describe('personal decks', () => {
  it('shows the card count on the next deck in the Library stack', async () => {
    api({ anotherDeck: true });
    renderApp('/library');

    const next = await screen.findByRole('button', { name: 'Next deck: Chemistry', description: /^0\s+cards$/ });
    expect(within(next).getByText('0 cards')).toBeDefined();
  });

  it('starts each deck search at the first match in the Library stack', async () => {
    api({ anotherDeck: true });
    renderApp('/library');
    const stack = await screen.findByRole('region', { name: 'Decks' });
    fireEvent.click(await within(stack).findByRole('button', { name: /^Next deck: Chemistry/ }));
    expect(within(stack).getByRole('link', { name: 'Open Chemistry' })).toBeDefined();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search decks' }), { target: { value: 'y' } });

    expect(within(stack).getByRole('link', { name: 'Open Biology quiz' })).toBeDefined();
  });

  it('restores the Library search after a visit to a matching deck', async () => {
    api({ anotherDeck: true, cards: [osmosis] });
    renderApp('/library');
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Search decks' }), {
      target: { value: 'Biology' },
    });
    fireEvent.click(screen.getAllByRole('link', { name: 'Open Biology quiz' })[0]);
    await screen.findByRole('heading', { name: 'Biology quiz', level: 1 });
    fireEvent.click(screen.getAllByRole('link', { name: 'Library' })[0]);
    expect(await screen.findByRole('searchbox', { name: 'Search decks' })).toHaveProperty('value', 'Biology');
  });

  it('reuses a Today read from the last 30 seconds for Library due counts, while Today reads again', async () => {
    const { fetcher } = api();
    const todayReads = () =>
      fetcher.mock.calls.filter(([path]) => typeof path === 'string' && path.startsWith('/api/v1/cards/due')).length;
    renderApp('/today');
    await waitFor(() => expect(todayReads()).toBe(1));

    fireEvent.click(screen.getAllByRole('link', { name: 'Library' })[0]);
    await screen.findByRole('heading', { name: 'Library', level: 1 });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(todayReads()).toBe(1);

    fireEvent.click(screen.getAllByRole('link', { name: 'Today' })[0]);
    await waitFor(() => expect(todayReads()).toBe(2));
  });

  it('reads the Library again on a return to the app once its lists are 30 seconds old or another tab saved a change', async () => {
    const { fetcher } = api();
    renderApp('/library');
    await screen.findByRole('heading', { name: 'Library', level: 1 });
    await waitFor(() => expect(fetcher.mock.calls.some(([path]) => path === '/api/v1/decks')).toBe(true));
    const listReads = () =>
      fetcher.mock.calls.filter(([path]) => path === '/api/v1/decks' || path.startsWith('/api/v1/me/saved-sets?'))
        .length;
    const readsBefore = listReads();
    async function returnToTheApp() {
      await act(async () => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    }

    try {
      await returnToTheApp();
      expect(listReads()).toBe(readsBefore);

      await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
      localStorage.setItem('revue.last-write', String(Date.now()));
      await returnToTheApp();
      expect(listReads()).toBe(readsBefore + 2);

      const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 31_000);
      try {
        await returnToTheApp();
      } finally {
        clock.mockRestore();
      }
      expect(listReads()).toBe(readsBefore + 4);
    } finally {
      focusManager.setFocused(undefined);
    }
  });

  it('on a tablet, switches between Active and Paused decks in one tap', async () => {
    api({ pausedDeck: true });
    renderApp('/library');
    const status = await screen.findByRole('group', { name: 'Review status' });
    expect(within(status).getByRole('button', { name: 'Active 1' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(status).getByRole('button', { name: 'Paused 1' }));
    expect((await screen.findAllByRole('link', { name: 'Open Physics past exam' })).length).toBeGreaterThan(0);
    expect(within(status).getByRole('button', { name: 'Paused 1' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps paused decks under Paused and points a search to them', async () => {
    api({ pausedDeck: true });
    renderApp('/library');
    fireEvent.click(await screen.findByRole('button', { name: 'Review status: Active' }));
    const showDecks = screen.getByRole('group', { name: 'Show decks' });
    expect(within(showDecks).getByRole('button', { name: 'Active 1' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('link', { name: 'Open Physics past exam' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Review status: Active' }));

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search decks' }), { target: { value: 'physics' } });
    expect(await screen.findByText('No active decks match. 1 paused deck matches.')).toBeDefined();
    clickWithFocus(screen.getByRole('button', { name: 'Show paused decks' }));

    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Library' })));
    expect(screen.getByRole('button', { name: 'Review status: Paused' })).toBeDefined();
    expect(screen.getAllByRole('link', { name: 'Open Physics past exam' }).length).toBeGreaterThan(0);
  });

  it('clears a search without matches and returns to the decks', async () => {
    api({ anotherDeck: true });
    renderApp('/library');
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Search decks' }), { target: { value: 'osmosis' } });
    expect(screen.queryByRole('link', { name: 'Open Biology quiz' })).toBeNull();
    clickWithFocus(screen.getByRole('button', { name: 'Clear search' }));

    expect(screen.getAllByRole('link', { name: 'Open Biology quiz' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('searchbox', { name: 'Search decks' })).toHaveProperty('value', '');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Library' })));
  });

  it('opens the paused decks when none is active', async () => {
    api({ paused: true });
    renderApp('/library');
    expect(await screen.findByText('Your deck is paused. Resume it to review it again.')).toBeDefined();
    clickWithFocus(screen.getByRole('button', { name: 'Show paused decks' }));

    expect(screen.getAllByRole('link', { name: 'Open Biology quiz' }).length).toBeGreaterThan(0);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Library' })));
  });

  it('resumes a paused deck from its page and moves focus to Start', async () => {
    wideLayout();
    const server = api({ paused: true, cards: [osmosis] });
    renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Resume reviews' }));

    expect(await screen.findByText('Deck resumed.')).toBeDefined();
    expect(server.writes.at(-1)).toMatchObject({ method: 'DELETE', path: '/api/v1/decks/7/archive', csrf: 'csrf' });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Start review' })));
  });

  it('lists due cards under Due now, before the other cards', async () => {
    const photosynthesis = {
      ...osmosis,
      id: '32',
      question: 'What is photosynthesis?',
      answer: 'Making sugar from light.',
    };
    api({ cards: [photosynthesis, osmosis], due: ['32'] });
    renderApp(deckPage);

    const review = await screen.findByRole('link', { name: 'Review 1 due' });
    expect(review.getAttribute('href')).toBe('/review/deck-7');
    const list = screen.getByRole('list', { name: 'Cards' });
    const order = [...list.querySelectorAll('h2, [data-card-row]')].map((element) =>
      element.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(order.slice(0, 4)).toEqual([
      'Due now · 1',
      expect.stringContaining('What is photosynthesis?'),
      'Other cards · 1',
      expect.stringContaining('What is osmosis?'),
    ]);
    expect(screen.getByRole('button', { name: /What is photosynthesis\?.*Due today/ })).toBeDefined();
    expect(screen.queryByRole('group', { name: 'Show cards' })).toBeNull();
  });

  it('leaves out the group labels when a paused deck has nothing due, even from an old Due only link', async () => {
    api({ paused: true, cards: [osmosis] });
    renderApp(`${deckPage}?due=1`);
    expect(await screen.findByRole('button', { name: /^What is osmosis/ })).toBeDefined();
    expect(screen.queryByRole('heading', { name: /Due now|Other cards/ })).toBeNull();
  });

  it('focuses Add cards after resuming a caught-up deck', async () => {
    api({ paused: true, cards: [osmosis], caughtUpUntil: '2026-11-20' });
    renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Resume reviews' }));
    await screen.findByText('Next review Fri, Nov 20');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add cards' })));
  });

  it('shows the next review date and offers Add cards when a deck is caught up', async () => {
    api({ cards: [osmosis], caughtUpUntil: '2026-11-20' });
    renderApp(deckPage);

    expect(await screen.findByText('Next review Fri, Nov 20')).toBeDefined();
    expect(screen.queryByRole('link', { name: /Review|Start/ })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Add cards' })).toHaveLength(1);
    expect(screen.queryByRole('group', { name: 'Show cards' })).toBeNull();
  });

  it('shows how many of today’s 10 new cards are left in a pill beside the card count', async () => {
    api({ cards: [osmosis], newCardsLeftToday: 3 });
    renderApp(deckPage);

    expect(await screen.findByText('3 new cards left today')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Start review' })).toBeDefined();
  });

  it('replaces Start with Add cards once today’s new cards are used', async () => {
    api({ cards: [osmosis], newCardsLeftToday: 0 });
    renderApp(deckPage);

    expect(await screen.findByText('New cards tomorrow')).toBeDefined();
    expect(screen.queryByRole('link', { name: /Review|Start/ })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Add cards' })).toHaveLength(1);
  });

  it('keeps Start and hides the count when an older server leaves the allowance out', async () => {
    api({ cards: [osmosis], allowanceUnknown: true });
    renderApp(deckPage);

    expect(await screen.findByRole('link', { name: 'Start review' })).toBeDefined();
    expect(screen.queryByText(/new cards? left today|New cards tomorrow/)).toBeNull();
  });

  it('refreshes an open deck when the study day changes at Manila midnight', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-11-20T15:59:50Z') });
    try {
      const server = api({ cards: [osmosis], newCardsLeftToday: 0 });
      renderApp(deckPage);
      expect(await screen.findByText('New cards tomorrow')).toBeDefined();
      server.setNewCardsLeftToday(10);
      await act(() => vi.advanceTimersByTimeAsync(11_000));
      expect(await screen.findByText('10 new cards left today')).toBeDefined();
      expect(screen.getByRole('link', { name: 'Start review' })).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('offers a way back to Library from the top of a deck page', async () => {
    api({ cards: [osmosis] });
    renderApp(deckPage);
    await screen.findByRole('heading', { name: 'Biology quiz', level: 1 });

    fireEvent.click(within(screen.getByRole('banner')).getByRole('link', { name: 'Back to Library' }));
    expect(await screen.findByRole('heading', { name: 'Library', level: 1 })).toBeDefined();
    expect(within(screen.getByRole('banner')).queryByRole('link', { name: 'Back to Library' })).toBeNull();
  });

  it('keeps an unsaved editor when a background refresh removes its card from the results', async () => {
    wideLayout();
    const { replaceCards, writes } = api({ cards: [osmosis] });
    const { queryClient } = renderApp(`${deckPage}?q=osmosis`);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit card' }));
    await screen.findByLabelText('Answer');
    type('Answer', 'Keep my unsaved correction');

    replaceCards([]);
    await act(() => queryClient.invalidateQueries({ queryKey: ['decks'] }));
    await screen.findByText('0 cards');

    expect(screen.getByLabelText('Answer')).toHaveProperty('value', 'Keep my unsaved correction');
    expect(screen.queryByText(/^No cards match/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('Answer')).toHaveProperty('value', 'Keep my unsaved correction');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.queryByLabelText('Answer')).toBeNull();
    expect(screen.getByText('No cards match “osmosis”.')).toBeDefined();
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Cards' }));
    expect(writes).toEqual([]);
  });

  it('keeps a draft when its deck disappears and a save is rejected', async () => {
    wideLayout();
    const { removeDeck } = api({ cards: [osmosis], failWrite: async () => deckNotFound() });
    const { queryClient } = renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit card' }));
    type('Answer', 'Keep this until I can copy it');
    removeDeck();
    await act(() => queryClient.invalidateQueries({ queryKey: ['decks'] }));
    await screen.findByText('This deck isn’t in your Library.');
    expect(screen.getByLabelText('Answer')).toHaveProperty('value', 'Keep this until I can copy it');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    await screen.findByText('This is no longer in your Library. It may have been deleted in another tab.');
    expect(screen.getByLabelText('Answer')).toHaveProperty('value', 'Keep this until I can copy it');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(screen.queryByLabelText('Answer')).toBeNull());
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Back to Library' })).toBeDefined();
  });

  it('only saves an edited card when its draft differs from the original', async () => {
    wideLayout();
    const { writes } = api({ cards: [osmosis] });
    renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit card' }));
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save card' });

    expect(save.getAttribute('aria-disabled')).toBe('true');
    type('Source', 'Class notes');
    expect(save.getAttribute('aria-disabled')).toBe('false');
    type('Source', '');
    expect(save.getAttribute('aria-disabled')).toBe('true');
    fireEvent.submit(save.form!);
    expect(writes).toEqual([]);

    type('Answer', 'A corrected answer.');
    fireEvent.click(save);
    expect(await screen.findByText('Card saved.')).toBeDefined();
    expect(writes).toHaveLength(1);
  });

  it('keeps one draft at a time and asks before switching to another card', async () => {
    wideLayout();
    const { writes } = api({ cards: [osmosis, { ...osmosis, id: '32', question: 'Second question' }] });
    renderApp(deckPage);
    const preview = () => within(screen.getByRole('region', { name: 'Selected card' }));
    expect(await screen.findByRole('button', { name: /^What is osmosis\?/, pressed: true })).toBeDefined();
    const paneButtons = preview().getAllByRole('button');
    expect(paneButtons.at(-2)).toBe(preview().getByRole('button', { name: 'Delete' }));
    expect(paneButtons.at(-1)).toBe(preview().getByRole('button', { name: 'Edit card' }));
    fireEvent.click(preview().getByRole('button', { name: 'Edit card' }));
    type('Answer', 'Unsaved correction');

    const second = screen.getByRole('button', { name: /^Second question/ });
    fireEvent.click(second);
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('Answer')).toHaveProperty('value', 'Unsaved correction');

    fireEvent.click(second);
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.queryByLabelText('Answer')).toBeNull();
    expect(preview().getByText('Second question')).toBeDefined();
    expect(second.getAttribute('aria-pressed')).toBe('true');
    expect(writes).toEqual([]);
  });

  it('opens, edits and adds cards full screen on phones', async () => {
    api({ cards: [osmosis] });
    renderApp(deckPage);
    const row = await screen.findByRole('button', { name: /^What is osmosis\?/ });
    expect(row.getAttribute('aria-haspopup')).toBe('dialog');
    expect(screen.queryByRole('region', { name: 'Selected card' })).toBeNull();

    fireEvent.click(row);
    const card = screen.getByRole('dialog', { name: osmosis.question });
    expect(within(card).getByText(osmosis.answer)).toBeDefined();
    expect(document.activeElement).toBe(within(card).getByRole('heading', { name: osmosis.question }));
    fireEvent.click(within(card).getByRole('button', { name: 'Back to cards' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(row);

    fireEvent.click(row);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Edit card' }));
    const editScreen = screen.getByRole('dialog', { name: 'Edit card' });
    expect(within(editScreen).getByLabelText('Question')).toHaveProperty('value', osmosis.question);
    fireEvent.click(within(editScreen).getByRole('button', { name: 'Cancel' }));
    const cardScreen = screen.getByRole('dialog', { name: osmosis.question });
    expect(document.activeElement).toBe(within(cardScreen).getByRole('heading', { name: osmosis.question }));
    fireEvent.click(within(cardScreen).getByRole('button', { name: 'Back to cards' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^What is osmosis\?/ }));

    await openNewCard();
    const newCard = screen.getByRole('dialog', { name: 'New card' });
    expect(within(newCard).queryByRole('button', { name: 'Back to cards' })).toBeNull();
    expect(within(newCard).getByRole('button', { name: 'Save card' }).getAttribute('form')).toBe(
      newCard.querySelector('form')?.id,
    );
    type('Question', 'Unsaved question');
    fireEvent.click(within(newCard).getByRole('button', { name: 'Close new card editor' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add cards' }));
  });

  it('filters a deck whose cards are all loaded on every key, without asking the server', async () => {
    const { fetcher } = api({ cards: [osmosis, photosynthesis] });
    const { router } = renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Search cards' }));
    const field = await screen.findByRole('searchbox', { name: 'Search cards' });

    vi.useFakeTimers();
    try {
      fireEvent.change(field, { target: { value: 'PER' } });
      await act(() => vi.advanceTimersByTimeAsync(100));
      fireEvent.change(field, { target: { value: 'PERMEABLE' } });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(screen.getByRole('button', { name: /^What is osmosis\?/ })).toBeDefined();
      expect(screen.queryByRole('button', { name: /^What is photosynthesis\?/ })).toBeNull();

      fireEvent.change(field, { target: { value: 'awewaewaewa' } });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(screen.getByText('No cards match “awewaewaewa”.')).toBeDefined();
      expect(screen.queryByText('Searching cards…')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
    expect(fetcher.mock.calls.filter(([path]) => path.startsWith('/api/v1/decks/7/cards?'))).toEqual([]);
    expect(router.state.location.search).toBe('');
  });

  it('writes a search of loaded cards to the URL once typing pauses for 300 ms', async () => {
    api({ cards: [osmosis, photosynthesis] });
    const { router } = renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Search cards' }));
    const field = await screen.findByRole('searchbox', { name: 'Search cards' });

    vi.useFakeTimers();
    try {
      fireEvent.change(field, { target: { value: 'osm' } });
      await act(() => vi.advanceTimersByTimeAsync(0));
      await act(() => vi.advanceTimersByTimeAsync(200));
      fireEvent.change(field, { target: { value: 'osmosis' } });
      await act(() => vi.advanceTimersByTimeAsync(0));
      await act(() => vi.advanceTimersByTimeAsync(299));
      expect(router.state.location.search).toBe('');
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(router.state.location.search).toBe('?q=osmosis');
      expect(field).toHaveProperty('value', 'osmosis');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a card opened right after typing open when the search reaches the URL', async () => {
    api({ cards: [osmosis, photosynthesis] });
    const { router } = renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Search cards' }));
    const field = await screen.findByRole('searchbox', { name: 'Search cards' });

    vi.useFakeTimers();
    try {
      fireEvent.change(field, { target: { value: 'osmosis' } });
      await act(() => vi.advanceTimersByTimeAsync(0));
      fireEvent.click(screen.getByRole('button', { name: /^What is osmosis\?/ }));
      expect(screen.getByRole('button', { name: 'Edit card' })).toBeDefined();
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(router.state.location.search).toBe('?q=osmosis');
      expect(screen.getByRole('button', { name: 'Edit card' })).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds a typed search out of the URL while a card has unsaved edits, so no discard prompt appears', async () => {
    wideLayout();
    api({ cards: [osmosis, photosynthesis] });
    const { router } = renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit card' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    const field = await screen.findByRole('searchbox', { name: 'Search cards' });

    vi.useFakeTimers();
    try {
      fireEvent.change(field, { target: { value: 'osmosis' } });
      await act(() => vi.advanceTimersByTimeAsync(0));
      fireEvent.click(screen.getByRole('button', { name: 'Edit card' }));
      type('Answer', 'Unsaved answer');
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(router.state.location.search).toBe('');
      expect(screen.queryByRole('dialog', { name: 'Discard your changes?' })).toBeNull();
      expect(screen.getByLabelText('Answer')).toHaveProperty('value', 'Unsaved answer');
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops a typed search that has not reached the URL when Back is pressed', async () => {
    api({ cards: [osmosis, photosynthesis] });
    const { router } = renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Search cards' }));
    const field = await screen.findByRole('searchbox', { name: 'Search cards' });
    fireEvent.change(field, { target: { value: 'osmosis' } });
    await waitFor(() => expect(router.state.location.search).toBe('?q=osmosis'));

    vi.useFakeTimers();
    try {
      fireEvent.change(field, { target: { value: 'photosynthesis' } });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(screen.queryByRole('button', { name: /^What is osmosis\?/ })).toBeNull();
      await act(() => router.navigate(-1));
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(router.state.location.search).toBe('');
      expect(screen.getByRole('button', { name: /^What is osmosis\?/ })).toBeDefined();
      expect(screen.getByRole('button', { name: /^What is photosynthesis\?/ })).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens the next deck without the search typed in the previous one', async () => {
    const { fetcher } = api({ anotherDeck: true, cards: [osmosis, photosynthesis] });
    const { router } = renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Search cards' }));
    const field = await screen.findByRole('searchbox', { name: 'Search cards' });

    vi.useFakeTimers();
    try {
      fireEvent.change(field, { target: { value: 'osmosis' } });
      await act(() => vi.advanceTimersByTimeAsync(0));
      await act(() => router.navigate('/library/decks/8'));
      await act(() => vi.advanceTimersByTimeAsync(300));
    } finally {
      vi.useRealTimers();
    }
    const nextDeckReads = () =>
      fetcher.mock.calls.map(([path]) => path).filter((path) => path.startsWith('/api/v1/decks/8/cards'));
    await waitFor(() => expect(nextDeckReads().length).toBeGreaterThan(0));
    expect(nextDeckReads().filter((path) => path.includes('q='))).toEqual([]);
    expect(router.state.location.pathname).toBe('/library/decks/8');
    expect(router.state.location.search).toBe('');
  });

  it('drops a typed search that has not reached the URL when the learner leaves the deck', async () => {
    api({ cards: [osmosis, photosynthesis] });
    const { router } = renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Search cards' }));
    const field = await screen.findByRole('searchbox', { name: 'Search cards' });

    vi.useFakeTimers();
    try {
      fireEvent.change(field, { target: { value: 'osmosis' } });
      await act(() => vi.advanceTimersByTimeAsync(0));
      await act(() => router.navigate('/library'));
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(router.state.location.pathname).toBe('/library');
      expect(router.state.location.search).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('filters a saved reviewer whose cards are all loaded on every key, without asking the server', async () => {
    const { fetcher } = api();
    const { router } = renderApp('/library?shelf=saved&set=1');
    fireEvent.click(await screen.findByRole('button', { name: 'Search cards' }));
    const field = await screen.findByRole('searchbox', { name: 'Search cards' });
    const cardQuery = () => new URLSearchParams(router.state.location.search).get('cardQuery');

    vi.useFakeTimers();
    try {
      fireEvent.change(field, { target: { value: 'awewaewaewa' } });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(screen.getByText('No cards match “awewaewaewa”.')).toBeDefined();
      fireEvent.change(field, { target: { value: 'MIDDLE' } });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(screen.getByRole('button', { name: /^What is the median\?/ })).toBeDefined();
      expect(cardQuery()).toBeNull();
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(cardQuery()).toBe('MIDDLE');
    } finally {
      vi.useRealTimers();
    }
    expect(fetcher.mock.calls.filter(([path]) => path.startsWith('/api/v1/me/saved-sets/1/cards?'))).toEqual([]);
  });

  it('searches the server once a refresh shows more cards than the deck had loaded', async () => {
    const { fetcher, setNextCursor } = api({ cards: [osmosis] });
    const { queryClient, router } = renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Search cards' }));
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Search cards' }), { target: { value: 'osmosis' } });
    await waitFor(() => expect(router.state.location.search).toBe('?q=osmosis'));
    const searches = () => fetcher.mock.calls.filter(([path]) => path === '/api/v1/decks/7/cards?q=osmosis');
    expect(searches()).toEqual([]);

    setNextCursor('31');
    await act(() => queryClient.invalidateQueries({ queryKey: ['decks'] }));
    await waitFor(() => expect(searches()).toHaveLength(1));
    expect(await screen.findByRole('button', { name: /^What is osmosis\?/ })).toBeDefined();
  });

  it('sends one search after typing pauses and cancels an update when Escape clears the search', async () => {
    const { fetcher } = api({ cards: [osmosis], ...cardsBeyondThisPage });
    renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Search cards' }));
    const field = await screen.findByRole('searchbox', { name: 'Search cards' });
    const searches = () => fetcher.mock.calls.map(([path]) => path).filter((path) => path.includes('?q='));
    const advance = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds));

    vi.useFakeTimers();
    try {
      fireEvent.compositionStart(field);
      fireEvent.change(field, { target: { value: 'o' } });
      await advance(500);
      expect(searches()).toEqual([]);
      fireEvent.compositionEnd(field);
      await advance(250);
      fireEvent.change(field, { target: { value: 'osmosis' } });
      await advance(299);
      expect(searches()).toEqual([]);
      await advance(1);
      expect(searches()).toEqual(['/api/v1/decks/7/cards?q=osmosis']);

      fireEvent.change(field, { target: { value: 'membrane' } });
      fireEvent.keyDown(field, { key: 'Escape' });
      await advance(500);
      expect(searches()).toEqual(['/api/v1/decks/7/cards?q=osmosis']);
      expect(field).toHaveProperty('value', '');
      expect(document.activeElement).toBe(field);
    } finally {
      vi.useRealTimers();
    }
  });

  it('aborts an obsolete card search when a newer search starts', async () => {
    const { fetcher } = api({ cards: [osmosis], ...cardsBeyondThisPage });
    const ordinary = fetcher.getMockImplementation()!;
    let obsoleteSignal: AbortSignal | undefined;
    fetcher.mockImplementation((path, init) => {
      if (path.endsWith('?q=old')) {
        obsoleteSignal = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          obsoleteSignal?.addEventListener('abort', () => reject(obsoleteSignal?.reason));
        });
      }
      return ordinary(path, init);
    });
    renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Search cards' }));
    const search = await screen.findByRole('searchbox', { name: 'Search cards' });
    fireEvent.change(search, { target: { value: 'old' } });
    fireEvent.submit(search.closest('form')!);
    await waitFor(() => expect(obsoleteSignal).toBeDefined());
    fireEvent.change(search, { target: { value: 'osmosis' } });
    fireEvent.submit(search.closest('form')!);
    await waitFor(() => expect(obsoleteSignal?.aborted).toBe(true));
    expect(await screen.findByRole('searchbox', { name: 'Search cards' })).toHaveProperty('value', 'osmosis');
  });

  it('waits for an unsaved edit to close before updating search results', async () => {
    wideLayout();
    const { fetcher } = api({ cards: [osmosis], ...cardsBeyondThisPage });
    renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit card' }));
    type('Answer', 'Unsaved answer');

    vi.useFakeTimers();
    try {
      type('Search cards', 'osmosis');
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(screen.getByText('Finish editing to update results.')).toBeDefined();
      expect(fetcher.mock.calls.some(([path]) => path.includes('?q='))).toBe(false);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByLabelText('Answer')).toHaveProperty('value', 'Unsaved answer');

      fireEvent.submit(screen.getByRole('searchbox', { name: 'Search cards' }).closest('form')!);
      const discard = screen.getByRole('dialog', { name: 'Discard your changes?' });
      fireEvent.click(within(discard).getByRole('button', { name: /^Keep editing$/ }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByLabelText('Answer')).toHaveProperty('value', 'Unsaved answer');
      expect(fetcher.mock.calls.some(([path]) => path.includes('?q='))).toBe(false);

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(fetcher.mock.calls.some(([path]) => path.endsWith('/cards?q=osmosis'))).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lists private decks in Library', async () => {
    api();
    renderApp('/library');
    const decks = within(await screen.findByRole('region', { name: 'My decks' }));
    const carousel = await decks.findByRole('region', { name: 'Decks' });
    expect(within(carousel).getByRole('link', { name: 'Open Biology quiz' }).getAttribute('href')).toBe(deckPage);
  });

  it('creates a deck with a CSRF-protected request and opens it ready for the first card', async () => {
    const { writes } = api();
    renderApp('/library/decks/new');
    await screen.findByLabelText('Name');
    const namingSteps = within(screen.getByRole('list', { name: 'Steps' }));
    expect(namingSteps.getByRole('listitem', { current: 'step' }).textContent).toContain('Name it');
    expect(namingSteps.getByText('Add cards')).toBeDefined();
    type('Name', 'Chemistry finals');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByRole('heading', { name: 'Chemistry finals', level: 1 })).toBeDefined();
    expect(await screen.findByRole('heading', { name: 'New card' })).toBeDefined();
    expect(
      within(screen.getByRole('dialog', { name: 'New card' })).getByRole('button', { name: 'Save card' }),
    ).toBeDefined();
    const addingSteps = within(await screen.findByRole('list', { name: 'Steps' }));
    expect(addingSteps.getByRole('listitem', { current: 'step' }).textContent).toContain('Add cards');
    expect(addingSteps.getByText(', done')).toBeDefined();
    expect(screen.queryByText('0 cards')).toBeNull();
    expect(writes).toEqual([
      { method: 'POST', path: '/api/v1/decks', body: { title: 'Chemistry finals' }, csrf: 'csrf' },
    ]);
  });

  it('keeps the workspace usable when a deck page fails to render', async () => {
    const reactLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    api({ cards: [osmosis], oldCardPages: true });
    renderApp(deckPage);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Something went wrong', level: 1 })),
    );
    expect(screen.getByText('This page stopped working. Cards and progress you saved are safe.')).toBeDefined();
    const today = screen.getByRole('link', { name: 'Go to Today' });
    const retry = screen.getByRole('button', { name: 'Try again' });
    expect(today.getAttribute('href')).toBe('/today');
    expect(today.nextElementSibling).toBe(retry);
    fireEvent.click(retry);
    expect(reloadPage).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getAllByRole('link', { name: 'Library' })[0]);
    expect(await screen.findByRole('heading', { name: 'Library', level: 1 })).toBeDefined();
    expect(screen.queryByText('Something went wrong')).toBeNull();
    reactLog.mockRestore();
  });

  it('cancels creating a deck back to Library without a request', async () => {
    const { writes } = api();
    renderApp('/library/decks/new');
    const cancel = await screen.findByRole('button', { name: 'Cancel' });
    expect(Array.from(cancel.parentElement!.children, (action) => action.textContent)).toEqual(['Cancel', 'Create']);
    fireEvent.click(cancel);
    expect(await screen.findByRole('heading', { name: 'Library', level: 1 })).toBeDefined();
    expect(writes).toEqual([]);
  });

  it('asks once before Cancel discards a new deck name', async () => {
    const { writes } = api();
    renderApp('/library/decks/new');
    await screen.findByLabelText('Name');
    type('Name', 'Chemistry finals');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const prompt = screen.getByRole('dialog', { name: 'Discard your changes?' });
    fireEvent.click(within(prompt).getByRole('button', { name: 'Discard changes' }));
    expect(await screen.findByRole('heading', { name: 'Library', level: 1 })).toBeDefined();
    expect(screen.queryByRole('dialog', { name: 'Discard your changes?' })).toBeNull();
    expect(writes).toEqual([]);
  });

  it('puts Keep editing last and focuses it when the discard prompt opens', async () => {
    api();
    renderApp('/library/decks/new');
    await screen.findByLabelText('Name');
    type('Name', 'Chemistry finals');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const prompt = screen.getByRole('dialog', { name: 'Discard your changes?' });
    const actions = within(prompt).getAllByRole('button');
    expect(actions.map((button) => button.textContent)).toEqual(['Discard changes', 'Keep editing']);
    expect(document.activeElement).toBe(actions[1]);
  });

  it('shows the discard prompt again when Back follows Keep editing before the guard reset renders', async () => {
    api();
    const { router } = renderApp(['/library', '/library/decks/new']);
    await screen.findByLabelText('Name');
    type('Name', 'Chemistry finals');
    fireEvent.click(screen.getByRole('link', { name: 'Today' }));
    const prompt = screen.getByRole('dialog', { name: 'Discard your changes?' });
    await act(async () => {
      fireEvent.click(within(prompt).getByRole('button', { name: 'Keep editing' }));
      void router.navigate(-1);
    });
    expect(router.state.location.pathname).toBe('/library/decks/new');
    expect(screen.getByRole('dialog', { name: 'Discard your changes?' })).toHaveProperty('open', true);
  });

  it('stays on the page the learner chose when a Create response arrives after they left', async () => {
    let answerCreate = () => {};
    const created = new Promise<Response>((resolve) => {
      answerCreate = () => resolve(jsonResponse(201, { id: '7', title: 'Chemistry finals', cardCount: 0 }));
    });
    const { writes } = api({ failWrite: () => created });
    const { router } = renderApp('/library/decks/new');
    await screen.findByLabelText('Name');
    type('Name', 'Chemistry finals');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    fireEvent.click(screen.getByRole('link', { name: 'Today' }));
    const prompt = screen.getByRole('dialog', { name: 'Discard your changes?' });
    fireEvent.click(within(prompt).getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/today'));
    await act(async () => {
      answerCreate();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(router.state.location.pathname).toBe('/today');
  });

  it('shows an empty deck’s page with its first actions on later visits instead of opening the form', async () => {
    api();
    renderApp(deckPage);

    expect(await screen.findByRole('heading', { name: 'Biology quiz', level: 1 })).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'New card' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add cards' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Make cards with your AI chat' }).getAttribute('href')).toBe(
      `${deckPage}/paste`,
    );
    expect(screen.queryByText('0 cards')).toBeNull();
    expect(screen.getByTitle('Deck settings')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Add card' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'New card' })).getByRole('button', {
        name: 'Close new card editor',
      }),
    );
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add card' })));
  });

  it('offers only the first cards, not Resume, while a paused deck is empty', async () => {
    api({ paused: true });
    renderApp(deckPage);
    expect(await screen.findByRole('button', { name: 'Add card' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Resume reviews' })).toBeNull();
  });

  it('announces a search without matches once, not on every key', async () => {
    api({ anotherDeck: true });
    renderApp('/library');
    const field = await screen.findByRole('searchbox', { name: 'Search decks' });
    fireEvent.change(field, { target: { value: 'osm' } });
    const status = screen.getAllByRole('status').find((element) => element.textContent === 'No matches');
    expect(status).toBeDefined();
    fireEvent.change(field, { target: { value: 'osmosis' } });
    expect(screen.getByText('No decks match “osmosis”.')).toBeDefined();
    expect(status!.isConnected).toBe(true);
    expect(status!.textContent).toBe('No matches');
  });

  it('opens the first card only once after Create, not again when the learner comes back', async () => {
    api();
    const { router } = renderApp('/library/decks/new');
    await screen.findByLabelText('Name');
    type('Name', 'Chemistry finals');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    const editor = await screen.findByRole('dialog', { name: 'New card' });
    await waitFor(() => expect(router.state.location.state).not.toMatchObject({ createdDeck: true }));
    fireEvent.click(within(editor).getByRole('button', { name: 'Close new card editor' }));
    await act(() => router.navigate('/library'));
    await act(() => router.navigate(-1));

    expect(await screen.findByRole('heading', { name: 'Chemistry finals', level: 1 })).toBeDefined();
    expect(screen.queryByRole('dialog', { name: 'New card' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Add card' })).toBeDefined();
  });

  it('offers Help from the workspace and phone header and keeps progress below each title', async () => {
    wideLayout();
    api();
    renderApp('/library/decks/new');
    const follows = (first: Element, second: Element) =>
      Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
    const title = await screen.findByRole('heading', { name: 'Create a deck', level: 1 });
    const header = within(screen.getByRole('banner'));
    expect(header.getByRole('link', { name: 'Revue' }).getAttribute('href')).toBe('/today');
    const help = header.getByRole('link', { name: 'Help' });
    expect(help.getAttribute('href')).toBe('/help');
    expect(within(help).getByText('Help')).toBeDefined();
    const phoneHelp = within(screen.getByRole('main')).getByRole('link', { name: 'Help' });
    expect(phoneHelp.getAttribute('href')).toBe('/help');
    expect(follows(phoneHelp, title)).toBe(true);
    const steps = await screen.findByRole('list', { name: 'Steps' });
    expect(follows(title, steps)).toBe(true);

    type('Name', 'Chemistry finals');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    const deckTitle = await screen.findByRole('heading', { name: 'Chemistry finals', level: 1 });
    const firstCardSteps = await screen.findByRole('list', { name: 'Steps' });
    expect(follows(deckTitle, firstCardSteps)).toBe(true);
  });

  it('leaves the first card closed when a search is cleared after closing the editor', async () => {
    api();
    const { router } = renderApp('/library/decks/new');
    await screen.findByLabelText('Name');
    type('Name', 'Chemistry finals');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'New card' })).getByRole('button', {
        name: 'Close new card editor',
      }),
    );
    await act(() => router.navigate(`${router.state.location.pathname}?q=osmosis`));
    await screen.findByText('No cards match “osmosis”.');
    fireEvent.click(await screen.findByRole('button', { name: 'Clear card search' }));

    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(screen.getByRole('heading', { name: 'Chemistry finals', level: 1 })).toBeDefined();
    expect(screen.queryByRole('dialog', { name: 'New card' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'New card' })).toBeNull();
  });

  it('keeps the phone card editor open when Escape arrives during a save', async () => {
    let release!: () => void;
    api({
      failWrite: () =>
        new Promise<Response>((resolve) => {
          release = () => resolve(jsonResponse(201, { ...osmosis, id: '40' }));
        }),
    });
    renderApp(deckPage);
    await openNewCard();
    type('Question', 'What is osmosis?');
    type('Answer', 'Water crossing a membrane.');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    const editor = screen.getByRole('dialog', { name: 'New card' });
    await waitFor(() => expect(release).toBeDefined());
    expect(within(editor).getByRole('button', { name: 'Saving…' }).closest('[aria-busy="true"]')).not.toBeNull();
    fireEvent(editor, new Event('cancel', { cancelable: true }));

    expect(screen.queryByRole('dialog', { name: 'Discard your changes?' })).toBeNull();
    expect(editor).toHaveProperty('open', true);
    await act(async () => release());
    expect(await screen.findByText('Card added.')).toBeDefined();
  });

  it('locks a card form opened during an earlier save, then leaves it empty for the next card', async () => {
    wideLayout();
    const { held, failWrite } = firstWriteHeld(() =>
      jsonResponse(201, { ...osmosis, id: '40', question: 'First question' }),
    );
    api({ cards: [osmosis], failWrite });
    renderApp(deckPage);
    await openNewCard();
    type('Question', 'First question');
    type('Answer', 'First answer');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    await waitFor(() => expect(held.release).toBeDefined());
    fireEvent.click(screen.getByRole('button', { name: /^What is osmosis\?/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard changes' }));
    await openNewCard();
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDefined();
    expect(isLocked('Question')).toBe(true);

    await act(async () => held.release!());
    await waitFor(() => expect(isLocked('Question')).toBe(false));
    expect(screen.queryByText('Card added.')).toBeNull();
    type('Question', 'Second question');
    expect(screen.getByLabelText('Question')).toHaveProperty('value', 'Second question');
  });

  it('keeps an edit locked through its save when the phone screen widens into the side pane', async () => {
    const layout = resizableLayout();
    const { held, failWrite } = firstWriteHeld(() =>
      jsonResponse(200, { ...osmosis, answer: 'First correction', contentVersion: 2 }),
    );
    api({ cards: [osmosis], failWrite });
    renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: /^What is osmosis\?/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Edit card' }));
    type('Answer', 'First correction');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    await waitFor(() => expect(held.release).toBeDefined());
    await layout.widen();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Edit card' })).toBeDefined();
    expect(isLocked('Answer')).toBe(true);
    await act(async () => held.release!());
    expect(await screen.findByText('Card saved.')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Edit card' })).toBeNull();
  });

  it('keeps an editor reopened during an earlier save of the same card and shows it the saved version', async () => {
    wideLayout();
    const saved = { ...osmosis, answer: 'First correction', contentVersion: 2 };
    const { held, failWrite } = firstWriteHeld(
      () => jsonResponse(200, saved),
      () => jsonResponse(200, { ...saved, answer: 'Second correction', contentVersion: 3 }),
    );
    const { fetcher } = api({
      cards: [osmosis, { ...osmosis, id: '32', question: 'Second question' }],
      failWrite,
      failRefresh: true,
    });
    renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit card' }));
    type('Answer', 'First correction');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    await waitFor(() => expect(held.release).toBeDefined());
    fireEvent.click(screen.getByRole('button', { name: /^Second question/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard changes' }));
    fireEvent.click(screen.getByRole('button', { name: /^What is osmosis\?/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit card' }));
    expect(isLocked('Answer')).toBe(true);

    await act(async () => held.release!());
    await waitFor(() => expect(isLocked('Answer')).toBe(false));
    expect(screen.getByLabelText('Answer')).toHaveProperty('value', 'First correction');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Discard your changes?' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Edit card' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit card' }));
    type('Answer', 'Second correction');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    expect(await screen.findByText('Card saved.')).toBeDefined();
    const versions = fetcher.mock.calls
      .filter(([, init]) => init?.method === 'PATCH')
      .map(([, init]) => new Headers(init?.headers).get('X-Content-Version'));
    expect(versions).toEqual(['1', '2']);
  });

  it('keeps a newer card loaded before an earlier save responds', async () => {
    wideLayout();
    const saved = { ...osmosis, answer: 'First correction', contentVersion: 2 };
    const newer = { ...osmosis, answer: 'Correction from another tab', contentVersion: 3 };
    const { held, failWrite } = firstWriteHeld(
      () => jsonResponse(200, saved),
      () => jsonResponse(200, { ...newer, answer: 'Final correction', contentVersion: 4 }),
    );
    const { replaceCards, fetcher } = api({ cards: [osmosis], failWrite, ...cardsBeyondThisPage });
    const { router } = renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit card' }));
    type('Answer', saved.answer);
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    await waitFor(() => expect(held.release).toBeDefined());
    fireEvent.click(screen.getByTitle('Deck settings'));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard changes' }));

    replaceCards([newer]);
    await act(() => router.navigate(deckPage + '?q=osmosis'));
    await screen.findByText(newer.answer);
    fireEvent.click(screen.getByRole('button', { name: 'Edit card' }));
    expect(screen.getByLabelText('Answer')).toHaveProperty('value', newer.answer);
    await act(async () => held.release!());
    await waitFor(() => expect(isLocked('Answer')).toBe(false));
    expect(screen.getByLabelText('Answer')).toHaveProperty('value', newer.answer);
    type('Answer', 'Final correction');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    await waitFor(() => expect(screen.queryByLabelText('Answer')).toBeNull());
    const lastPatch = fetcher.mock.calls.filter(([, init]) => init?.method === 'PATCH').at(-1);
    expect(new Headers(lastPatch?.[1]?.headers).get('X-Content-Version')).toBe('3');
  });

  it('shows a failed card save only in the form that sent it', async () => {
    wideLayout();
    const { held, failWrite } = firstWriteHeld(() => jsonResponse(409, { reason: 'STALE_CARD' }));
    api({ cards: [osmosis, { ...osmosis, id: '32', question: 'Second question' }], failWrite });
    renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit card' }));
    type('Answer', 'A correction');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    await waitFor(() => expect(held.release).toBeDefined());
    fireEvent.click(screen.getByRole('button', { name: /^Second question/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard changes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit card' }));

    await act(async () => held.release!());
    await waitFor(() => expect(isLocked('Question')).toBe(false));
    expect(screen.getByLabelText('Question')).toHaveProperty('value', 'Second question');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a failed new card save only in the form that sent it', async () => {
    wideLayout();
    const { held, failWrite } = firstWriteHeld(() => jsonResponse(409, { reason: 'CARD_LIMIT' }));
    api({ cards: [osmosis], failWrite });
    renderApp(deckPage);
    await openNewCard();
    type('Question', 'First question');
    type('Answer', 'First answer');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    await waitFor(() => expect(held.release).toBeDefined());
    fireEvent.click(screen.getByRole('button', { name: /^What is osmosis\?/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard changes' }));
    await openNewCard();

    await act(async () => held.release!());
    await waitFor(() => expect(isLocked('Question')).toBe(false));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says an empty deck is paused, without a card count or a second way to resume', async () => {
    api({ paused: true });
    renderApp(deckPage);

    expect(await screen.findByText('Paused')).toBeDefined();
    expect(screen.getByRole('heading', { name: 'This deck is empty' })).toBeDefined();
    expect(screen.queryByText('0 cards')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resume reviews' })).toBeNull();
    fireEvent.click(screen.getByTitle('Deck settings'));
    expect(await screen.findByRole('switch', { name: 'Reviews' })).toBeDefined();
  });

  it('keeps the next card’s field and its focus when the deck refreshes after the first card is saved', async () => {
    wideLayout();
    const { fetcher, setNewCardsLeftToday } = api();
    const respond = fetcher.getMockImplementation()!;
    let answerRefresh!: () => void;
    const refresh = new Promise<void>((resolve) => {
      answerRefresh = resolve;
    });
    let saved = false;
    fetcher.mockImplementation(async (path, init) => {
      if (saved && !init?.method && path.startsWith('/api/v1/decks/7/cards')) await refresh;
      if (init?.method === 'POST' && path === '/api/v1/decks/7/cards') saved = true;
      return respond(path, init);
    });
    renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Add card' }));
    const firstQuestion = await screen.findByLabelText('Question');
    type('Question', osmosis.question);
    type('Answer', osmosis.answer);
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    await waitFor(() => expect(firstQuestion.isConnected).toBe(false));
    expect(await screen.findByRole('list', { name: 'Cards' })).toBeDefined();
    const question = screen.getByLabelText('Question');
    question.focus();
    type('Question', 'What is a c');

    setNewCardsLeftToday(9);
    answerRefresh();
    expect(await screen.findByText('9 new cards left today')).toBeDefined();
    expect(question.isConnected, 'a new field would lose the letters typed next').toBe(true);
    expect(document.activeElement).toBe(question);
  });

  it('writes the first card of a wide deck page inline, without the phone screen', async () => {
    wideLayout();
    api();
    renderApp(deckPage);
    const add = await screen.findByRole('button', { name: 'Add card' });
    expect(screen.getByRole('link', { name: 'Make cards with your AI chat' }).getAttribute('href')).toBe(
      `${deckPage}/paste`,
    );
    expect(screen.queryByText('0 cards')).toBeNull();
    expect(screen.queryByRole('searchbox', { name: 'Search cards' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Share deck/ }), 'nothing to share yet').toBeNull();
    expect(screen.getByTitle('Deck settings')).toBeDefined();
    fireEvent.click(add);
    await screen.findByRole('heading', { name: 'New card' });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save card' }).textContent).toBe('Save');
    fireEvent.click(screen.getByRole('button', { name: 'Close new card editor' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add card' }));
  });

  it('sends exactly the typed card, confirms it and clears the form for the next card', async () => {
    const { writes } = api();
    renderApp(deckPage);
    await openNewCard();
    expect(screen.queryByRole('list', { name: 'Steps' })).toBeNull();
    type('Question', 'What is diffusion?');
    type('Answer', 'Particles spreading out.');
    type('Source', 'Handout 3');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    expect(await screen.findByText('Card added.')).toBeDefined();
    expect(writes[0]).toEqual({
      method: 'POST',
      path: '/api/v1/decks/7/cards',
      body: {
        question: 'What is diffusion?',
        answer: 'Particles spreading out.',
        explanation: '',
        memoryHook: '',
        source: 'Handout 3',
      },
      csrf: 'csrf',
    });
    await waitFor(() => expect(screen.getByLabelText('Question')).toHaveProperty('value', ''));
    expect(await screen.findByText('What is diffusion?')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Today' }).getAttribute('href')).toBe('/today');
  });

  it('keeps the 500-character question and points long answers to Explanation near the 190-character limit', async () => {
    api();
    renderApp(deckPage);
    await openNewCard();
    const answer = screen.getByLabelText('Answer');
    const description = () =>
      (answer.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent)
        .join(' ');
    expect(screen.getByLabelText('Question')).toHaveProperty('maxLength', 500);
    expect(answer).toHaveProperty('maxLength', 190);
    expect(description()).toBe('Keep it to one idea');
    type('Answer', 'a'.repeat(171));
    expect(description()).toBe(
      'Keep it to one idea 171 of 190 characters. Add extra details under Optional details, in Explanation.',
    );
  });

  it('keeps the typed card and does not claim a save when the result is unknown', async () => {
    api({ failWrite: () => Promise.reject(new TypeError('connection lost')) });
    renderApp(deckPage);
    await openNewCard();
    type('Question', 'What is diffusion?');
    type('Answer', 'Particles spreading out.');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'We couldn’t confirm the change. Check your connection, then check this page before trying again.',
    );
    expect(screen.getByLabelText('Question')).toHaveProperty('value', 'What is diffusion?');
    expect(screen.queryByText('Card added.')).toBeNull();
  });

  it('keeps an unsent card selectable and offers Today when the previous server’s form token cannot name the learner', async () => {
    const { fetcher, writes } = api();
    const respond = fetcher.getMockImplementation()!;
    fetcher.mockImplementation(async (path: string, init?: RequestInit) =>
      path === '/api/v1/auth/csrf'
        ? jsonResponse(200, { token: 'csrf', headerName: 'X-XSRF-TOKEN' })
        : respond(path, init),
    );
    renderApp(deckPage);
    await openNewCard();
    type('Question', 'What is diffusion?');
    type('Answer', 'Particles spreading out.');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));

    expect(await screen.findByRole('heading', { name: 'Revue changed while this page was open' })).toBeDefined();
    expect(screen.getByText(/^Your last change wasn’t sent. Copy anything you typed/)).toBeDefined();
    expect(writes).toHaveLength(0);
    const question = screen.getByLabelText('Question');
    expect(question).toHaveProperty('value', 'What is diffusion?');
    expect(question.closest('[inert]')).toBeNull();
    await screen.findByText(/^Revue changed while this page was open, so this wasn’t sent/);
    fireEvent.click(within(editorRecovery()).getByRole('button', { name: 'Go to Today' }));
    expect(loadPage).toHaveBeenCalledWith('/today');
  });

  it('treats a save and refresh that an older server cannot route as unsent, not as a deleted deck', async () => {
    const { fetcher } = api();
    const server = serverThatRollsBack(fetcher);
    const cardsSent = () => fetcher.mock.calls.filter(([, init]) => init?.method === 'POST').length;
    renderApp(deckPage);
    await openNewCard();
    type('Question', 'What is diffusion?');
    type('Answer', 'Particles spreading out.');
    fireEvent.input(screen.getByLabelText('Answer'));
    await waitFor(() => expect(fetcher.mock.calls.some(([path]) => path === '/api/v1/auth/csrf')).toBe(true));
    server.state = 'older';
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));

    expect(await screen.findByText(/^Revue changed while this page was open, so this wasn’t sent/)).toBeDefined();
    expect(
      await screen.findByText('Decks aren’t available right now. They’re still saved, so try again later.'),
    ).toBeDefined();
    expect(within(editorRecovery()).getByRole('button', { name: 'Go to Today' })).toBeDefined();
    expect(screen.queryByText(/(isn’t|no longer) in your Library/)).toBeNull();
    expect(screen.getByLabelText('Question')).toHaveProperty('value', 'What is diffusion?');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save card' })).toHaveProperty('disabled', false));
    expect(cardsSent()).toBe(1);
  });

  it('calls the result unknown, not a deleted deck, when checking the server after a 404 fails', async () => {
    const { fetcher } = api();
    const server = serverThatRollsBack(fetcher);
    renderApp(deckPage);
    await openNewCard();
    type('Question', 'What is diffusion?');
    type('Answer', 'Particles spreading out.');
    fireEvent.input(screen.getByLabelText('Answer'));
    await waitFor(() => expect(fetcher.mock.calls.some(([path]) => path === '/api/v1/auth/csrf')).toBe(true));
    server.state = 'unverifiable';
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));

    expect(
      await screen.findByText(
        'We couldn’t confirm the change. Check your connection, then check this page before trying again.',
      ),
    ).toBeDefined();
    expect(await screen.findByText('Couldn’t refresh this deck. The cards below may be out of date.')).toBeDefined();
    expect(screen.queryByText(/(isn’t|no longer) in your Library/)).toBeNull();
    expect(screen.getByLabelText('Question')).toHaveProperty('value', 'What is diffusion?');
  });

  it('says decks are unavailable, not that a change went unsent, when Library only reads during a rollback', async () => {
    const { fetcher } = api();
    const server = serverThatRollsBack(fetcher);
    server.state = 'older';
    renderApp('/library');
    const decks = within(await screen.findByRole('region', { name: 'My decks' }));
    expect(await decks.findByText('Decks aren’t available right now')).toBeDefined();
    expect(screen.queryByText(/wasn’t sent/)).toBeNull();
    expect(decks.queryByRole('link', { name: 'Create a deck' })).toBeNull();

    server.state = 'current';
    fireEvent.click(decks.getByRole('button', { name: 'Retry decks' }));

    expect(await decks.findAllByRole('link', { name: 'Open Biology quiz' })).not.toHaveLength(0);
    expect(screen.queryByText(/aren’t available|wasn’t sent/)).toBeNull();
    expect(fetcher.mock.calls.filter(([, init]) => init?.method && init.method !== 'GET')).toHaveLength(0);
  });

  it('drops the rollback warning once a save to the restored server is confirmed', async () => {
    const { fetcher } = api();
    const server = serverThatRollsBack(fetcher);
    const cardsSent = () => fetcher.mock.calls.filter(([, init]) => init?.method === 'POST').length;
    renderApp(deckPage);
    await openNewCard();
    server.state = 'older';
    type('Question', 'What is diffusion?');
    type('Answer', 'Particles spreading out.');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    expect(await screen.findByRole('heading', { name: 'Revue changed while this page was open' })).toBeDefined();

    server.state = 'current';
    const save = await screen.findByRole('button', { name: 'Save card' });
    await waitFor(() => expect(save.getAttribute('aria-disabled')).toBe('false'));
    fireEvent.click(save);

    expect(await screen.findByText('Card added.')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Revue changed while this page was open' })).toBeNull();
    expect(screen.queryByText(/wasn’t sent/)).toBeNull();
    expect(cardsSent()).toBe(1);
  });

  it.each([
    [
      undefined,
      'Your account has reached its card limit. Deleted cards still count during the 24-hour recovery window.',
    ],
    [15, 'Your recent deletion still reserves space for Undo. Try again in 15 seconds.'],
    [3_660, 'Your recent deletion still reserves space for Undo. Try again in 1 hour and 1 minute.'],
    [86_400, 'Your recent deletion still reserves space for Undo. Try again in 24 hours.'],
  ])('explains the account card limit with retry delay %s', async (retryAfterSeconds, message) => {
    api({ failWrite: async () => jsonResponse(409, { reason: 'CARD_LIMIT', retryAfterSeconds }) });
    renderApp(deckPage);
    await openNewCard();
    type('Question', 'Question');
    type('Answer', 'Answer');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', message);
  });

  const textLimitMessage =
    'Your account doesn’t have room for this much card text. Shorten it, or delete cards you no longer need. Deleted cards still count during the 24-hour recovery window.';

  it('keeps a new card’s text when the account has no room for it', async () => {
    api({ failWrite: async () => jsonResponse(409, { reason: 'TEXT_LIMIT' }) });
    renderApp(deckPage);
    await openNewCard();
    type('Question', 'A long question');
    type('Answer', 'Answer');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', textLimitMessage);
    expect(screen.getByLabelText('Question')).toHaveProperty('value', 'A long question');
  });

  it('keeps an edited card’s text when the account has no room for it', async () => {
    wideLayout();
    api({ cards: [osmosis], failWrite: async () => jsonResponse(409, { reason: 'TEXT_LIMIT' }) });
    renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit card' }));
    type('Answer', 'A longer answer');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', textLimitMessage);
    expect(screen.getByLabelText('Answer')).toHaveProperty('value', 'A longer answer');
  });

  it('edits a card in the side pane and returns focus to Edit card after cancelling', async () => {
    wideLayout();
    const { writes } = api({ cards: [osmosis], failRefresh: true });
    renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit card' }));
    expect(screen.getByLabelText('Question')).toHaveProperty('value', osmosis.question);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit card' }));
    expect(writes).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Edit card' }));
    type('Answer', 'Water crossing a membrane.');
    fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
    expect(await screen.findByText('Card saved.')).toBeDefined();
    expect(writes).toEqual([
      {
        method: 'PATCH',
        path: '/api/v1/cards/31',
        body: {
          question: osmosis.question,
          answer: 'Water crossing a membrane.',
          explanation: '',
          memoryHook: '',
          source: '',
        },
        csrf: 'csrf',
      },
    ]);
    expect(await screen.findAllByText('Water crossing a membrane.')).not.toHaveLength(0);
    expect((await screen.findByRole('alert')).textContent).toContain('Couldn’t refresh this deck.');
  });

  it('deletes a card only after the learner confirms what will be lost', async () => {
    wideLayout();
    const { writes } = api({ cards: [osmosis], failRefresh: true });
    renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    const confirmation = within(screen.getByRole('region', { name: 'Delete card?' }));
    expect(confirmation.getByText('This removes the card and its study progress.')).toBeDefined();
    expect(confirmation.getByText('You can restore this from Recently deleted for 24 hours.')).toBeDefined();
    expect(document.activeElement).toBe(confirmation.getByRole('button', { name: 'Keep' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Delete' }));
    expect(writes).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Delete card?' })).getByRole('button', { name: 'Delete' }),
    );
    expect(await screen.findByText('Card deleted.')).toBeDefined();
    expect(writes).toEqual([
      {
        method: 'POST',
        path: '/api/v1/decks/7/cards/deletions',
        body: { cards: [{ id: '31', contentVersion: osmosis.contentVersion }] },
        csrf: 'csrf',
      },
    ]);
    expect((await screen.findByRole('alert')).textContent).toContain('Couldn’t refresh this deck.');
    await waitFor(() => expect(screen.queryByText(osmosis.question)).toBeNull());
    expect(screen.getByRole('heading', { name: 'This deck is empty' })).toBeDefined();
    expect(screen.queryByRole('link', { name: /^(Start|Review)/ })).toBeNull();
  });

  it('selects and focuses the next card after the selected one is deleted', async () => {
    wideLayout();
    api({ cards: [osmosis, { ...osmosis, id: '32', question: 'Second question' }] });
    renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Delete card?' })).getByRole('button', { name: 'Delete' }),
    );
    expect(await screen.findByText('Card deleted.')).toBeDefined();
    await waitFor(() =>
      expect(within(screen.getByRole('region', { name: 'Selected card' })).getByText('Second question')).toBeDefined(),
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Second question/, pressed: true })),
    );
  });

  it('names and selects only the loaded cards when the deck has more pages', async () => {
    wideLayout();
    const { writes } = api({
      cards: [osmosis, { ...osmosis, id: '32', question: 'Second question' }],
      nextCursor: '2',
    });
    renderApp(deckPage);
    const results = within(await screen.findByRole('region', { name: 'Cards' }));
    const toolbar = within(screen.getByRole('group', { name: 'Cards header' }));
    expect(toolbar.getByRole('searchbox', { name: 'Search cards' })).toBeDefined();
    expect(results.queryByRole('button', { name: /^More actions for / })).toBeNull();
    fireEvent.click(toolbar.getByRole('button', { name: /^Select cards$/ }));
    const selection = within(await screen.findByRole('dialog', { name: 'Select cards' }));
    fireEvent.click(selection.getByRole('checkbox', { name: 'Select all 2 cards currently loaded' }));
    expect(selection.getByText('2 of 2 selected')).toBeDefined();
    fireEvent.click(selection.getByRole('button', { name: /Delete 2\scards/ }));
    const confirm = within(screen.getByRole('dialog', { name: /Delete 2\scards\?/ }));
    expect(confirm.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      osmosis.question,
      'Second question',
    ]);
    expect(writes).toEqual([]);
  });

  it.each([
    [
      'one card in the pane',
      [osmosis],
      async () => {
        fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
        const confirmation = within(screen.getByRole('region', { name: 'Delete card?' }));
        fireEvent.click(confirmation.getByRole('button', { name: 'Delete' }));
      },
    ],
    [
      'every selected card',
      [osmosis, { ...osmosis, id: '32', question: 'Second question' }],
      async () => {
        fireEvent.click(await screen.findByRole('button', { name: 'Select cards' }));
        const dialog = within(await screen.findByRole('dialog', { name: 'Select cards' }));
        fireEvent.click(dialog.getByRole('checkbox', { name: /^Select all/ }));
        fireEvent.click(dialog.getByRole('button', { name: /^Delete 2/ }));
        fireEvent.click(dialog.getByRole('button', { name: 'Delete' }));
      },
    ],
  ])('keeps focus on the cards area when deleting %s leaves the deck empty', async (_, cards, deleteCards) => {
    wideLayout();
    api({ cards });
    renderApp(deckPage);
    const list = await screen.findByRole('region', { name: 'Cards' });
    await deleteCards();

    expect(await screen.findByRole('heading', { name: 'This deck is empty' })).toBeDefined();
    await waitFor(() => expect(list.isConnected, 'the empty deck has its own area').toBe(false));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Cards' })));
  });

  it('keeps focus on the cards area when the last card is deleted while Revue checks the account', async () => {
    // jsdom has no inert property, and the page defers focus by reading it.
    Object.defineProperty(HTMLElement.prototype, 'inert', {
      configurable: true,
      get(this: HTMLElement) {
        return this.hasAttribute('inert');
      },
    });
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      wideLayout();
      const { fetcher } = api({ cards: [osmosis] });
      const respond = fetcher.getMockImplementation()!;
      let confirmAccount!: () => void;
      let answerDeletion!: () => void;
      const account = new Promise<void>((resolve) => {
        confirmAccount = resolve;
      });
      const deletion = new Promise<void>((resolve) => {
        answerDeletion = resolve;
      });
      let away = false;
      fetcher.mockImplementation(async (path, init) => {
        if (away && path === '/api/v1/me') await account;
        if (path.endsWith('/cards/deletions')) await deletion;
        return respond(path, init);
      });
      renderApp(deckPage);
      fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
      const confirmation = within(screen.getByRole('region', { name: 'Delete card?' }));
      fireEvent.click(confirmation.getByRole('button', { name: 'Delete' }));
      away = true;
      fireEvent(window, new Event('blur'));
      vi.setSystemTime(Date.now() + 31_000);
      fireEvent(window, new Event('focus'));
      await waitFor(() => expect(document.querySelector('[inert]')).not.toBeNull());

      answerDeletion();
      await screen.findByText('This deck is empty');
      confirmAccount();
      await waitFor(() => expect(document.querySelector('[inert]')).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Cards' })));
    } finally {
      vi.useRealTimers();
      Reflect.deleteProperty(HTMLElement.prototype, 'inert');
    }
  });

  it('shows a new toast for each consecutive card deletion', async () => {
    wideLayout();
    api({ cards: [osmosis, { ...osmosis, id: '32', question: 'Second question' }] });
    renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Delete card?' })).getByRole('button', { name: 'Delete' }),
    );
    const first = await screen.findByText('Card deleted.');
    await within(screen.getByRole('region', { name: 'Selected card' })).findByText('Second question');
    const nextDelete = screen.getByRole('button', { name: 'Delete' });
    await waitFor(() => expect(nextDelete.matches(':disabled')).toBe(false));
    fireEvent.click(nextDelete);
    expect(first.isConnected).toBe(false);
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Delete card?' })).getByRole('button', { name: 'Delete' }),
    );
    expect(await screen.findByText('Card deleted.')).toBeDefined();
  });

  it('keeps the current card selected when an earlier inline deletion finishes', async () => {
    wideLayout();
    const second = { ...osmosis, id: '32', question: 'Second question' };
    const third = { ...osmosis, id: '33', question: 'Third question' };
    let finishDelete!: () => void;
    const deleteResponse = new Promise<Response>((resolve) => {
      finishDelete = () => resolve(deletedCardResponse(crypto.randomUUID(), 1));
    });
    const { replaceCards, writes } = api({
      cards: [osmosis, second, third],
      failWrite: () => deleteResponse,
    });
    renderApp(deckPage);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Delete card?' })).getByRole('button', { name: 'Delete' }),
    );
    await waitFor(() => expect(writes).toHaveLength(1));
    const thirdRow = screen.getByRole('button', { name: /^Third question/ });
    thirdRow.focus();
    fireEvent.click(thirdRow);
    const waitingDelete = screen.getByRole<HTMLButtonElement>('button', { name: 'Delete' });
    expect(waitingDelete.disabled).toBe(true);
    expect(waitingDelete.getAttribute('aria-busy')).toBe('true');
    replaceCards([second, third]);
    finishDelete();
    expect(await screen.findByText('Card deleted.')).toBeDefined();
    expect(thirdRow.getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(thirdRow);
  });

  it('makes the list one Tab stop on wide screens and moves between cards with arrow keys', async () => {
    wideLayout();
    api({
      cards: [
        osmosis,
        { ...osmosis, id: '32', question: 'Second question' },
        { ...osmosis, id: '33', question: 'Third question' },
      ],
    });
    renderApp(deckPage);
    const first = await screen.findByRole('button', { name: /^What is osmosis\?/ });
    const second = screen.getByRole('button', { name: /^Second question/ });
    const third = screen.getByRole('button', { name: /^Third question/ });
    expect([first, second, third].map((row) => row.tabIndex)).toEqual([0, -1, -1]);
    expect(first.getAttribute('aria-describedby')).toBeTruthy();

    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
    expect(second.getAttribute('aria-pressed')).toBe('true');
    expect([first, second, third].map((row) => row.tabIndex)).toEqual([-1, 0, -1]);
    fireEvent.keyDown(second, { key: 'End' });
    expect(document.activeElement).toBe(third);
    fireEvent.keyDown(third, { key: 'Home' });
    expect(document.activeElement).toBe(first);
    expect(within(screen.getByRole('region', { name: 'Selected card' })).getByText(osmosis.question)).toBeDefined();
  });

  it('keeps an existing long title and requires shortening it to rename the deck', async () => {
    const legacyTitle = 'A deck title saved when the limit was one hundred characters';
    const { writes } = api({ initialTitle: legacyTitle, cards: [osmosis] });
    renderApp(deckPage);
    await screen.findByRole('heading', { name: legacyTitle, level: 1 });
    await openDeckSettings();
    expect(screen.getByLabelText('Name')).toHaveProperty('value', legacyTitle);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    type('Name', `${legacyTitle}!`);
    expect(screen.getByRole('button', { name: 'Save' }).getAttribute('aria-disabled')).toBe('true');
    type('Name', 'Biology finals');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: 'Biology finals', level: 1 });
    expect(writes).toHaveLength(1);
  });

  it('keeps the learner on the page they chose when a deck deletion is confirmed after they left', async () => {
    const { fetcher } = api({ cards: [osmosis] });
    const respond = fetcher.getMockImplementation()!;
    let releaseDeletion!: () => void;
    const deletionAnswer = new Promise<void>((resolve) => {
      releaseDeletion = resolve;
    });
    fetcher.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === 'POST' && path === '/api/v1/decks/deletions') await deletionAnswer;
      return respond(path, init);
    });
    const { router } = renderApp(deckPage);
    await openDeckSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Delete deck' }));
    const confirmation = screen.getByRole('region', { name: 'Delete deck?' });
    fireEvent.click(within(confirmation).getByRole('button', { name: /^Delete$/ }));

    await act(() => router.navigate('/today'));
    await screen.findByRole('heading', { name: 'Your review', level: 1 });
    await act(async () => {
      releaseDeletion();
    });

    expect(router.state.location.pathname).toBe('/today');
    expect(screen.getByRole('heading', { name: 'Your review', level: 1 })).toBeDefined();
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeDefined();
  });

  it('returns to the Library when the learner searches the deck while its deletion saves', async () => {
    wideLayout();
    const { fetcher } = api({ cards: [osmosis] });
    const respond = fetcher.getMockImplementation()!;
    let releaseDeletion!: () => void;
    const deletionAnswer = new Promise<void>((resolve) => {
      releaseDeletion = resolve;
    });
    fetcher.mockImplementation(async (path: string, init?: RequestInit) => {
      if (init?.method === 'POST' && path === '/api/v1/decks/deletions') await deletionAnswer;
      return respond(path, init);
    });
    const { router } = renderApp(deckPage);
    fireEvent.click(await screen.findByTitle('Deck settings'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete deck' }));
    const confirmation = screen.getByRole('region', { name: 'Delete deck?' });
    fireEvent.click(within(confirmation).getByRole('button', { name: /^Delete$/ }));

    type('Search cards', 'osmosis');
    fireEvent.submit(screen.getByRole('searchbox', { name: 'Search cards' }).closest('form')!);
    await waitFor(() => expect(router.state.location.search).toBe('?q=osmosis'));
    await act(async () => {
      releaseDeletion();
    });

    await waitFor(() => expect(router.state.location).toMatchObject({ pathname: '/library', search: '?shelf=decks' }));
  });

  it.each([
    {
      screenName: 'Today',
      route: '/today',
      endpoint: '/api/v1/cards/due',
      before: /today’s new-card limit/i,
      backgrounded: false,
      restored: false,
    },
    {
      screenName: 'a saved reviewer',
      route: '/library?shelf=saved&set=1',
      endpoint: '/api/v1/me/saved-sets/1/cards',
      before: /New cards tomorrow/,
      backgrounded: false,
      restored: false,
    },
    {
      screenName: 'a backgrounded saved reviewer',
      route: '/library?shelf=saved&set=1',
      endpoint: '/api/v1/me/saved-sets/1/cards',
      before: /New cards tomorrow/,
      backgrounded: true,
      restored: false,
    },
    {
      screenName: 'a saved reviewer when an accepted Undo commits just after expiry',
      route: '/library?shelf=saved&set=1',
      endpoint: '/api/v1/me/saved-sets/1/cards',
      before: /New cards tomorrow/,
      backgrounded: false,
      restored: true,
    },
  ])('refreshes $screenName after the Undo deadline', async ({ route, endpoint, before, backgrounded, restored }) => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-11-20T04:00:00Z') });
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    let releaseRead!: () => void;
    const heldRead = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    try {
      const server = api({ cards: [osmosis], anotherDeck: true, newCardsLeftToday: 0 });
      const queue = { ...emptyQueue, totalCards: 1, availableCards: 1, unintroducedCards: 1 };
      server.setToday(queue);
      const { router } = renderApp(deckPage);
      await screen.findByRole('heading', { name: 'Biology quiz', level: 1 });
      await openDeckSettings();
      fireEvent.click(await screen.findByRole('button', { name: 'Delete deck' }));
      const confirmation = screen.getByRole('region', { name: 'Delete deck?' });
      fireEvent.click(within(confirmation).getByRole('button', { name: /^Delete$/ }));
      await screen.findByRole('heading', { name: 'Library', level: 1 });
      await screen.findByRole('button', { name: 'Undo' });

      await act(() => router.navigate(route));
      await screen.findByText(before);
      const reads = () => server.fetcher.mock.calls.filter(([path]) => path.split('?')[0] === endpoint);
      const beforeExpiry = reads().length;
      await act(() => vi.advanceTimersByTimeAsync(8_500));
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull());
      await act(() => vi.advanceTimersByTimeAsync(46_500));
      expect(reads()).toHaveLength(beforeExpiry);

      if (backgrounded) {
        visibility.mockReturnValue('hidden');
        fireEvent(document, new Event('visibilitychange'));
        server.holdSavedCardsRead(heldRead);
      }
      server.setToday({ ...queue, newCards: 1 });
      server.setNewCardsLeftToday(1);
      await act(() => vi.advanceTimersByTimeAsync(5_000));
      if (backgrounded) {
        expect(reads()).toHaveLength(beforeExpiry);
        const listReads = () => server.fetcher.mock.calls.filter(([path]) => path === '/api/v1/decks');
        const beforeReturn = listReads().length;
        visibility.mockReturnValue('visible');
        await act(async () => {
          fireEvent(document, new Event('visibilitychange'));
          fireEvent(window, new Event('focus'));
          await vi.advanceTimersByTimeAsync(10);
        });
        expect(listReads()).toHaveLength(beforeReturn + 1);
        expect(reads()).toHaveLength(beforeExpiry + 1);
        await act(async () => releaseRead());
      }
      expect(reads()).toHaveLength(beforeExpiry + 1);
      await waitFor(() => expect(screen.queryByText(before)).toBeNull());
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
      if (restored) {
        server.restoreDeck();
        server.setNewCardsLeftToday(0);
        fireEvent(window, new Event('focus'));
        await screen.findByText(before);
        expect(reads()).toHaveLength(beforeExpiry + 2);
      }
    } finally {
      releaseRead();
      visibility.mockRestore();
      vi.useRealTimers();
    }
  });

  it('shows a definitive deletion refusal without retrying or leaving a pending write', async () => {
    const { writes } = api({
      cards: [osmosis],
      failWrite: async () => jsonResponse(503, { reason: 'DELETION_UNAVAILABLE' }),
    });
    renderApp(deckPage);
    await screen.findByRole('heading', { name: 'Biology quiz', level: 1 });
    await openDeckSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Delete deck' }));
    const confirmation = screen.getByRole('region', { name: 'Delete deck?' });
    fireEvent.click(within(confirmation).getByRole('button', { name: /^Delete$/ }));

    await screen.findByText('Deleting is paused right now, so nothing was deleted. Try again later.');
    expect(writes).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Biology quiz', level: 1 })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(JSON.parse(sessionStorage.getItem('revue.deck-undo-window') ?? '{}').pending).toEqual({});
  });

  it('shows a new name at once, and starts the next rename from it, while the page cannot refresh', async () => {
    api({ cards: [osmosis], failRefresh: true });
    renderApp(deckPage);
    await openDeckSettings();
    await screen.findByLabelText('Name');
    type('Name', 'Biology finals');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('heading', { name: 'Biology finals', level: 1 })).toBeDefined();
    await openDeckSettings();
    expect(await screen.findByLabelText('Name')).toHaveProperty('value', 'Biology finals');
  });

  it('renames a deck and deletes it with its cards after confirmation', async () => {
    const { writes } = api({ cards: [osmosis], anotherDeck: true, pausedDeck: true });
    renderApp(deckPage);
    const deckName = await screen.findByRole('button', { name: 'Biology quiz' });
    await waitFor(() => expect(deckName.closest('[inert]')).toBeNull());
    await openDeckSettings();
    await screen.findByLabelText('Name');
    type('Name', 'Biology finals');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('heading', { name: 'Biology finals', level: 1 })).toBeDefined();
    expect(screen.getByText('Deck renamed.')).toBeDefined();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Biology finals' }));

    await openDeckSettings();
    expect(screen.getByText('You can restore it from Recently deleted for 24 hours.')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Delete deck' }));
    const confirmation = screen.getByRole('region', { name: 'Delete deck?' });
    expect(within(confirmation).getByText(/removes .*its cards, and study progress/i)).toBeDefined();
    expect(within(confirmation).getByText('You can restore this from Recently deleted for 24 hours.')).toBeDefined();
    fireEvent.click(within(confirmation).getByRole('button', { name: /^Delete$/ }));
    expect(await screen.findByText('Deck deleted.')).toBeDefined();
    await screen.findByRole('heading', { name: 'Library', level: 1 });
    await screen.findAllByRole('link', { name: 'Open Chemistry' });
    expect(screen.queryByRole('link', { name: 'Open Biology finals' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Deck restored.')).toBeDefined();
    type('Search decks', 'Biology finals');
    expect((await screen.findAllByRole('link', { name: 'Open Biology finals' })).length).toBeGreaterThan(0);
    expect(writes.map((write) => `${write.method} ${write.path}`)).toEqual([
      'PATCH /api/v1/decks/7/rename',
      'POST /api/v1/decks/deletions',
      expect.stringMatching(/^POST \/api\/v1\/decks\/deletions\/[^/]+\/undo$/),
    ]);
  });

  it.each([
    { result: 'saves', failWrite: undefined, shown: ['true', 'false'] },
    { result: 'fails', failWrite: async () => jsonResponse(503), shown: ['true', 'false', 'true'] },
  ])('moves the Reviews switch only as needed when pausing a deck $result', async ({ failWrite, shown }) => {
    wideLayout();
    api({ cards: [osmosis], failWrite });
    renderApp(deckPage);
    fireEvent.click(await screen.findByTitle('Deck settings'));
    const reviews = await screen.findByRole('switch', { name: 'Reviews' });
    const shownStates = recordSwitchStates(reviews);

    fireEvent.click(reviews);
    expect(reviews.getAttribute('aria-disabled')).toBe('true');
    await waitFor(() => expect(reviews.getAttribute('aria-disabled')).toBeNull());
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    expect(shownStates()).toEqual(shown);
  });

  it('moves the Reviews switch once when pausing a saved reviewer', async () => {
    const { fetcher } = api();
    const respond = fetcher.getMockImplementation()!;
    let paused = false;
    let confirmPause!: () => void;
    const pauseAnswer = new Promise<void>((resolve) => {
      confirmPause = resolve;
    });
    fetcher.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/v1/me/saved-sets/1/pause') {
        await pauseAnswer;
        paused = init?.method === 'PUT';
        return jsonResponse(204);
      }
      const response = await respond(path, init);
      if (path !== '/api/v1/me/saved-sets/1/cards') return response;
      const page = await response.json();
      return jsonResponse(200, { ...page, deck: { ...page.deck, archived: paused } });
    });
    renderApp('/library?shelf=saved&set=1');
    fireEvent.click(await screen.findByRole('button', { name: 'Reviewer settings' }));
    const reviews = await screen.findByRole('switch', { name: 'Reviews' });
    const shownStates = recordSwitchStates(reviews);

    fireEvent.click(reviews);
    await waitFor(() => expect(reviews.getAttribute('aria-disabled')).toBe('true'));
    confirmPause();
    await waitFor(() => expect(reviews.getAttribute('aria-disabled')).toBeNull());
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    expect(shownStates()).toEqual(['true', 'false']);
  });

  it('keeps a saved reviewer’s cards and shows a compact message when they can’t refresh', async () => {
    const { fetcher } = api();
    const respond = fetcher.getMockImplementation()!;
    let offline = false;
    fetcher.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/v1/me/saved-sets/1/pause') {
        offline = true;
        return jsonResponse(204);
      }
      return offline && path.startsWith('/api/v1/me/saved-sets/1/cards') ? jsonResponse(503) : respond(path, init);
    });
    renderApp('/library?shelf=saved&set=1');
    fireEvent.click(await screen.findByRole('button', { name: 'Reviewer settings' }));
    fireEvent.click(await screen.findByRole('switch', { name: 'Reviews' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Couldn’t refresh this reviewer. The cards below may be out of date.',
    );
    expect(within(screen.getByRole('region', { name: 'Cards' })).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(screen.queryByText('These cards couldn’t load')).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeDefined();
  });

  it('says when a deck is not in the Library instead of showing an empty deck', async () => {
    api();
    renderApp('/library/decks/999');
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'This deck isn’t in your Library.');
    expect(screen.queryByRole('button', { name: 'Add card' })).toBeNull();
  });
});
