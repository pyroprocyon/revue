import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AI_CHAT_PROMPT } from '../application/aiChatPrompt';
import { MAX_CARDS_PER_IMPORT, readPastedText } from '../application/pastedCards';
import { forgetLearnerBrowserData, pasteDraftKey } from '../../../shared/navigation/learnerBrowserData';
import { jsonResponse, renderApp, requestBodyJson } from '../../../test/renderApp';

const deckPage = '/library/decks/7';
const pastePage = `${deckPage}/paste`;
const draftKey = pasteDraftKey('learner');
const REPLY = 'Here is your flashcard:\n\n```\nQ: What is an isthmus?\nA: A narrow strip of land.\n```';
const helper = 'Make cards with your AI chat';

function fakeServer() {
  const imports: unknown[] = [];
  const importIds: (string | null)[] = [];
  const createIds: (string | null)[] = [];
  let losesImportAnswer = false;
  let deckExists = true;
  let cardCount = 0;
  const deck = () => ({ id: '7', title: 'Philippine geography', cardCount, archived: false });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
      if (path === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
      if (path === '/api/v1/auth/csrf')
        return jsonResponse(200, { token: 'csrf', headerName: 'X-XSRF-TOKEN', username: 'learner' });
      if (path === '/api/v1/auth/logout') return new Response(null, { status: 204 });
      if (path === '/api/v1/me/saved-sets') return jsonResponse(200, { items: [], nextCursor: null });
      if (path === '/api/v1/decks' && method === 'POST') {
        createIds.push(new Headers(init?.headers).get('Idempotency-Key'));
        deckExists = true;
        return jsonResponse(201, deck());
      }
      if (path === '/api/v1/decks') return jsonResponse(200, { items: deckExists ? [deck()] : [] });
      if (path.split('?')[0] === '/api/v1/decks/7/cards') {
        const progress = { dueCards: 0, newCards: cardCount, nextReviewDate: null };
        return jsonResponse(200, { deck: deck(), progress, items: [], dueCardIds: [], nextCursor: null });
      }
      if (path === '/api/v1/decks/7/import') {
        imports.push(requestBodyJson(init));
        importIds.push(new Headers(init?.headers).get('Idempotency-Key'));
        if (losesImportAnswer) {
          losesImportAnswer = false;
          throw new TypeError('Failed to fetch');
        }
        cardCount = 1;
        return jsonResponse(201, { deckId: '7', importedCards: 1 });
      }
      return jsonResponse(404);
    }),
  );
  return {
    imports,
    importIds,
    createIds,
    loseNextImportAnswer() {
      losesImportAnswer = true;
    },
    withoutDeck() {
      deckExists = false;
    },
  };
}

function stubClipboard(writeText: () => Promise<void>) {
  const write = vi.fn(writeText);
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator) as Navigator, { clipboard: { writeText: write } }));
  return write;
}

function tabletLayout() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(min-width: 40rem)',
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

async function box() {
  return (await screen.findByRole('textbox', { name: 'Questions and answers' })) as HTMLTextAreaElement;
}

function stepsOpen() {
  return screen.getByRole('button', { name: helper }).getAttribute('aria-expanded') === 'true';
}

async function importOneCard() {
  fireEvent.click(await screen.findByRole('button', { name: 'Preview 1\u00a0card' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Import 1\u00a0card' }));
}

function comeBackFromAnotherApp() {
  fireEvent(document, new Event('visibilitychange'));
}

describe('the AI chat helper', () => {
  beforeEach(() => sessionStorage.clear());

  it('asks for the form that paste import reads', () => {
    const example = AI_CHAT_PROMPT.slice(
      AI_CHAT_PROMPT.indexOf('Q: question'),
      AI_CHAT_PROMPT.indexOf('\n\nIf I then'),
    );
    expect(readPastedText(example)).toEqual({ cards: [{ question: 'question', answer: 'answer' }], leftOut: [] });
  });

  it('lets a learner without notes name a topic, and asks for fewer cards then', () => {
    expect(AI_CHAT_PROMPT).toContain('send: "Please paste or attach your notes. No notes? Just name a topic."');
    expect(AI_CHAT_PROMPT).toContain('With only a topic, send: "How many cards do you want, from 1 to 20?');
  });

  it('asks for no more cards than one import takes', () => {
    const [, cards] = /from 1 to (\d+)\?/.exec(AI_CHAT_PROMPT) ?? [];
    expect(Number(cards)).toBeLessThanOrEqual(MAX_CARDS_PER_IMPORT);
  });

  it('leads a phone learner from the deck to the prompt, closes its steps on return and imports the reply', async () => {
    const server = fakeServer();
    const copy = stubClipboard(() => Promise.resolve());
    renderApp(deckPage);
    fireEvent.click(await screen.findByRole('link', { name: helper }));

    const field = await box();
    expect(stepsOpen()).toBe(true);
    expect(field.placeholder).toBe('Paste here');
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }));
    expect(await screen.findByRole('button', { name: 'Copy again' })).toBeDefined();
    expect(copy).toHaveBeenCalledExactlyOnceWith(AI_CHAT_PROMPT);
    expect(field.placeholder).toBe('Paste your AI chat’s cards here');
    expect(screen.queryByText(/Question on one line/)).toBeNull();
    expect(field.getAttribute('aria-describedby')).toBeNull();

    expect(stepsOpen()).toBe(true);
    comeBackFromAnotherApp();
    await waitFor(() => expect(stepsOpen()).toBe(false));

    fireEvent.change(field, { target: { value: REPLY } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview 1\u00a0card' }));
    expect(await screen.findByText('Left out 1 line that isn’t a card')).toBeDefined();
    const line = screen.getByText('“Here is your flashcard:”');
    expect(line.closest('ul')?.hidden).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(line.closest('ul')?.hidden).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Import 1\u00a0card' }));
    expect(await screen.findByText('1 card imported.')).toBeDefined();
    expect(server.imports).toEqual([
      { cards: [{ question: 'What is an isthmus?', answer: 'A narrow strip of land.' }], fromAiChat: true },
    ]);

    fireEvent.click(await screen.findByRole('button', { name: 'Add cards' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('link', { name: helper }));
    const secondSet = await box();
    expect(secondSet.value).toBe('');
    expect(stepsOpen(), 'the chat has the prompt and can send another set').toBe(false);
    fireEvent.change(secondSet, { target: { value: 'Q: What is a cape?\nA: A headland.' } });
    await importOneCard();
    await waitFor(() => expect(server.imports).toHaveLength(2));
    expect(server.imports[1]).toMatchObject({ fromAiChat: true });
    expect(server.importIds[1]).not.toBe(server.importIds[0]);
  });

  it('keeps its steps closed for a learner who opened Paste cards, and marks nothing on their import', async () => {
    const server = fakeServer();
    renderApp(pastePage);
    const field = await box();
    await screen.findByRole('link', { name: 'Philippine geography' });
    expect(stepsOpen()).toBe(false);
    fireEvent.change(field, { target: { value: 'What is a bay?\nA wide inlet.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview 1\u00a0card' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Import 1\u00a0card' }));
    expect(await screen.findByText('1 card imported.')).toBeDefined();
    expect(server.imports).toMatchObject([{ fromAiChat: false }]);
  });

  it('shows the whole prompt selected when the browser refuses to copy, and closes once a reply is pasted', async () => {
    fakeServer();
    stubClipboard(() => Promise.reject(new Error('blocked')));
    renderApp(pastePage);
    const field = await box();
    fireEvent.click(screen.getByRole('button', { name: helper }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }));

    const prompt = (await screen.findByRole('textbox', { name: 'Prompt for your AI chat' })) as HTMLTextAreaElement;
    expect(screen.getByRole('alert').textContent).toBe('Couldn’t copy. Select the whole prompt below, then copy it.');
    expect(document.activeElement).toBe(prompt);
    expect(prompt.value.slice(prompt.selectionStart, prompt.selectionEnd)).toBe(AI_CHAT_PROMPT);
    expect(field.placeholder).toBe('Paste your AI chat’s cards here');

    fireEvent.change(field, { target: { value: REPLY } });
    expect(stepsOpen()).toBe(false);
  });

  it.each([
    ['a phone', () => undefined],
    ['a tablet', tabletLayout],
  ])('on %s, says where the prompt belongs when it lands in the cards box', async (_, layout) => {
    layout();
    fakeServer();
    renderApp(pastePage);
    const field = await box();
    fireEvent.change(field, { target: { value: `${AI_CHAT_PROMPT}\n` } });
    expect(screen.getByRole('alert').textContent).toBe(
      'This is the prompt. Paste it in your AI chat, then paste the cards here.',
    );
    expect(screen.queryByRole('button', { name: /^(Preview|Import|Fix) \d/ })).toBeNull();
    fireEvent.change(field, { target: { value: REPLY } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: /^(Preview|Import) 1/ })).toBeDefined();
  });

  it.each([
    ['a phone', () => undefined, pastePage],
    ['a tablet', tabletLayout, pastePage],
    ['a tablet that creates the deck', tabletLayout, '/library/decks/new'],
  ])('on %s, keeps a second set apart from the answer it is pasted after', async (_, layout, page) => {
    layout();
    fakeServer();
    renderApp(page);
    const field = await box();
    const first = 'Q: What is a bay?\nA: A wide inlet.';
    fireEvent.change(field, { target: { value: first } });
    fireEvent.change(field, { target: { value: `${first}Q: What is a cape?\nA: A headland.` } });
    expect(field.value).toBe(`${first}\n\nQ: What is a cape?\nA: A headland.`);
  });

  it('brings the typed text back after a reload, and repeats an import whose answer was lost under the same id', async () => {
    const server = fakeServer();
    stubClipboard(() => Promise.resolve());
    server.loseNextImportAnswer();
    const app = renderApp(pastePage);
    fireEvent.click(await screen.findByRole('button', { name: helper }));
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }));
    await screen.findByRole('button', { name: 'Copy again' });
    fireEvent.change(await box(), { target: { value: REPLY } });
    await importOneCard();
    await waitFor(() => expect(server.importIds).toHaveLength(1));

    const kept = sessionStorage.getItem(draftKey) ?? '';
    app.unmount();
    sessionStorage.setItem(draftKey, kept);
    renderApp(pastePage);
    expect((await box()).value).toBe(REPLY);
    expect(stepsOpen()).toBe(false);
    await importOneCard();
    expect(await screen.findByText('1 card imported.')).toBeDefined();
    expect(server.importIds).toHaveLength(2);
    expect(server.importIds[1]).toBe(server.importIds[0]);
  });

  it('forgets discarded text, even when the browser’s history still holds it', async () => {
    fakeServer();
    const state = { pastedText: REPLY };
    const app = renderApp(pastePage, state);
    expect(await screen.findByRole('button', { name: 'Import 1\u00a0card' })).toBeDefined();
    app.unmount();
    renderApp(pastePage, state);
    expect((await box()).value).toBe('');
  });

  it('is forgotten with the rest of the learner’s browser data', () => {
    sessionStorage.setItem(draftKey, '{}');
    forgetLearnerBrowserData('learner');
    expect(sessionStorage.getItem(draftKey)).toBeNull();
  });

  it('is forgotten on sign-out, because the text is the learner’s own notes', async () => {
    fakeServer();
    sessionStorage.setItem(draftKey, '{}');
    renderApp('/account');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    const question = screen.getByRole('region', { name: 'Sign out of Revue?' });
    fireEvent.click(within(question).getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(sessionStorage.getItem(draftKey)).toBeNull());
  });

  it('starts another deck empty, and leaves what was pasted for the first one', async () => {
    fakeServer();
    const draft = JSON.stringify({ deckId: '8', title: '', text: REPLY, prompt: 'copied' });
    sessionStorage.setItem(draftKey, draft);
    renderApp(pastePage);
    const field = await box();
    expect(field.value).toBe('');
    expect(field.placeholder).toBe('Paste here');
    expect(sessionStorage.getItem(draftKey)).toBe(draft);
  });

  it('on a tablet keeps the new deck’s name and reply through a reload, and hands them to the created deck', async () => {
    tabletLayout();
    const server = fakeServer();
    server.withoutDeck();
    sessionStorage.setItem(
      draftKey,
      JSON.stringify({
        deckId: 'new',
        title: 'Philippine geography',
        text: REPLY,
        prompt: 'copied',
        requestId: 'first-try',
      }),
    );
    renderApp('/library/decks/new');
    expect((await box()).value).toBe(REPLY);
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Philippine geography');
    expect(screen.getByText('Prompt copied')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Create and preview cards' }));
    expect(await screen.findByRole('heading', { name: 'Paste cards', level: 1 })).toBeDefined();
    expect(await screen.findByText('Left out 1 line that isn’t a card')).toBeDefined();
    fireEvent.click(await screen.findByRole('button', { name: 'Import 1\u00a0card' }));
    expect(await screen.findByText('1 card imported.')).toBeDefined();
    expect(server.imports).toMatchObject([{ fromAiChat: true }]);
    expect(server.createIds).toEqual(['first-try']);
    expect(server.importIds).not.toContain('first-try');
  });
});
