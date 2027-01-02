import { readFileSync } from 'node:fs';
import { focusManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetLearnerBrowserData } from '../../../shared/navigation/learnerBrowserData';
import { jsonResponse, renderApp, requestBodyJson } from '../../../test/renderApp';
import { wideLayout } from '../../../test/wideLayout';
import { HOLD_MS } from './useActionLongPress';

const PAGE_SIZE = 4;
const TIP = /a card to edit, select or delete$/;
const card = (id: number, question: string) => ({
  id: String(id),
  question,
  answer: `Answer ${id}`,
  explanation: null,
  memoryHook: null,
  source: null,
  contentVersion: 1,
});
const nineCards = [
  'What is osmosis?',
  'What is diffusion?',
  'What is a strait?',
  'What is a delta?',
  'What is a fjord?',
  'What is a cell?',
  'What is a root?',
  'What is a leaf?',
  'What is an atom?',
].map((question, index) => card(31 + index, question));

/** An in-memory deck whose cards come in small pages, so a search or a page can hide a selected card. */
function deckServer(cards = nineCards) {
  let stored = [...cards];
  const deletions: { id: string }[][] = [];
  const renames: unknown[] = [];
  let readsFail = false;
  let cardReads = 0;
  let held: Promise<void> | null = null;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      const url = new URL(path, 'http://revue.test');
      if (url.pathname === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
      if (url.pathname === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
      if (url.pathname === '/api/v1/auth/csrf')
        return jsonResponse(200, { token: 'csrf', headerName: 'X-XSRF-TOKEN', username: 'learner' });
      if (url.pathname === '/api/v1/decks/7/cards/deletions') {
        const removed = (requestBodyJson(init) as { cards: { id: string }[] }).cards;
        deletions.push(removed);
        stored = stored.filter(({ id }) => !removed.some((target) => target.id === id));
        const now = new Date().toISOString();
        return jsonResponse(200, {
          deletion: {
            requestId: new Headers(init?.headers).get('Idempotency-Key'),
            deletedAt: now,
            undoUntil: new Date(Date.now() + 60_000).toISOString(),
            cardCount: removed.length,
            restored: false,
            restoredCardIds: [],
          },
          serverTime: now,
        });
      }
      if (url.pathname === '/api/v1/decks/7/rename') {
        renames.push(requestBodyJson(init));
        return jsonResponse(200, { id: '7', title: 'Biology quiz', cardCount: stored.length, archived: false });
      }
      if (url.pathname === '/api/v1/decks/7/cards') {
        cardReads += 1;
        await held;
        if (readsFail) return jsonResponse(503);
        const term = (url.searchParams.get('q') ?? '').toLowerCase();
        const matching = stored.filter(({ question }) => question.toLowerCase().includes(term));
        const from = Number(url.searchParams.get('after') ?? 0);
        const more = matching.length > from + PAGE_SIZE;
        return jsonResponse(200, {
          deck: { id: '7', title: 'Biology quiz', cardCount: stored.length, archived: false },
          progress: { dueCards: 0, newCards: stored.length, newCardsLeftToday: 10, nextReviewDate: null },
          items: matching.slice(from, from + PAGE_SIZE),
          dueCardIds: [],
          nextCursor: more ? String(from + PAGE_SIZE) : null,
        });
      }
      return jsonResponse(404, { reason: 'NOT_FOUND' });
    }),
  );
  return {
    deletions,
    renames,
    cardReads: () => cardReads,
    changeElsewhere: async (next: ReturnType<typeof card>[]) => {
      stored = next;
      // Cards read within the last 30 seconds count as fresh.
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 31_000);
      await act(async () => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });
    },
    holdReads: () => {
      let release!: () => void;
      held = new Promise((resolve) => {
        release = resolve;
      });
      return release;
    },
    failReads: (fail: boolean) => {
      readsFail = fail;
    },
  };
}

const finger = { pointerType: 'touch', isPrimary: true, button: 0, pointerId: 4 };
const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

async function findRow(question: string) {
  const list = await screen.findByRole('list', { name: 'Cards' });
  return within(list).findByRole('button', { name: new RegExp(`^${question.replace('?', '\\?')}`) });
}

async function holdCard(question: string) {
  const row = await findRow(question);
  fireEvent.pointerDown(row, finger);
  await wait(HOLD_MS + 50);
  fireEvent.pointerUp(row, finger);
  await screen.findByRole('dialog', { name: 'Card actions' });
  await screen.findByRole('button', { name: 'Edit card' });
  return row;
}

async function selectMore(question: string) {
  await holdCard(question);
  fireEvent.click(screen.getByRole('button', { name: 'Select more' }));
  return within(await screen.findByRole('dialog', { name: 'Select cards' }));
}

const searchFor = (sheet: ReturnType<typeof within>, text: string) =>
  fireEvent.input(sheet.getByRole('searchbox', { name: 'Search cards' }), { target: { value: text } });

beforeEach(() => {
  // jsdom has no layout, and a hold on a row that isn't shown opens nothing.
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList);
});
afterEach(() => {
  vi.restoreAllMocks();
  focusManager.setFocused(undefined);
});

describe('holding a card', () => {
  it('sinks the row for exactly as long as the hold takes', () => {
    const css = readFileSync('src/index.css', 'utf8');
    expect(/--duration-hold: (\d+)ms/.exec(css)?.[1]).toBe(String(HOLD_MS));
  });

  it('opens the menu after the hold, and a tap or a moved finger does not', async () => {
    deckServer();
    renderApp('/library/decks/7');
    const row = await findRow('What is osmosis?');
    fireEvent.pointerDown(row, finger);
    expect(row.closest('li')?.dataset.holding, 'the row sinks').toBe('');
    fireEvent.pointerUp(row, finger);
    fireEvent.pointerDown(row, { ...finger, clientY: 0 });
    fireEvent.pointerMove(row, { ...finger, clientY: 20 });
    await wait(HOLD_MS + 50);
    expect(screen.queryByRole('dialog')).toBeNull();

    await holdCard('What is osmosis?');
    expect(row.closest('li')?.dataset.cardLifted, 'its place in the list is empty').toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Close card actions' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(row));
    expect(document.querySelector('[data-holding], [data-card-lifted]')).toBeNull();
  });

  it('opens the same menu from a right click or the Menu key', async () => {
    deckServer();
    renderApp('/library/decks/7');
    const row = await findRow('What is a strait?');
    expect(fireEvent.contextMenu(row), 'the browser menu stays closed').toBe(false);
    const menu = within(await screen.findByRole('dialog', { name: 'Card actions' }));
    expect(await menu.findByText('What is a strait?')).toBeDefined();
  });

  it('shows the tip until the first hold, then never again for that learner', async () => {
    deckServer();
    const first = renderApp('/library/decks/7');
    expect(await screen.findByText(TIP)).toBeDefined();
    await holdCard('What is osmosis?');
    fireEvent.click(screen.getByRole('button', { name: 'Close card actions' }));
    await waitFor(() => expect(screen.getByText(TIP).closest('li')?.dataset.learned).toBe('true'));
    first.unmount();

    const second = renderApp('/library/decks/7');
    await findRow('What is osmosis?');
    expect(screen.queryByText(TIP)).toBeNull();
    second.unmount();

    forgetLearnerBrowserData('learner');
    renderApp('/library/decks/7');
    expect(await screen.findByText(TIP)).toBeDefined();
  });

  it('still opens the menu and drops the tip for this visit when the browser blocks storage', async () => {
    deckServer();
    renderApp('/library/decks/7');
    await screen.findByText(TIP);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    await holdCard('What is osmosis?');
    fireEvent.click(screen.getByRole('button', { name: 'Close card actions' }));
    await waitFor(() => expect(screen.getByText(TIP).closest('li')?.dataset.learned).toBe('true'));
  });

  it('shows no tip beside the Select, Edit and Delete buttons of two panes', async () => {
    wideLayout();
    deckServer();
    renderApp('/library/decks/7');
    await findRow('What is osmosis?');
    expect(screen.getByRole('button', { name: 'Select cards' })).toBeDefined();
    expect(screen.queryByText(TIP)).toBeNull();
  });

  it('returns to the card’s row when an edit from the menu is canceled', async () => {
    deckServer();
    renderApp('/library/decks/7');
    await holdCard('What is a delta?');
    fireEvent.click(screen.getByRole('button', { name: 'Edit card' }));
    expect(await screen.findByLabelText('Question')).toHaveProperty('value', 'What is a delta?');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByLabelText('Question')).toBeNull());
    const row = await findRow('What is a delta?');
    await waitFor(() => expect(document.activeElement).toBe(row));
  });

  it('asks before deleting, and Keep closes the menu of that one card', async () => {
    const { deletions } = deckServer();
    renderApp('/library/decks/7');
    await holdCard('What is osmosis?');
    fireEvent.click(screen.getByRole('button', { name: 'Delete card' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete card?' })).getByRole('button', { name: 'Keep' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(deletions).toEqual([]);

    await holdCard('What is osmosis?');
    fireEvent.click(screen.getByRole('button', { name: 'Delete card' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Delete card?' })).getByRole('button', { name: 'Delete' }),
    );
    expect(await screen.findByText('Card deleted.')).toBeDefined();
    expect(deletions).toEqual([[{ id: '31', contentVersion: 1 }]]);
  });
});

describe('selecting more cards', () => {
  it('searches the whole deck, keeps every selected card, and lists them all before deleting', async () => {
    const { deletions } = deckServer();
    renderApp('/library/decks/7');
    const sheet = await selectMore('What is osmosis?');
    expect(sheet.getByText('1 of 9 selected')).toBeDefined();

    searchFor(sheet, 'atom');
    fireEvent.click(await sheet.findByRole('checkbox', { name: 'What is an atom?' }));
    await waitFor(() => expect(sheet.getByText('1 more selected card is hidden by your search.')).toBeDefined());
    expect(sheet.getByText('2 of 9 selected')).toBeDefined();

    searchFor(sheet, 'zzz');
    expect(await sheet.findByText('No cards match “zzz”.')).toBeDefined();
    expect(sheet.getByText('2 more selected cards are hidden by your search.')).toBeDefined();

    fireEvent.click(sheet.getByRole('button', { name: 'Clear card search' }));
    const atom = await sheet.findByRole('checkbox', { name: 'What is an atom?' });
    expect(atom, 'a selected card beyond the loaded pages keeps its row').toHaveProperty('checked', true);
    expect(sheet.queryByText(/hidden by your search/)).toBeNull();

    fireEvent.click(sheet.getByRole('button', { name: /^Delete 2\scards$/ }));
    const question = within(screen.getByRole('dialog', { name: /^Delete 2\scards\?$/ }));
    expect(question.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'What is osmosis?',
      'What is an atom?',
    ]);
    fireEvent.click(question.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deletions).toHaveLength(1));
    expect(deletions[0].map(({ id }) => id)).toEqual(['31', '39']);
  });

  it('opens with the cards the page already read, even without signal', async () => {
    const { cardReads, failReads } = deckServer();
    renderApp('/library/decks/7');
    await findRow('What is osmosis?');
    const readsBefore = cardReads();
    failReads(true);
    const sheet = await selectMore('What is osmosis?');
    await wait(50);
    expect(cardReads()).toBe(readsBefore);
    expect(sheet.queryByText(/couldn’t load/)).toBeNull();
  });

  it('selects only the matching cards, without dropping the ones already selected', async () => {
    deckServer();
    renderApp('/library/decks/7');
    const sheet = await selectMore('What is osmosis?');
    searchFor(sheet, 'what is an');
    fireEvent.click(await sheet.findByRole('checkbox', { name: /^Select all 1 matching card$/ }));
    expect(sheet.getByText('2 of 9 selected')).toBeDefined();
    fireEvent.click(sheet.getByRole('checkbox', { name: /^Select all 1 matching card$/ }));
    expect(sheet.getByText('1 of 9 selected')).toBeDefined();
  });

  it('moves focus to the first new card after Show more cards', async () => {
    deckServer();
    renderApp('/library/decks/7');
    const sheet = await selectMore('What is osmosis?');
    expect(sheet.getByRole('checkbox', { name: 'Select all 4 cards currently loaded' })).toBeDefined();
    const more = sheet.getByRole('button', { name: 'Show more cards' });
    more.focus();
    fireEvent.click(more);
    const fifth = await sheet.findByRole('checkbox', { name: 'What is a fjord?' });
    await waitFor(() => expect(document.activeElement).toBe(fifth));
  });

  it.each([
    [6, 0],
    [7, 1],
  ])('with %i cards, shows %i search fields', async (count, fields) => {
    deckServer(nineCards.slice(0, count));
    renderApp('/library/decks/7');
    const sheet = await selectMore('What is osmosis?');
    expect(sheet.queryAllByRole('searchbox')).toHaveLength(fields);
  });

  it('deletes the newest version of a selected card, and drops one that is gone', async () => {
    const few = nineCards.slice(0, 4);
    const { deletions, changeElsewhere } = deckServer(few);
    renderApp('/library/decks/7');
    const sheet = await selectMore('What is osmosis?');
    fireEvent.click(sheet.getByRole('checkbox', { name: 'What is diffusion?' }));
    expect(sheet.getByText('2 of 4 selected')).toBeDefined();

    const diffusion = sheet.getByRole('checkbox', { name: 'What is diffusion?' });
    diffusion.focus();
    await changeElsewhere([{ ...few[0], question: 'Define osmosis', contentVersion: 2 }, few[2], few[3]]);
    expect(await sheet.findByText('1 of 3 selected')).toBeDefined();
    expect(sheet.queryByRole('checkbox', { name: 'What is diffusion?' })).toBeNull();
    await waitFor(() =>
      expect(document.activeElement, 'its row had the focus').toBe(sheet.getAllByRole('checkbox')[1]),
    );
    fireEvent.click(sheet.getByRole('button', { name: /^Delete 1\scard$/ }));
    const question = within(screen.getByRole('dialog', { name: /^Delete (1\s)?card\?$/ }));
    expect(question.getByRole('listitem').textContent).toBe('Define osmosis');
    fireEvent.click(question.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deletions).toEqual([[{ id: '31', contentVersion: 2 }]]));
  });

  it('does not bring a deleted card back while the next refresh loads', async () => {
    const { changeElsewhere, holdReads } = deckServer(nineCards.slice(0, 7));
    renderApp('/library/decks/7');
    const sheet = await selectMore('What is osmosis?');
    searchFor(sheet, 'root');
    fireEvent.click(await sheet.findByRole('checkbox', { name: 'What is a root?' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Clear card search' }));
    expect(await sheet.findByRole('checkbox', { name: 'What is a root?' })).toBeDefined();
    fireEvent.click(sheet.getByRole('button', { name: 'Show more cards' }));
    await sheet.findByRole('checkbox', { name: 'What is a fjord?' });

    await changeElsewhere(nineCards.slice(0, 6));
    expect(await sheet.findByText('1 of 6 selected')).toBeDefined();
    const release = holdReads();
    await changeElsewhere(nineCards.slice(0, 6));
    expect(sheet.queryByRole('checkbox', { name: 'What is a root?' })).toBeNull();
    await act(async () => release());
  });

  it('moves focus to the cards when a failed search loads on the second try', async () => {
    const { failReads } = deckServer();
    renderApp('/library/decks/7');
    const sheet = await selectMore('What is osmosis?');
    failReads(true);
    searchFor(sheet, 'delta');
    const retry = await sheet.findByRole('button', { name: 'Try again' });
    retry.focus();
    fireEvent.click(retry);
    await waitFor(() => expect(document.activeElement).toBe(sheet.getByRole('button', { name: 'Try again' })));
    failReads(false);
    fireEvent.click(sheet.getByRole('button', { name: 'Try again' }));
    const delta = await sheet.findByRole('checkbox', { name: 'What is a delta?' });
    await waitFor(() => expect(document.activeElement).toBe(delta));
  });
});

describe('the deck’s name', () => {
  it('saves nothing when Return is pressed on an unchanged name', async () => {
    const { renames } = deckServer();
    renderApp('/library/decks/7');
    fireEvent.click(await screen.findByTitle('Deck settings'));
    const field = await screen.findByRole('textbox', { name: 'Name' });
    fireEvent.submit(field.closest('form')!);
    await wait(50);
    expect(renames).toEqual([]);
    expect(screen.queryByText('Deck renamed.')).toBeNull();
  });

  it('keeps settings open beside the cards when the name is double clicked', async () => {
    wideLayout();
    deckServer();
    renderApp('/library/decks/7');
    const name = await screen.findByTitle('Deck settings');
    fireEvent.click(name);
    fireEvent.click(name);
    const field = await screen.findByRole('textbox', { name: 'Name' });
    await waitFor(() => expect(document.activeElement).toBe(field));
    fireEvent.click(name);
    expect(document.activeElement).toBe(field);
  });
});
