import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rememberTriedDeck, takeDeckToSave } from '../../../shared/funnel/linkSource';
import { jsonResponse, renderApp, requestBodyJson } from '../../../test/renderApp';
import type { SharedDeck } from '../../catalog/application/sharedDeck';

const CODE = 'k7m2qx9a';
const LINK = `/s/${CODE}`;
const COPY_PATH = `/api/v1/deck-links/${CODE}/copy`;
const USERNAME = 'ben';
const copiedDeck = { id: '9', title: 'Cell Biology midterms', cardCount: 48, archived: false };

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

const deckPage = {
  deck: copiedDeck,
  progress: { dueCards: 0, newCards: 48, newCardsLeftToday: 10, nextReviewDate: null },
  items: [
    {
      id: '1',
      question: 'Question 1?',
      answer: 'Answer 1.',
      explanation: null,
      memoryHook: null,
      source: null,
      contentVersion: 1,
    },
  ],
  dueCardIds: [],
  nextCursor: null,
};
const overview = {
  today: '2026-12-29',
  latestDate: '2027-12-29',
  exams: [],
  choices: [],
  nearest: null,
  nextStartDay: null,
};

type Visit = { deckId: string | null; copyId: string | null };

function openLink({
  shown = deck,
  signedIn = true,
  visit = { deckId: null, copyId: null } as Visit | Promise<Visit>,
  signupPaused = false,
  saves = [jsonResponse(201, copiedDeck)] as (Response | Promise<Response> | Error)[],
  examAnswer = () => jsonResponse(200, overview),
} = {}) {
  const session = { signedIn };
  const answers = [...saves];
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/v1/auth/session') return jsonResponse(200, session);
    if (url === '/api/v1/auth/csrf') {
      return jsonResponse(200, {
        headerName: 'X-XSRF-TOKEN',
        token: 't',
        username: session.signedIn ? USERNAME : null,
      });
    }
    if (url === '/api/v1/auth/signup') return jsonResponse(200, { paused: signupPaused });
    if (url === '/api/v1/auth/invite') return new Response(null, { status: 204 });
    if (url === '/api/v1/me') return jsonResponse(200, { username: USERNAME });
    if (url === `/api/v1/shared-decks/${CODE}`) return jsonResponse(200, shown);
    if (url === `/api/v1/deck-links/${CODE}`) return jsonResponse(200, await visit);
    if (url === COPY_PATH) {
      const answer = answers.shift();
      if (!answer || answer instanceof Error) throw answer ?? new Error('No more answers');
      return answer;
    }
    if (url.startsWith('/api/v1/decks/9/cards')) return jsonResponse(200, deckPage);
    if (url.startsWith('/api/v1/me/exams')) {
      return init?.method === 'PUT' ? examAnswer() : jsonResponse(200, overview);
    }
    if (url === '/api/v1/step-counts') return new Response(null, { status: 204 });
    return jsonResponse(404);
  });
  vi.stubGlobal('fetch', fetcher);
  const app = renderApp(LINK);
  const sentTo = (path: string, method: string) =>
    fetcher.mock.calls.filter(([url, init]) => url.startsWith(path) && init?.method === method);
  return { ...app, session, sentTo, savesSent: () => sentTo(COPY_PATH, 'POST').length };
}

async function finishTrial() {
  fireEvent.click(await screen.findByRole('button', { name: 'Try 5 cards' }));
  await screen.findByRole('heading', { name: 'Question 1?' });
  for (let card = 0; card < 5; card++) {
    fireEvent.click(screen.getByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good: / }));
  }
  await screen.findByRole('heading', { name: 'You practiced 5 cards.' });
}

const pressSave = async () => fireEvent.click(await screen.findByRole('button', { name: 'Save a copy' }));

describe('Saving a shared deck', () => {
  beforeEach(() => {
    takeDeckToSave();
    rememberTriedDeck(CODE);
  });

  it.each([
    ['the test, when the rest fits before it', {}, '43 more to learn before Jan 12'],
    ['no date, when too many cards are left', { cardCount: 146 }, '141 more cards in this deck'],
    ['no date, when the link has none', { nextTest: null }, '43 more cards in this deck'],
    ['one card left', { cardCount: 6 }, '1 more to learn before Jan 12'],
    ['nothing left', { cardCount: 5 }, 'Keep reviewing these cards'],
  ])('names what is left after the five cards: %s', async (_, changes, heading) => {
    openLink({ shown: { ...deck, ...changes }, signedIn: false });
    await finishTrial();

    expect(screen.getByRole('heading', { name: heading })).toBeDefined();
    expect(screen.getByText('Save a copy with a free account. Each card comes back when it’s due.')).toBeDefined();
    const save = screen.getByRole('link', { name: 'Save a copy' });
    expect(save.getAttribute('href')).toBe(`/register?returnTo=${encodeURIComponent(LINK)}`);
    expect(screen.queryByRole('link', { name: 'Browse reviewers' })).toBeNull();
  });

  it('says on the sign-up form that the deck is saved after it, but not once the visitor goes elsewhere', async () => {
    const { router } = openLink({ signedIn: false });
    fireEvent.click(await screen.findByRole('link', { name: 'Save a copy' }));
    const note = 'Your classmate’s deck will be in your Library when you finish.';

    expect(await screen.findByText(note)).toBeDefined();
    await act(() => router.navigate('/sign-in'));
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeDefined();
    expect(screen.queryByText(note)).toBeNull();
  });

  it('opens the saved deck and asks once about its exam', async () => {
    const { sentTo, router } = openLink();
    await pressSave();

    const sheet = within(await screen.findByRole('dialog', { name: '48 cards saved' }));
    expect(router.state.location.pathname).toBe('/library/decks/9');
    expect(router.state.location.state).not.toHaveProperty('savedCopy');
    expect(sheet.getByText('Cell Biology midterms is in your Library')).toBeDefined();
    expect(sheet.getByText('Tuesday · 14 days left')).toBeDefined();

    fireEvent.click(sheet.getByRole('button', { name: 'Add exam' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: '48 cards saved' })).toBeNull());
    expect(screen.getByText('Exam added.')).toBeDefined();
    const [[, request]] = sentTo('/api/v1/me/exams/', 'PUT');
    expect(requestBodyJson(request)).toEqual({
      name: 'Cell Biology midterms',
      date: '2027-01-12',
      type: 'EXAM',
      covers: ['deck-9'],
      dateFromLink: true,
    });
  });

  it('opens the sheet once the deck has been drawn, so a first visit sees it slide in', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
    openLink();
    fireEvent.click(await screen.findByRole('button', { name: 'Save a copy' }));
    const question = await screen.findByText('Is this your exam too?');
    const sheet = question.closest('dialog')!;
    expect(screen.getByRole('heading', { name: 'Cell Biology midterms' })).toBeDefined();
    expect(sheet.open).toBe(false);

    await waitFor(() => {
      act(() => frames.splice(0).forEach((frame) => frame(0)));
      expect(sheet.open).toBe(true);
    });
  });

  it('keeps the sheet open when the exam could not be added', async () => {
    openLink({ examAnswer: () => jsonResponse(500) });
    await pressSave();
    fireEvent.click(await screen.findByRole('button', { name: 'Add exam' }));

    expect((await screen.findByRole('alert')).textContent).toContain('We couldn’t confirm the save.');
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '48 cards saved' })).toBeNull());
  });

  it('only confirms the save when the link has no date', async () => {
    openLink({ shown: { ...deck, nextTest: null } });
    await pressSave();

    expect(await screen.findByText('48 cards saved.')).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('can be saved again after a lost answer', async () => {
    const { savesSent } = openLink({ saves: [new TypeError('offline'), jsonResponse(201, copiedDeck)] });
    await pressSave();

    expect((await screen.findByRole('alert')).textContent).toContain('You won’t get two copies.');
    await pressSave();
    expect(await screen.findByRole('dialog', { name: '48 cards saved' })).toBeDefined();
    expect(savesSent()).toBe(2);
  });

  it.each([
    [409, { reason: 'CARD_LIMIT' }, 'Your Library is too full for this deck.'],
    [409, { reason: 'DECK_LIMIT' }, 'A deleted deck makes room after 24 hours.'],
    [409, { reason: 'CARD_LIMIT', retryAfterSeconds: 7200 }, 'Try again in 2 hours.'],
    [404, { reason: 'NOT_FOUND' }, 'This link was turned off'],
  ])('says why a deck was refused: %s %o', async (status, refusal, message) => {
    openLink({ saves: [jsonResponse(status, refusal)] });
    await pressSave();

    expect((await screen.findByRole('alert')).textContent).toContain(message);
  });

  it('starts no trial while the deck is being saved', async () => {
    let finishSave: (answer: Response) => void = () => {};
    openLink({ saves: [new Promise<Response>((resolve) => (finishSave = resolve))] });
    await pressSave();

    await screen.findByRole('button', { name: 'Saving…' });
    const tryCards = screen.getByRole('button', { name: 'Try 5 cards' });
    fireEvent.click(tryCards);
    expect(tryCards.getAttribute('aria-disabled')).toBe('true');
    expect(screen.queryByRole('heading', { name: 'Question 1?' })).toBeNull();

    finishSave(jsonResponse(201, copiedDeck));
    expect(await screen.findByRole('dialog', { name: '48 cards saved' })).toBeDefined();
  });

  it('opens the copy a student already saved, before any card was tried', async () => {
    sessionStorage.clear();
    openLink({ visit: { deckId: null, copyId: '9' } });

    const open = await screen.findByRole('link', { name: 'Open in Library' });
    expect(open.getAttribute('href')).toBe('/library/decks/9');
    expect(screen.queryByRole('button', { name: 'Save a copy' })).toBeNull();
  });

  it('saves without another press after signing in from Save a copy', async () => {
    const first = openLink({ signedIn: false });
    fireEvent.click(await screen.findByRole('link', { name: 'Save a copy' }));
    first.unmount();

    const { savesSent } = openLink();

    expect(await screen.findByRole('dialog', { name: '48 cards saved' })).toBeDefined();
    expect(savesSent()).toBe(1);
  });

  it('opens the copy that a student already has when they sign in to save it', async () => {
    const first = openLink({ signedIn: false });
    fireEvent.click(await screen.findByRole('link', { name: 'Save a copy' }));
    first.unmount();

    const { router, savesSent } = openLink({ visit: { deckId: null, copyId: '9' } });

    await waitFor(() => expect(router.state.location.pathname).toBe('/library/decks/9'));
    expect(savesSent()).toBe(0);
  });

  it('says on the paused page that the deck can be saved later', async () => {
    openLink({ signedIn: false, signupPaused: true });
    fireEvent.click(await screen.findByRole('link', { name: 'Save a copy' }));

    expect(await screen.findByText(/^Your classmate’s link keeps working/)).toBeDefined();
  });

  it('forgets the press when the student comes back without signing in', async () => {
    const first = openLink({ signedIn: false });
    fireEvent.click(await screen.findByRole('link', { name: 'Save a copy' }));
    first.unmount();
    const second = openLink({ signedIn: false });
    await screen.findByRole('link', { name: 'Save a copy' });
    second.unmount();

    const { savesSent } = openLink();
    await screen.findByRole('button', { name: 'Save a copy' });

    expect(savesSent()).toBe(0);
  });

  it('holds the place of a short deck’s button while the visitor is unknown', async () => {
    openLink({ shown: { ...deck, cardCount: 3, cards: [] }, visit: new Promise<never>(() => {}) });

    const button = await screen.findByRole('button', { name: 'Save a copy' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
  });

  it('never saves only because a signed-in student opened a link', async () => {
    const { savesSent } = openLink();
    await screen.findByRole('button', { name: 'Save a copy' });

    expect(savesSent()).toBe(0);
  });

  it('sends a student whose session ended to sign in, then back to the deck', async () => {
    const { session, router } = openLink({ saves: [jsonResponse(401)] });
    await screen.findByRole('button', { name: 'Save a copy' });
    session.signedIn = false;
    await pressSave();

    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(new URLSearchParams(router.state.location.search).get('returnTo')).toBe(LINK);
    expect(takeDeckToSave()).toBe(CODE);
  });

  it('offers sign-in after the five cards while new accounts are paused', async () => {
    openLink({ signedIn: false, signupPaused: true });
    await finishTrial();

    expect(await screen.findByRole('heading', { name: 'New accounts are paused for now' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toContain(encodeURIComponent(LINK));
    expect(screen.queryByRole('link', { name: 'Save a copy' })).toBeNull();
  });

  describe('while the student reads', () => {
    beforeEach(() => {
      vi.stubGlobal('matchMedia', () => ({
        matches: false,
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
      vi.stubGlobal('CSS', { supports: () => false });
      const animation = () => ({ finished: new Promise(() => {}), cancel() {}, finish() {}, pause() {} });
      Object.assign(Element.prototype, { animate: animation, getAnimations: () => [] });
    });

    afterEach(() => {
      Reflect.deleteProperty(Element.prototype, 'animate');
      Reflect.deleteProperty(Element.prototype, 'getAnimations');
    });

    const drawn = (name: string) => document.querySelector(`[data-drawing="${name}"]`);
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    it('draws no exam sheet for the owner, or without a test on the link', async () => {
      openLink({ visit: { deckId: '4', copyId: null } });
      await screen.findByRole('link', { name: 'Open deck' });
      await pause(2300);
      expect(drawn('exam sheet')).toBeNull();
      cleanup();

      openLink({ shown: { ...deck, nextTest: null } });
      await screen.findByRole('button', { name: 'Save a copy' });
      await pause(2300);
      expect(drawn('exam sheet')).toBeNull();
    });

    it('draws the exam sheet on the cover, then the result before the last card, and counts nothing', async () => {
      openLink({ signedIn: false });
      const tryCards = await screen.findByRole('button', { name: 'Try 5 cards' });
      await waitFor(() => expect(drawn('exam sheet')?.textContent).toContain('Is this your exam too?'), {
        timeout: 4000,
      });
      expect(document.querySelector('dialog')).toBeNull();

      fireEvent.click(tryCards);
      await waitFor(() => expect(drawn('result')?.textContent).toContain('You practiced 5 cards.'), { timeout: 4000 });
      await waitFor(() => expect(drawn('result light')?.querySelector('.card-light')).not.toBeNull(), {
        timeout: 4000,
      });
      expect(screen.getByRole('heading', { name: 'Question 1?' })).toBeDefined();
      expect(screen.queryByRole('heading', { name: 'You practiced 5 cards.' })).toBeNull();
      const counts = vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/v1/step-counts');
      expect(counts.map(([, init]) => init?.body)).toEqual([]);
    });
  });
});
