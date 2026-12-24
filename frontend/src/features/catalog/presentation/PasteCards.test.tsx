import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { preloadWorkspacePage } from '../../../app/App';
import { saveSignedInHint } from '../../../shared/navigation/signedInHint';
import { jsonResponse, renderApp, requestBodyJson } from '../../../test/renderApp';
import { wideLayout } from '../../../test/wideLayout';

type Card = { question: string; answer: string };
type ImportRequest = { cards: Card[]; key: string | null; learner: string | null };

const pastePage = '/library/decks/7/paste';
async function removePreviewCard(scope: HTMLElement = document.body) {
  fireEvent.click(await within(scope).findByRole('button', { name: 'Remove' }));
}

const MIXED_PASTE = `What is an archipelago?
A group of islands.

What is a strait?

Q: What is an isthmus?
A: A narrow strip of land.`;

function fakeDeckServer({
  answerImport,
  failedDeckLists = 0,
  waitForDeckList,
  exams,
}: {
  answerImport?: (request: ImportRequest) => Response | Promise<Response>;
  exams?: object;
  failedDeckLists?: number;
  waitForDeckList?: Promise<void>;
} = {}) {
  let signedInAs = 'learner';
  let deckListsToFail = failedDeckLists;
  let stored: Card[] = [];
  const imports: ImportRequest[] = [];
  const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
    if (path === '/api/v1/me') return jsonResponse(200, { username: signedInAs });
    if (path === '/api/v1/auth/csrf')
      return jsonResponse(200, { token: 'csrf', headerName: 'X-XSRF-TOKEN', username: signedInAs });
    if (path === '/api/v1/me/exams' && exams) return jsonResponse(200, exams);
    if (path === '/api/v1/me/saved-sets') return jsonResponse(200, { items: [], nextCursor: null });
    const deck = { id: '7', title: 'Philippine geography', cardCount: stored.length, archived: false };
    if (path === '/api/v1/decks') {
      if (waitForDeckList) await waitForDeckList;
      if (deckListsToFail > 0) {
        deckListsToFail -= 1;
        return jsonResponse(503);
      }
      return jsonResponse(200, { items: signedInAs === 'learner' ? [deck] : [] });
    }
    if (path.split('?')[0] === '/api/v1/decks/7/cards') {
      const items = stored.map((card, index) => ({
        ...card,
        id: String(index + 1),
        explanation: null,
        memoryHook: null,
        source: null,
        contentVersion: 1,
      }));
      const progress = { dueCards: 0, newCards: stored.length, nextReviewDate: null };
      return jsonResponse(200, { deck, progress, items, dueCardIds: [], nextCursor: null });
    }
    if (method === 'POST' && path === '/api/v1/decks/7/import') {
      const headers = new Headers(init?.headers);
      const request = {
        cards: (requestBodyJson(init) as { cards: Card[] }).cards,
        key: headers.get('Idempotency-Key'),
        learner: headers.get('X-Revue-Learner'),
      };
      imports.push(request);
      if (request.learner !== signedInAs) return jsonResponse(403);
      if (answerImport) return answerImport(request);
      stored = [...stored, ...request.cards];
      return jsonResponse(201, { deckId: '7', importedCards: request.cards.length });
    }
    return jsonResponse(404);
  });
  vi.stubGlobal('fetch', fetcher);
  return {
    imports,
    savedCards: () => stored,
    signInElsewhereAs(username: string) {
      signedInAs = username;
    },
  };
}

function count(cards: number, noun: 'card' | 'cards') {
  return `${cards}\u00a0${noun}`;
}

function spoken(element: HTMLElement) {
  return element.textContent?.replaceAll('\u00a0', ' ');
}

async function paste(text: string) {
  // The textarea can render before the deck is ready to accept an import.
  await screen.findByRole('link', { name: 'Philippine geography' });
  const field = screen.getByRole('textbox', { name: 'Questions and answers' });
  fireEvent.change(field, { target: { value: text } });
}

function previewRow(name: RegExp) {
  return screen.getByRole('button', { name });
}

// React shows a suspended page's loading state for at least 300 ms, so App's preload must hold the page before the
// first test renders it.
async function loadPastePageIntoApp() {
  saveSignedInHint(true);
  preloadWorkspacePage({ pathname: pastePage, search: '' });
  saveSignedInHint(false);
  await import('./PasteCardsPage');
}

describe('paste import', () => {
  beforeAll(loadPastePageIntoApp);

  it('counts the pasted cards, opens the incomplete one and imports the fixed cards in one request', async () => {
    const server = fakeDeckServer();
    renderApp(pastePage);
    await paste(MIXED_PASTE);
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(3, 'cards')}` }));

    expect(await screen.findByRole('heading', { name: 'Preview cards', level: 1 })).toBe(document.activeElement);
    expect(screen.getByRole('heading', { name: 'Card 2 of 3' })).toBeDefined();
    const answer = screen.getByLabelText('Answer');
    expect(answer.getAttribute('aria-invalid')).toBe('true');
    expect(answer.getAttribute('aria-describedby')).toContain(screen.getByText('Add an answer.').id);
    expect(previewRow(/^Card 3, What is an isthmus\?$/).getAttribute('aria-expanded')).toBe('false');

    expect(screen.queryByRole('button', { name: `Import ${count(3, 'cards')}` })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: `Fix ${count(1, 'card')}` }));
    expect(server.imports).toHaveLength(0);
    expect(document.activeElement).toBe(answer);

    fireEvent.change(answer, { target: { value: 'A narrow channel of water.' } });
    fireEvent.click(screen.getByRole('button', { name: `Import ${count(3, 'cards')}` }));

    expect(await screen.findByText('3 cards imported.')).toBeDefined();
    expect(await screen.findByRole('heading', { name: 'Philippine geography', level: 1 })).toBeDefined();
    expect(server.imports).toEqual([
      {
        cards: [
          { question: 'What is an archipelago?', answer: 'A group of islands.' },
          { question: 'What is a strait?', answer: 'A narrow channel of water.' },
          { question: 'What is an isthmus?', answer: 'A narrow strip of land.' },
        ],
        key: expect.stringMatching(/^[0-9a-f-]{36}$/),
        learner: 'learner',
      },
    ]);
    expect(await screen.findByRole('button', { name: /^What is a strait\?/ })).toBeDefined();
  });

  it('says how many new cards fit before the nearest quiz, beside the cards already waiting', async () => {
    const quiz = { id: 'q', name: 'Geography quiz', date: '2026-12-18', type: 'QUIZ', daysLeft: 1, covers: ['deck-7'] };
    fakeDeckServer({
      exams: {
        today: '2026-12-17',
        latestDate: '2027-12-17',
        exams: [quiz],
        choices: [],
        nearest: { date: '2026-12-18', newCards: { waiting: 15, startable: 10, dailyLimit: 10 }, studyDone: null },
        nextStartDay: { date: '2026-12-18', newCards: { waiting: 15, startable: 10, dailyLimit: 10 } },
      },
    });
    renderApp(pastePage);
    await paste(MIXED_PASTE);
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(3, 'cards')}` }));

    const note = await screen.findByText('fit before tomorrow’s quiz', { exact: false });
    expect(note.closest('p')?.textContent).toBe(
      '10 new cards fit before tomorrow’s quiz.Only 1–2 reviews each · 15 waiting',
    );
  });

  it('beside the text on a tablet, keeps the cards and the text in step and imports without a preview step', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(min-width: 40rem)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const server = fakeDeckServer();
    renderApp(pastePage);
    await paste(MIXED_PASTE);
    const field = screen.getByRole('textbox', { name: 'Questions and answers' }) as HTMLTextAreaElement;

    expect(await screen.findByText(/^3\s+cards found · tap one to edit it$/)).toBeDefined();
    expect(screen.queryByRole('button', { name: /^Preview/ })).toBeNull();
    fireEvent.click(previewRow(/^Card 2, What is a strait\?/));
    fireEvent.change(screen.getByLabelText('Answer'), { target: { value: 'A narrow channel of water.' } });
    expect(field.value).toContain('Q: What is a strait?\nA: A narrow channel of water.');

    fireEvent.change(field, {
      target: { value: `${field.value}\n\nWhat is a peninsula?\nLand almost surrounded by water.` },
    });
    expect(screen.getByText(/^4\s+cards found · tap one to edit it$/)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: `Import ${count(4, 'cards')}` }));

    expect(await screen.findByText('4 cards imported.')).toBeDefined();
    expect(server.imports[0]?.cards).toEqual([
      { question: 'What is an archipelago?', answer: 'A group of islands.' },
      { question: 'What is a strait?', answer: 'A narrow channel of water.' },
      { question: 'What is an isthmus?', answer: 'A narrow strip of land.' },
      { question: 'What is a peninsula?', answer: 'Land almost surrounded by water.' },
    ]);
  });

  it('on a wide screen shows the chosen card beside the list, moved by arrow keys, and opens the card to fix there', async () => {
    wideLayout();
    const server = fakeDeckServer();
    renderApp(pastePage);
    await paste(MIXED_PASTE);
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(3, 'cards')}` }));
    await screen.findByRole('heading', { name: 'Preview cards', level: 1 });
    const selectedCard = () => screen.getByRole('region', { name: 'Selected card' });

    expect(within(selectedCard()).getByRole('heading', { name: 'Card 2 of 3' })).toBeDefined();
    expect(within(selectedCard()).queryByRole('button', { name: 'Done' })).toBeNull();
    const strait = previewRow(/^Card 2, What is a strait\? Needs an answer$/);
    expect(strait.getAttribute('aria-pressed')).toBe('true');
    expect(previewRow(/^Card 1, What is an archipelago\?/).tabIndex).toBe(-1);

    fireEvent.keyDown(strait, { key: 'ArrowDown' });
    const isthmus = previewRow(/^Card 3, What is an isthmus\?/);
    expect(document.activeElement).toBe(isthmus);
    expect(isthmus.getAttribute('aria-pressed')).toBe('true');
    expect(within(selectedCard()).getByRole('heading', { name: 'Card 3 of 3' })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: `Fix ${count(1, 'card')}` }));
    const answer = within(selectedCard()).getByLabelText('Answer');
    await waitFor(() => expect(document.activeElement).toBe(answer));
    fireEvent.change(answer, { target: { value: 'A narrow channel of water.' } });
    fireEvent.click(screen.getByRole('button', { name: `Import ${count(3, 'cards')}` }));

    expect(await screen.findByText('3 cards imported.')).toBeDefined();
    expect(server.imports[0].cards[1]).toEqual({ question: 'What is a strait?', answer: 'A narrow channel of water.' });
  });

  it('on a wide screen shows another card after the shown one is removed, and Undo brings it back to the pane', async () => {
    wideLayout();
    fakeDeckServer();
    renderApp(pastePage);
    await paste(MIXED_PASTE);
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(3, 'cards')}` }));
    await screen.findByRole('heading', { name: 'Preview cards', level: 1 });
    const selectedCard = () => screen.getByRole('region', { name: 'Selected card' });

    await removePreviewCard(selectedCard());
    const undo = await screen.findByRole('button', { name: 'Undo' });
    await waitFor(() => expect(document.activeElement).toBe(undo));
    expect(within(selectedCard()).getByRole('heading', { name: 'Card 1 of 2' })).toBeDefined();
    expect(previewRow(/^Card 1, What is an archipelago\?/).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(undo);
    const strait = previewRow(/^Card 2, What is a strait\? Needs an answer$/);
    await waitFor(() => expect(document.activeElement).toBe(strait));
    expect(strait.getAttribute('aria-pressed')).toBe('true');
    expect(within(selectedCard()).getByRole('heading', { name: 'Card 2 of 3' })).toBeDefined();
  });

  it('on a wide screen keeps the card shown after a removal while its answer is typed', async () => {
    wideLayout();
    const server = fakeDeckServer();
    renderApp(pastePage);
    await paste('Capital of Spain?\n\nCapital of France?\n\nCapital of Italy?');
    fireEvent.click(screen.getByRole('button', { name: 'Preview cards' }));
    await screen.findByRole('heading', { name: 'Preview cards', level: 1 });
    const selectedCard = () => screen.getByRole('region', { name: 'Selected card' });

    await removePreviewCard(selectedCard());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Undo' })));
    const answer = within(selectedCard()).getByLabelText('Answer');
    answer.focus();
    for (const typed of ['P', 'Pa', 'Par', 'Pari', 'Paris']) {
      fireEvent.change(answer, { target: { value: typed } });
      expect(document.activeElement).toBe(answer);
      expect(within(selectedCard()).getByRole('heading', { name: 'Card 1 of 2' })).toBeDefined();
    }
    expect(previewRow(/^Card 1, Capital of France\?$/)).toBeDefined();

    fireEvent.click(previewRow(/^Card 2, Capital of Italy\?/));
    fireEvent.change(within(selectedCard()).getByLabelText('Answer'), { target: { value: 'Rome' } });
    fireEvent.click(screen.getByRole('button', { name: `Import ${count(2, 'cards')}` }));
    expect(await screen.findByText('2 cards imported.')).toBeDefined();
    expect(server.imports[0].cards).toEqual([
      { question: 'Capital of France?', answer: 'Paris' },
      { question: 'Capital of Italy?', answer: 'Rome' },
    ]);
  });

  it('offers Explanation for a pasted answer over 190 characters, so its extra details can move there', async () => {
    const server = fakeDeckServer();
    renderApp(pastePage);
    const keyIdea = 'Typhoons form over warm ocean water.';
    const details = ' They draw energy from the heat and moisture.'.repeat(7);
    await paste(`What powers a typhoon?\t${keyIdea}${details}`);
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(1, 'card')}` }));
    await screen.findByRole('heading', { name: 'Preview cards' });

    const answer = screen.getByLabelText('Answer');
    const guidance = screen.getByText('Max 190 characters. Move details to Explanation.');
    expect(answer.getAttribute('aria-describedby')).toContain(guidance.id);
    expect(guidance.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.change(answer, { target: { value: keyIdea } });
    fireEvent.change(screen.getByLabelText('Explanation'), { target: { value: details.trim() } });
    fireEvent.click(screen.getByRole('button', { name: `Import ${count(1, 'card')}` }));

    expect(await screen.findByText('1 card imported.')).toBeDefined();
    expect(server.imports[0].cards).toEqual([
      { question: 'What powers a typhoon?', answer: keyIdea, explanation: details.trim() },
    ]);
  });

  it('counts cards that need fixing and offers import after the last one is fixed', async () => {
    const server = fakeDeckServer();
    renderApp(pastePage);
    await paste('First question?\n\nSecond question?\n\nThird question?\nThird answer.');
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(3, 'cards')}` }));
    fireEvent.click(await screen.findByRole('button', { name: `Fix ${count(2, 'cards')}` }));
    fireEvent.change(screen.getByLabelText('Answer'), { target: { value: 'First answer.' } });
    fireEvent.click(screen.getByRole('button', { name: `Fix ${count(1, 'card')}` }));
    expect(screen.getByLabelText('Question')).toHaveProperty('value', 'Second question?');
    expect(document.activeElement).toBe(screen.getByLabelText('Answer'));
    fireEvent.change(screen.getByLabelText('Answer'), { target: { value: 'Second answer.' } });
    expect(screen.getByRole('button', { name: `Import ${count(3, 'cards')}` })).toBeDefined();
    expect(server.imports).toHaveLength(0);
  });

  it('selects only search matches and fixes and imports cards across the whole draft', async () => {
    const server = fakeDeckServer();
    renderApp(pastePage);
    await paste(MIXED_PASTE);
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(3, 'cards')}` }));
    const search = await screen.findByRole('searchbox', { name: 'Search cards' });
    fireEvent.change(search, { target: { value: 'ISLANDS' } });
    const list = screen.getByRole('list', { name: 'Cards to import' });
    expect(within(list).getByRole('button', { name: /What is an archipelago/ })).toBeDefined();
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Select cards' }));
    const selection = await screen.findByRole('dialog', { name: 'Select cards' });
    fireEvent.click(within(selection).getByRole('checkbox', { name: 'Select all 1 matching card' }));
    expect(within(selection).getByText('1 of 1 selected')).toBeDefined();
    fireEvent.click(within(selection).getByRole('button', { name: 'Close selection' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: `Fix ${count(1, 'card')}` }));
    const answer = screen.getByLabelText('Answer');
    expect(search).toHaveProperty('value', '');
    expect(screen.getByLabelText('Question')).toHaveProperty('value', 'What is a strait?');
    expect(document.activeElement).toBe(answer);
    fireEvent.change(answer, { target: { value: 'A narrow channel of water.' } });
    fireEvent.change(search, { target: { value: 'isthmus' } });
    fireEvent.click(screen.getByRole('button', { name: `Import ${count(3, 'cards')}` }));
    await screen.findByText('3 cards imported.');
    expect(server.imports[0].cards).toHaveLength(3);
  });

  it('removes a card from the import, offers Undo in the toast and counts what will be saved', async () => {
    const server = fakeDeckServer();
    renderApp(pastePage);
    await paste(MIXED_PASTE);
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(3, 'cards')}` }));
    await screen.findByRole('heading', { name: 'Preview cards' });

    await removePreviewCard();
    const undo = await screen.findByRole('button', { name: 'Undo' });
    await waitFor(() => expect(document.activeElement).toBe(undo));
    expect(screen.getByText('Removed “What is a strait?”')).toBeDefined();
    expect(screen.getByRole('button', { name: `Import ${count(2, 'cards')}` })).toBeDefined();

    fireEvent.click(undo);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Card 2 of 3' })));
    await removePreviewCard();
    fireEvent.click(await screen.findByRole('button', { name: `Import ${count(2, 'cards')}` }));

    await screen.findByText('2 cards imported.');
    expect(server.imports[0].cards.map((card) => card.question)).toEqual([
      'What is an archipelago?',
      'What is an isthmus?',
    ]);
  });

  it('offers a new Undo after removing a different card with the same question', async () => {
    const server = fakeDeckServer();
    wideLayout();
    renderApp(pastePage);
    await paste('Same question\nFirst answer\n\nSame question\nSecond answer\n\nAnother question\nThird answer');
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(3, 'cards')}` }));
    await removePreviewCard();
    await screen.findByRole('button', { name: 'Undo' });
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    await removePreviewCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    fireEvent.click(screen.getByRole('button', { name: `Import ${count(2, 'cards')}` }));
    await screen.findByText('2 cards imported.');
    expect(server.imports[0].cards.map(({ answer }) => answer)).toEqual(['Second answer', 'Third answer']);
  });

  it('keeps Undo out of the card selection dialog and restores it on close', async () => {
    fakeDeckServer();
    renderApp(pastePage);
    await paste(MIXED_PASTE);
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(3, 'cards')}` }));
    await removePreviewCard();
    await screen.findByRole('button', { name: 'Undo' });

    fireEvent.click(screen.getByRole('button', { name: 'Select cards' }));
    const dialog = await screen.findByRole('dialog', { name: 'Select cards' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull());
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close selection' }));

    const undo = await screen.findByRole('button', { name: 'Undo' });
    expect(document.activeElement).not.toBe(undo);
    fireEvent.click(undo);
    expect(await screen.findByText('Card restored.')).toBeDefined();
  });

  it('selects and clears all preview cards, and keeps the selection on return from confirmation', async () => {
    fakeDeckServer();
    renderApp(pastePage);
    await paste(MIXED_PASTE);
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(3, 'cards')}` }));
    fireEvent.click(await screen.findByRole('button', { name: 'Select cards' }));
    const selection = within(await screen.findByRole('dialog', { name: 'Select cards' }));
    const all = () => selection.getByRole('checkbox', { name: 'Select all 3 cards' });
    expect(all()).toHaveProperty('checked', false);
    fireEvent.click(selection.getByRole('checkbox', { name: 'What is a strait?' }));
    expect(all()).toHaveProperty('indeterminate', true);
    fireEvent.click(all());
    expect(selection.getByText('3 of 3 selected')).toBeDefined();
    fireEvent.click(selection.getByRole('button', { name: `Remove ${count(3, 'cards')}` }));
    const confirm = within(screen.getByRole('dialog', { name: `Remove ${count(3, 'cards')}?` }));
    expect(confirm.getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(confirm.getByRole('button', { name: 'Keep cards' }));
    expect(all()).toHaveProperty('checked', true);
    fireEvent.click(all());
    expect(selection.getByText('0 of 3 selected')).toBeDefined();
    expect(selection.getByRole('button', { name: 'Remove' })).toHaveProperty('disabled', true);
  });

  it('keeps the submitted batch fixed while the import is in flight', async () => {
    let finishImport!: (response: Response) => void;
    const response = new Promise<Response>((resolve) => {
      finishImport = resolve;
    });
    const server = fakeDeckServer({ answerImport: () => response });
    renderApp(pastePage);
    await paste(MIXED_PASTE);
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(3, 'cards')}` }));
    await removePreviewCard();
    await screen.findByRole('button', { name: 'Undo' });

    fireEvent.click(screen.getByRole('button', { name: `Import ${count(2, 'cards')}` }));
    await screen.findByRole('button', { name: 'Importing…' });
    await waitFor(() => expect(server.imports[0]?.cards).toHaveLength(2));
    try {
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    } finally {
      finishImport(jsonResponse(503));
    }

    await screen.findByRole('button', { name: 'Retry import' });
    await screen.findByText('Couldn’t confirm the import.');
  });

  it('keeps a long removed question out of the Undo toast', async () => {
    fakeDeckServer();
    renderApp(pastePage);
    await paste(`One?\n1\n\n${'Very long question. '.repeat(40)}\n2`);
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(2, 'cards')}` }));
    await removePreviewCard();
    const undo = await screen.findByRole('button', { name: 'Undo' });
    const toast = undo.closest<HTMLElement>('.revue-toast')!;
    expect(within(toast).getByText('Removed 1 card')).toBeDefined();
  });

  it('opens one card at a time and keeps focus on the card that opens or closes', async () => {
    fakeDeckServer();
    renderApp(pastePage);
    await paste(MIXED_PASTE);
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(3, 'cards')}` }));
    await screen.findByRole('heading', { name: 'Preview cards' });
    expect(within(screen.getByRole('list', { name: 'Cards to import' })).getAllByRole('listitem')).toHaveLength(3);

    fireEvent.click(previewRow(/^Card 3, What is an isthmus\?/));
    const isthmus = await screen.findByRole('heading', { name: 'Card 3 of 3' });
    await waitFor(() => expect(document.activeElement).toBe(isthmus));
    expect(screen.getByRole('button', { name: /^Card 2, What is a strait\? Needs an answer$/ })).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(document.activeElement).toBe(previewRow(/^Card 3, What is an isthmus\?/)));
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
  });

  it('offers Undo and Edit text together after the last card is removed', async () => {
    const server = fakeDeckServer();
    renderApp(pastePage);
    await paste('What is a strait?\nA narrow waterway.');
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(1, 'card')}` }));
    fireEvent.click(await screen.findByRole('button', { name: /^Card 1, What is a strait\?/ }));
    await removePreviewCard();

    const recovery = within(screen.getByRole('listitem'));
    expect(recovery.getByRole('heading', { name: 'No cards left to import' })).toBeDefined();
    expect(screen.queryByRole('button', { name: /^Import / })).toBeNull();
    const undo = recovery.getByRole('button', { name: 'Undo' });
    await waitFor(() => expect(document.activeElement).toBe(undo));
    fireEvent.click(undo);
    expect(await screen.findByRole('button', { name: `Import ${count(1, 'card')}` })).toBeDefined();

    await removePreviewCard();
    fireEvent.click(within(screen.getByRole('listitem')).getByRole('button', { name: 'Edit text' }));
    expect(await screen.findByLabelText('Questions and answers')).toHaveProperty('value', '');
    expect(server.imports).toHaveLength(0);
  });

  it('returns to the text with the preview’s changes kept and previews them again', async () => {
    fakeDeckServer();
    renderApp(pastePage);
    await paste(MIXED_PASTE);
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(3, 'cards')}` }));
    await screen.findByRole('heading', { name: 'Preview cards' });
    fireEvent.change(screen.getByLabelText('Answer'), { target: { value: 'A narrow channel.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }));

    const text = (await screen.findByLabelText('Questions and answers')) as HTMLTextAreaElement;
    expect(text.value).toBe(
      'Q: What is an archipelago?\nA: A group of islands.\n\nQ: What is a strait?\nA: A narrow channel.\n\n' +
        'Q: What is an isthmus?\nA: A narrow strip of land.',
    );
    fireEvent.change(text, { target: { value: `${text.value}\n\nWhat is a bay?\nA wide inlet.` } });
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(4, 'cards')}` }));
    await screen.findByRole('button', { name: `Import ${count(4, 'cards')}` });
  });

  it('imports a Quizlet export row by row, and Anki rows with their explanation and removed image marked', async () => {
    const server = fakeDeckServer();
    renderApp(pastePage);
    await paste('archipelago\tA group of islands\nstrait\tA narrow channel\nthat joins two seas');
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(2, 'cards')}` }));
    await screen.findByRole('button', { name: `Import ${count(2, 'cards')}` });
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }));

    await paste(
      '#separator:tab\n#html:true\nWhich valve?<img src="valve.jpg">\tMitral\tBetween left atrium and ventricle',
    );
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(1, 'card')}` }));
    const valve = await screen.findByRole('button', { name: /^Card 1, Which valve\? Had an image$/ });
    fireEvent.click(valve);
    expect(await screen.findByText('Image removed. Check that the card still makes sense.')).toBeDefined();
    const explanation = screen.getByLabelText('Explanation');
    expect((explanation as HTMLTextAreaElement).value).toBe('Between left atrium and ventricle');
    fireEvent.change(explanation, { target: { value: 'Also called the bicuspid valve.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }));

    const text = (await screen.findByLabelText('Questions and answers')) as HTMLTextAreaElement;
    expect(text.value).toBe('#separator:tab\n#revue:as typed\nWhich valve?\tMitral\tAlso called the bicuspid valve.');
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(1, 'card')}` }));
    fireEvent.click(await screen.findByRole('button', { name: `Import ${count(1, 'card')}` }));
    await screen.findByText('1 card imported.');
    expect(server.imports[0].cards).toEqual([
      { question: 'Which valve?', answer: 'Mitral', explanation: 'Also called the bicuspid valve.' },
    ]);
  });

  it('sends each imported row in order and preserves literal comparisons alongside HTML fields', async () => {
    const server = fakeDeckServer();
    renderApp(pastePage);
    await paste(
      [
        'archipelago\tA group of islands',
        'strait\tA narrow channel',
        'that joins two seas',
        'bay\tA wide inlet\tLarger ones are gulfs',
        'compare\tA < B, and C > D',
        'heart\tFour<br>chambers<img src="/pasted-image.png">',
      ].join('\n'),
    );
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(5, 'cards')}` }));
    await screen.findByRole('button', { name: /^Card 5, heart Had an image$/ });
    fireEvent.click(screen.getByRole('button', { name: `Import ${count(5, 'cards')}` }));
    await screen.findByText('5 cards imported.');
    expect(server.imports[0].cards).toEqual([
      { question: 'archipelago', answer: 'A group of islands' },
      { question: 'strait', answer: 'A narrow channel\nthat joins two seas' },
      { question: 'bay', answer: 'A wide inlet', explanation: 'Larger ones are gulfs' },
      { question: 'compare', answer: 'A < B, and C > D' },
      { question: 'heart', answer: 'Four\nchambers' },
    ]);
  });

  it('keeps each card’s own media mark, even among identical cards, after another card is edited', async () => {
    fakeDeckServer();
    renderApp(pastePage);
    await paste(
      [
        '#separator:tab',
        '#html:true',
        'Which valve?<img src="valve.jpg">\tMitral',
        'Which valve?\tMitral [sound:mitral.mp3]',
        'Which valve?\tMitral',
        'How many chambers?\tFour [sound:four.mp3]',
      ].join('\n'),
    );
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(4, 'cards')}` }));
    fireEvent.click(await screen.findByRole('button', { name: /^Card 4, How many chambers\?/ }));
    fireEvent.change(screen.getByLabelText('Answer'), { target: { value: 'Two atria, two ventricles' } });
    fireEvent.click(screen.getByRole('button', { name: 'Edit text' }));

    const text = (await screen.findByLabelText('Questions and answers')) as HTMLTextAreaElement;
    expect(text.value).toBe(
      'Q: Which valve?\nA: Mitral\n\nQ: Which valve?\nA: Mitral\n\nQ: Which valve?\nA: Mitral\n\n' +
        'Q: How many chambers?\nA: Two atria, two ventricles',
    );
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(4, 'cards')}` }));
    expect(await screen.findByRole('button', { name: /^Card 1, Which valve\? Had an image$/ })).toBeDefined();
    expect(previewRow(/^Card 2, Which valve\? Had audio$/)).toBeDefined();
    expect(previewRow(/^Card 3, Which valve\?$/)).toBeDefined();
    expect(previewRow(/^Card 4, How many chambers\? Had audio$/)).toBeDefined();
  });

  it('keeps focus on the preview title when the deck title arrives', async () => {
    let finishDeckList!: () => void;
    const deckList = new Promise<void>((resolve) => {
      finishDeckList = resolve;
    });
    fakeDeckServer({ waitForDeckList: deckList });
    renderApp(pastePage);
    fireEvent.change(await screen.findByLabelText('Questions and answers'), { target: { value: 'One?\n1' } });
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(1, 'card')}` }));

    const heading = await screen.findByRole('heading', { name: 'Preview cards', level: 1 });
    expect(document.activeElement).toBe(heading);
    finishDeckList();

    await screen.findByText('Philippine geography');
    expect(document.activeElement).toBe(heading);
  });

  it('waits to import until the deck loads, and offers a retry when it can’t', async () => {
    const server = fakeDeckServer({ failedDeckLists: 1 });
    renderApp(pastePage);
    fireEvent.change(await screen.findByLabelText('Questions and answers'), { target: { value: 'One?\n1' } });
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(1, 'card')}` }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('This deck couldn’t load, so you can’t import yet.');
    expect(screen.getByRole('button', { name: `Import ${count(1, 'card')}` })).toHaveProperty('disabled', true);
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Philippine geography')).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: `Import ${count(1, 'card')}` }));
    await screen.findByText('1 card imported.');
    expect(server.imports).toHaveLength(1);
  });

  it('keeps the text when it has no cards or more than 200, and says what to change', async () => {
    fakeDeckServer();
    renderApp(pastePage);
    const input = await screen.findByLabelText('Questions and answers');
    const format = screen.getByText(/Question on one line, answer on the next/);
    expect(format.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const preview = await screen.findByRole('button', { name: 'Preview cards' });
    expect(preview).toHaveProperty('disabled', true);
    await paste('#separator:tab\n#html:false');
    expect(preview).toHaveProperty('disabled', false);
    fireEvent.click(preview);
    expect(spoken(screen.getByRole('alert'))).toBe('Paste at least one question with its answer.');
    expect(document.activeElement).toBe(screen.getByLabelText('Questions and answers'));

    const tooMany = Array.from({ length: 201 }, (_, index) => `Question ${index + 1}?\nAnswer`).join('\n\n');
    await paste(tooMany);
    const limit = screen.getByRole('alert');
    expect(spoken(limit)).toBe(
      'This text has 201 cards. Paste up to 200 at a time, then paste the rest after importing.',
    );
    expect(limit.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(input.getAttribute('aria-describedby')).toContain(limit.id);
    expect(screen.getByRole('button', { name: 'Preview cards' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('heading', { name: 'Paste cards' })).toBeDefined();
    expect((screen.getByLabelText('Questions and answers') as HTMLTextAreaElement).value).toBe(tooMany);
  });

  it('keeps the preview after an unknown result and retries with the same key', async () => {
    let attempts = 0;
    const server = fakeDeckServer({
      answerImport: () => {
        attempts += 1;
        if (attempts === 1) throw new TypeError('Failed to fetch');
        return jsonResponse(201, { deckId: '7', importedCards: 2 });
      },
    });
    renderApp(pastePage);
    await paste('One?\n1\n\nTwo?\n2');
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(2, 'cards')}` }));
    fireEvent.click(await screen.findByRole('button', { name: `Import ${count(2, 'cards')}` }));

    expect(await screen.findByText('Couldn’t confirm the import.')).toBeDefined();
    expect(screen.getByText('Trying again won’t add the cards twice.')).toBeDefined();
    expect(screen.getAllByRole('button', { name: 'Retry import' })).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Preview cards' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Retry import' }));

    await screen.findByText('2 cards imported.');
    expect(server.imports).toHaveLength(2);
    expect(server.imports[0].key).toMatch(/^[0-9a-f-]{36}$/);
    expect(server.imports[1]).toEqual(server.imports[0]);
  });

  it('says how many cards to remove while the import is too big for the account, and stops once it fits', async () => {
    fakeDeckServer({ answerImport: () => jsonResponse(409, { reason: 'CARD_LIMIT', availableCards: 1 }) });
    renderApp(pastePage);
    await paste('One?\n1\n\nTwo?\n2\n\nThree?\n3');
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(3, 'cards')}` }));
    fireEvent.click(await screen.findByRole('button', { name: `Import ${count(3, 'cards')}` }));

    const roomForOne = 'Your account has room for 1 more card.';
    expect(spoken(await screen.findByRole('alert'))).toBe(
      `${roomForOne} Remove 2 cards from this import, or delete cards you no longer need.`,
    );
    expect(screen.queryByRole('button', { name: `Import ${count(3, 'cards')}` })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit batch' }));
    expect(screen.getByLabelText('Questions and answers')).toHaveProperty('value', 'One?\n1\n\nTwo?\n2\n\nThree?\n3');
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(3, 'cards')}` }));
    expect(await screen.findByRole('button', { name: 'Edit batch' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Retry import' })).toBeDefined();
    fireEvent.click(previewRow(/^Card 3, Three\?/));
    await removePreviewCard();
    expect(spoken(screen.getByRole('alert'))).toBe(
      `${roomForOne} Remove 1 card from this import, or delete cards you no longer need.`,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(spoken(screen.getByRole('alert'))).toContain('Remove 2 cards from this import');

    await removePreviewCard();
    fireEvent.click(previewRow(/^Card 2, Two\?/));
    await removePreviewCard();
    expect(await screen.findByRole('button', { name: `Import ${count(1, 'card')}` })).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the batch when the account has no room for its text, and imports it once it is smaller', async () => {
    const server = fakeDeckServer({
      answerImport: ({ cards }) =>
        cards.length > 1
          ? jsonResponse(409, { reason: 'TEXT_LIMIT' })
          : jsonResponse(201, { deckId: '7', importedCards: 1 }),
    });
    renderApp(pastePage);
    await paste('One?\n1\n\nTwo?\n2');
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(2, 'cards')}` }));
    fireEvent.click(await screen.findByRole('button', { name: `Import ${count(2, 'cards')}` }));
    expect(spoken(await screen.findByRole('alert'))).toContain('doesn’t have room for this much card text');

    fireEvent.click(previewRow(/^Card 2, Two\?/));
    await removePreviewCard();
    fireEvent.click(screen.getByRole('button', { name: `Import ${count(1, 'card')}` }));
    await screen.findByText('1 card imported.');
    expect(server.imports.map(({ cards }) => cards.length)).toEqual([2, 1]);
  });

  it('clears the reservation wait as soon as the edited batch fits and imports it immediately', async () => {
    const server = fakeDeckServer({
      answerImport: ({ cards }) =>
        cards.length > 1
          ? jsonResponse(409, { reason: 'CARD_LIMIT', availableCards: 1, retryAfterSeconds: 60 })
          : jsonResponse(201, { deckId: '7', importedCards: 1 }),
    });
    renderApp(pastePage);
    await paste('One?\n1\n\nTwo?\n2\n\nThree?\n3');
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(3, 'cards')}` }));
    fireEvent.click(await screen.findByRole('button', { name: `Import ${count(3, 'cards')}` }));
    const wait = /try again in 60 seconds/i;
    expect(await screen.findByText(wait)).toBeDefined();

    fireEvent.click(previewRow(/^Card 3, Three\?/));
    await removePreviewCard();
    expect(screen.getByText(wait)).toBeDefined();

    fireEvent.click(previewRow(/^Card 2, Two\?/));
    await removePreviewCard();
    expect(screen.queryByText(wait)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: `Import ${count(1, 'card')}` }));
    await screen.findByText('1 card imported.');
    expect(server.imports.map(({ cards }) => cards.length)).toEqual([3, 1]);
  });

  it('keeps the preview and says Revue changed when the server has no import route, as after a rollback', async () => {
    fakeDeckServer({ answerImport: () => jsonResponse(404) });
    renderApp(pastePage);
    await paste('One?\n1');
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(1, 'card')}` }));
    fireEvent.click(await screen.findByRole('button', { name: `Import ${count(1, 'card')}` }));

    expect(await screen.findByText(/^Revue changed while this page was open, so this wasn’t sent\./)).toBeDefined();
    expect(screen.queryByText(/no longer in your Library/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit text' })).toBeDefined();
    expect(screen.getByRole('button', { name: /^Card 1, One\?/ })).toBeDefined();
  });

  it('explains that an earlier import saved when a changed retry reuses its key', async () => {
    fakeDeckServer({ answerImport: () => jsonResponse(409, { reason: 'CREATE_CONFLICT' }) });
    renderApp(pastePage);
    await paste('One?\n1');
    fireEvent.click(screen.getByRole('button', { name: `Preview ${count(1, 'card')}` }));
    fireEvent.click(await screen.findByRole('button', { name: `Import ${count(1, 'card')}` }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Your earlier import was saved before these changes.');
    expect(within(alert).getByRole('link', { name: 'Open the deck' }).getAttribute('href')).toBe('/library/decks/7');
  });

  it.each([
    { tokenFrom: 'a fresh form token naming the new learner', preparedToken: false },
    { tokenFrom: 'the previous learner’s prepared form token', preparedToken: true },
  ])(
    'saves nothing and drops the paste when another learner signed in after the preview, with $tokenFrom',
    async ({ preparedToken }) => {
      const server = fakeDeckServer();
      renderApp(pastePage);
      await paste('Private question?\nPrivate answer');
      if (preparedToken) fireEvent.input(screen.getByLabelText('Questions and answers'));
      fireEvent.click(screen.getByRole('button', { name: `Preview ${count(1, 'card')}` }));
      const importButton = await screen.findByRole('button', { name: `Import ${count(1, 'card')}` });

      server.signInElsewhereAs('second_learner');
      await act(async () => {
        fireEvent.click(importButton);
      });

      expect(await screen.findByText('This deck isn’t in your Library.')).toBeDefined();
      expect(server.imports).toHaveLength(preparedToken ? 1 : 0);
      expect(server.savedCards()).toEqual([]);
      expect(screen.queryByText(/Private question/)).toBeNull();
    },
  );

  it('opens the paste page from the Add cards menu of an existing deck', async () => {
    fakeDeckServer();
    renderApp('/library/decks/7');
    fireEvent.click(await screen.findByRole('button', { name: 'Add cards' }));
    const link = within(screen.getByRole('dialog', { name: 'Add cards' })).getByRole('link', { name: 'Paste cards' });
    expect(link.getAttribute('href')).toBe(pastePage);
    fireEvent.click(link);
    expect(await screen.findByRole('heading', { name: 'Paste cards', level: 1 })).toBeDefined();
    expect(await screen.findByLabelText('Questions and answers')).toBeDefined();
    expect((await screen.findByRole('link', { name: 'Philippine geography' })).getAttribute('href')).toBe(
      '/library/decks/7',
    );
  });
});
