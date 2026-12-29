import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deckKeys, libraryKeys, reviewKeys } from '../../../shared/cache/queryKeys';
import { jsonResponse, renderApp, requestBodyJson } from '../../../test/renderApp';
import type { Exam, ExamChoice, ExamOverview } from '../application/exams';
import { rememberExamCard } from './examCardMemory';

const TODAY = '2026-12-16';

function exam(name: string, daysLeft: number, covers: string[], more: Partial<Exam> = {}): Exam {
  const date = new Date(Date.parse(TODAY) + daysLeft * 86_400_000).toISOString().slice(0, 10);
  const result = { feel: 'WELL', score: null, total: null, scoreKind: null, savedOn: '2026-12-15', studyDays: null };
  return {
    id: name,
    name,
    date,
    type: 'EXAM',
    daysLeft,
    covers,
    result: daysLeft < 0 ? (result as Exam['result']) : null,
    askAfter: null,
    pauseAnswered: false,
    ...more,
  };
}

const deck = (id: string, title: string): ExamChoice => ({
  id,
  title,
  savedReviewer: id.startsWith('set-'),
  paused: false,
  hasCards: true,
});
const biology = deck('deck-1', 'Cell Biology');
const genetics = deck('deck-2', 'Genetics');
const reviewer = deck('set-3', 'Biology Reviewer');
const finals = exam('Finals', 20, ['deck-9']);
const midterm = exam('Midterm', -1, ['deck-1', 'deck-2', 'set-3']);

function server(exams: Exam[], choices: ExamChoice[]) {
  const state = {
    exams,
    choices: [...choices, ...(exams.length > 0 ? [deck('deck-9', 'Chemistry')] : [])],
    queue: {
      cards: 9,
      topics: [
        { id: 'deck-1', title: 'Cell Biology', dueCards: 8 },
        { id: 'set-3', title: 'Biology Reviewer', dueCards: 1 },
      ],
      studyDays: [] as { date: string; studied: boolean }[],
    },
    readExams: async () => jsonResponse(200, overview()),
    refuse: undefined as (() => Response | Promise<Response>) | undefined,
    losesAnswer: false,
    pauses: [] as unknown[],
    queueReads: 0,
  };
  const overview = (): ExamOverview => {
    const nearest = state.exams.find(({ daysLeft }) => daysLeft >= 0);
    return {
      today: TODAY,
      latestDate: '2027-12-16',
      exams: state.exams,
      choices: state.choices,
      nearest: nearest ? { date: nearest.date, newCards: null, studyDone: null } : null,
      nextStartDay: null,
    };
  };
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    if (path === '/api/v1/me/exams') return state.readExams();
    if (path.endsWith('/result')) {
      const result = { score: null, total: null, scoreKind: null, savedOn: TODAY, studyDays: null };
      const saved = { ...result, ...(requestBodyJson(init) as object) } as Exam['result'];
      const id = path.split('/').at(-2);
      state.exams = state.exams.map((past) => (past.id === id ? { ...past, result: saved } : past));
      return jsonResponse(200, overview());
    }
    if (path.endsWith('/paused-decks')) {
      const { decks } = requestBodyJson(init) as { decks: string[] };
      state.pauses.push(decks);
      const refusal = await state.refuse?.();
      if (refusal) return refusal;
      const id = path.split('/').at(-2);
      state.exams = state.exams.map((saved) => (saved.id === id ? { ...saved, pauseAnswered: true } : saved));
      state.choices = state.choices.map((choice) => ({
        ...choice,
        paused: choice.paused || decks.includes(choice.id),
      }));
      return state.losesAnswer ? jsonResponse(500) : jsonResponse(200, overview());
    }
    if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
    if (path === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
    if (path === '/api/v1/auth/csrf')
      return jsonResponse(200, { token: 'form-token', headerName: 'X-XSRF-TOKEN', username: 'learner' });
    if (path.startsWith('/api/v1/cards/due')) {
      state.queueReads += 1;
      const { cards, topics, studyDays } = state.queue;
      const counts = { totalCards: cards, availableCards: cards, dueCards: cards, newCards: 0 };
      return jsonResponse(200, { ...counts, nextReviewDate: null, cards: [], topics, studyDays });
    }
    return jsonResponse(404);
  });
  return state;
}

const heading = (name: string) => screen.findByRole('heading', { name });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
/** Escape, or Back on Android. */
const dismiss = () => fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
const pauseSheet = async () => within(await screen.findByRole('dialog', { name: 'Pause decks' }));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-16T01:00:00Z') });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the pause question on Today', () => {
  it('keeps every deck with one tap and does not ask again', async () => {
    const api = server([midterm, finals], [biology, genetics, reviewer]);
    renderApp('/today');
    await heading('Pause decks from Midterm?');
    expect(screen.getByText('3 decks have 9 cards due today')).toBeDefined();
    const reads = api.queueReads;

    click('Keep all');
    expect(await screen.findByText('All 3 decks stay in Today.')).toBeDefined();
    expect(screen.getByText('You can pause them from Quizzes and exams.')).toBeDefined();
    expect(api.pauses).toEqual([[]]);
    expect(screen.queryByText('Pause decks from Midterm?')).toBeNull();
    expect(api.queueReads).toBe(reads);
  });

  it('pauses the chosen decks, then reads Today and Library again', async () => {
    const api = server([midterm, finals], [biology, genetics, reviewer]);
    const { queryClient } = renderApp('/today');
    await heading('Pause decks from Midterm?');
    const saved = [deckKeys.list('learner'), libraryKeys.page('learner'), libraryKeys.detail('learner', '3')];
    for (const key of saved) queryClient.setQueryData(key, {});
    const reads = api.queueReads;

    click('Choose decks');
    const sheet = await pauseSheet();
    const pause = sheet.getByRole('button', { name: 'Pause decks' });
    expect(pause.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(pause);
    expect(api.pauses).toEqual([]);
    expect(sheet.getByLabelText(/^Genetics/).closest('label')?.textContent).toContain('Nothing due today');
    expect(sheet.getByText('Saved reviewer · 1 due today')).toBeDefined();

    fireEvent.click(sheet.getByLabelText('Select all 3 decks'));
    fireEvent.click(sheet.getByLabelText(/^Genetics/));
    fireEvent.click(sheet.getByRole('button', { name: 'Pause 2 decks' }));
    expect(await screen.findByText('2 decks paused.')).toBeDefined();
    expect(api.pauses).toEqual([['set-3', 'deck-1']]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(api.queueReads).toBeGreaterThan(reads));
    for (const key of saved) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it('pauses the only deck directly', async () => {
    const api = server([exam('Midterm', -1, ['deck-1']), finals], [biology]);
    renderApp('/today');
    await heading('Pause Cell Biology?');
    expect(screen.getByText('From Midterm · 8 cards due today')).toBeDefined();
    click('Pause it');
    expect(await screen.findByText('Cell Biology paused.')).toBeDefined();
    expect(api.pauses).toEqual([['deck-1']]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('names the exam of an only deck, also under the reply to that exam’s answer', async () => {
    const older = exam('Prelims', -2, ['deck-1']);
    server([older, exam('Midterm', -1, ['deck-2'], { result: null }), finals], [biology, genetics]);
    renderApp('/today');
    await heading('Did you take Midterm?');
    click('Yes');
    fireEvent.click(await screen.findByRole('button', { name: 'Well' }));
    const question = within(await screen.findByRole('region', { name: 'Pause Genetics?' }));
    expect(question.getByText('From Midterm · No cards due today')).toBeDefined();

    click('Keep it');
    await heading('Pause Cell Biology?');
    expect(screen.getByText('From Prelims · 8 cards due today')).toBeDefined();
  });

  it('ignores the second half of a double click when another exam’s question takes its place', async () => {
    const older = exam('Prelims', -2, ['deck-1']);
    const api = server([older, exam('Midterm', -1, ['deck-2']), finals], [biology, genetics]);
    renderApp('/today');
    await heading('Pause Cell Biology?');
    const pressPause = (clicksInARow: number) => {
      const target = screen.getByRole('button', { name: 'Pause it' });
      fireEvent.pointerDown(target, { pointerType: 'mouse' });
      fireEvent.click(target, { detail: clicksInARow });
    };
    pressPause(1);
    await heading('Pause Genetics?');
    pressPause(2);
    await act(async () => vi.advanceTimersByTime(100));
    expect(api.pauses).toEqual([['deck-1']]);
    pressPause(1);
    expect(await screen.findByText('Genetics paused.')).toBeDefined();
  });

  it('keeps the chosen decks after a failed pause', async () => {
    const api = server([midterm, finals], [biology, genetics, reviewer]);
    api.refuse = () => jsonResponse(500);
    renderApp('/today');
    await heading('Pause decks from Midterm?');
    click('Choose decks');
    const sheet = await pauseSheet();
    fireEvent.click(sheet.getByLabelText(/^Cell Biology/));
    fireEvent.click(sheet.getByRole('button', { name: 'Pause 1 deck' }));
    expect((await sheet.findByRole('alert')).textContent).toBe(
      'Your decks couldn’t be paused. Check your connection and try again.',
    );

    api.refuse = undefined;
    fireEvent.click(sheet.getByRole('button', { name: 'Pause 1 deck' }));
    expect(await screen.findByText('Cell Biology paused.')).toBeDefined();
  });

  it('keeps the sheet and the choice still until the pause has an answer', async () => {
    const api = server([midterm, finals], [biology, genetics]);
    let answer: (response: Response) => void = () => {};
    api.refuse = () => new Promise((resolve) => (answer = resolve));
    renderApp('/today');
    await heading('Pause decks from Midterm?');
    click('Choose decks');
    const sheet = await pauseSheet();
    fireEvent.click(sheet.getByLabelText(/^Cell Biology/));
    fireEvent.click(sheet.getByRole('button', { name: 'Pause 1 deck' }));
    const saving = await sheet.findByRole('button', { name: 'Pausing…' });

    fireEvent.click(saving);
    fireEvent.click(sheet.getByLabelText(/^Genetics/));
    dismiss();
    expect(sheet.getByLabelText<HTMLInputElement>(/^Genetics/).checked).toBe(false);
    answer(jsonResponse(409, { reason: 'DECK_UNAVAILABLE' }));
    expect((await sheet.findByRole('alert')).textContent).toBe(
      'A deck you chose is no longer in your Library, so nothing was paused. Check the decks and try again.',
    );
    expect(api.pauses).toEqual([['deck-1']]);
  });

  it('reports a pause whose answer was lost as done', async () => {
    const api = server([midterm, finals], [biology, genetics]);
    api.losesAnswer = true;
    renderApp('/today');
    await heading('Pause decks from Midterm?');
    click('Choose decks');
    const sheet = await pauseSheet();
    fireEvent.click(sheet.getByLabelText(/^Cell Biology/));
    fireEvent.click(sheet.getByRole('button', { name: 'Pause 1 deck' }));
    expect(await screen.findByText('Cell Biology paused.')).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('takes one answer while Keep all is saving', async () => {
    const api = server([midterm, finals], [biology, genetics]);
    let answer: (response: Response) => void = () => {};
    api.refuse = () => new Promise((resolve) => (answer = resolve));
    renderApp('/today');
    await heading('Pause decks from Midterm?');
    click('Keep all');
    await waitFor(() => expect(api.pauses).toHaveLength(1));
    click('Keep all');
    await act(async () => answer(jsonResponse(500)));
    await screen.findByRole('alert');
    expect(api.pauses).toEqual([[]]);
  });

  it('says so under the question when keeping every deck fails', async () => {
    const api = server([midterm, finals], [biology, genetics]);
    api.refuse = () => jsonResponse(500);
    renderApp('/today');
    await heading('Pause decks from Midterm?');
    click('Keep all');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'We couldn’t confirm the save. Check your connection and try again.',
    );
    expect(screen.getByRole('heading', { name: 'Pause decks from Midterm?' })).toBeDefined();
  });

  it('shows with no test ahead, and moves focus to the path once answered', async () => {
    server([midterm], [biology, genetics]);
    renderApp('/today');
    await heading('Pause decks from Midterm?');
    click('Keep all');
    await screen.findByText('Both decks stay in Today.');
    await act(async () => {});
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Quizzes and exams/ }));
    expect(screen.queryByRole('region', { name: 'Quizzes and exams' })).toBeNull();
  });
});

describe('Today with no active cards', () => {
  const emptyQueue = { cards: 0, topics: [], studyDays: [] };

  it('says the cards are paused and opens Library, instead of asking for a first deck', async () => {
    const api = server([], [{ ...biology, paused: true }]);
    api.queue = emptyQueue;
    renderApp('/today');
    await heading('Your cards are paused');
    expect(screen.getByRole('link', { name: 'Open Library' }).getAttribute('href')).toBe('/library');
    expect(screen.queryByRole('link', { name: 'Create a deck' })).toBeNull();
  });

  it('asks for a first deck when there is none', async () => {
    const api = server([], []);
    api.queue = emptyQueue;
    renderApp('/today');
    await heading('No cards to review yet');
    expect(screen.getByRole('list', { name: 'How a deck starts' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Create a deck' }).getAttribute('href')).toBe('/library/decks/new');
  });

  it.each([false, true])('opens the only deck to add its first cards when paused is %s', async (paused) => {
    const api = server([], [{ ...biology, paused, hasCards: false }]);
    api.queue = emptyQueue;
    renderApp('/today');
    await heading('Your deck is empty');
    expect(screen.getByText('Cell Biology')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Add cards' }).getAttribute('href')).toBe('/library/decks/1');
    expect(screen.queryByRole('link', { name: 'Create a deck' })).toBeNull();
  });

  it.each([
    ['several decks are', [biology, genetics]],
    ['the only saved reviewer is', [reviewer]],
  ])('opens Library when %s empty', async (_which, choices) => {
    const api = server(
      [],
      choices.map((choice) => ({ ...choice, hasCards: false })),
    );
    api.queue = emptyQueue;
    renderApp('/today');
    await heading('No cards to review yet');
    expect(screen.getByRole('link', { name: 'Open Library' }).getAttribute('href')).toBe('/library');
    expect(screen.queryByRole('link', { name: 'Create a deck' })).toBeNull();
  });

  it('keeps one loading message until it knows which one is true', async () => {
    const api = server([], [{ ...biology, paused: true }]);
    api.queue = { ...emptyQueue, studyDays: [{ date: TODAY, studied: true }] };
    const read = api.readExams;
    let answer = () => {};
    const ready = new Promise<void>((resolve) => (answer = resolve));
    api.readExams = async () => {
      await ready;
      return read();
    };
    renderApp('/today');
    await waitFor(() => expect(api.queueReads).toBe(1));
    const loading = await screen.findByText('Loading your review…');
    await act(async () => vi.advanceTimersByTime(1_000));
    expect(screen.getByText('Loading your review…')).toBe(loading);
    expect(screen.queryByText('No cards to review yet')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Study days and next exam' })).toBeNull();
    answer();
    await heading('Your cards are paused');
    expect(screen.getByRole('region', { name: 'Study days and next exam' })).toBeDefined();
  });

  it.each([
    ['tall', 'no card', false],
    ['short', 'a card', true],
  ])('holds a %s picture’s place while loading when %s stood below last time', async (_height, _card, shown) => {
    rememberExamCard('learner', shown);
    const api = server([], []);
    api.queue = emptyQueue;
    api.readExams = () => new Promise(() => {});
    renderApp('/today');
    const loading = await screen.findByText('Loading your review…');
    const holdsTallPicture = loading.closest('.loading-placeholder')?.classList.contains('today-room-below');
    expect(holdsTallPicture).toBe(!shown);
  });

  it('opens Library, without naming a first deck, when the read of the decks fails', async () => {
    const api = server([], []);
    api.queue = emptyQueue;
    api.readExams = async () => jsonResponse(500);
    const { queryClient } = renderApp('/today');
    await heading('No cards to review yet');
    expect(screen.getByRole('link', { name: 'Open Library' })).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Create a deck' })).toBeNull();
    api.readExams = () => new Promise(() => {});
    void queryClient.invalidateQueries({ queryKey: reviewKeys.exams('learner') });
    await waitFor(() => expect(queryClient.getQueryState(reviewKeys.exams('learner'))?.fetchStatus).toBe('fetching'));
    await act(async () => vi.advanceTimersByTime(1_000));
    expect(screen.getByRole('heading', { name: 'No cards to review yet' })).toBeDefined();
  });
});

describe('a past exam in the list', () => {
  async function openMidterm() {
    fireEvent.click(await screen.findByRole('button', { name: /^Quizzes and exams|Finals/ }));
    const list = within(await screen.findByRole('dialog', { name: 'Quizzes and exams' }));
    fireEvent.click(list.getByRole('button', { name: /^Past/ }));
    fireEvent.click(list.getByRole('button', { name: /^Midterm/ }));
    return within(await screen.findByRole('dialog', { name: 'Midterm' }));
  }

  it('still pauses decks after Today stops asking, and Close returns to its sheet', async () => {
    const old = exam('Midterm', -20, ['deck-1', 'deck-2', 'deck-9'], { pauseAnswered: true });
    const api = server([old, finals], [biology, genetics]);
    renderApp('/today');
    const sheet = await openMidterm();
    expect(screen.queryByText('Pause decks from Midterm?')).toBeNull();
    fireEvent.click(sheet.getByRole('button', { name: /^Pause decks.*2 are still active/ }));

    const decks = await pauseSheet();
    expect(decks.getByText('Chemistry stays in Today for Finals.')).toBeDefined();
    fireEvent.click(decks.getByRole('button', { name: 'Close' }));
    const back = within(await screen.findByRole('dialog', { name: 'Midterm' }));
    const row = back.getByRole('button', { name: /^Pause decks/ });
    expect(document.activeElement).toBe(row);

    fireEvent.click(row);
    const again = await pauseSheet();
    fireEvent.click(again.getByLabelText('Select all 2 decks'));
    fireEvent.click(again.getByRole('button', { name: 'Pause 2 decks' }));
    expect(await screen.findByText('2 decks paused.')).toBeDefined();
    expect(api.pauses).toEqual([['deck-1', 'deck-2']]);
  });

  it('pauses its only deck without a sheet, and stays open until the pause has an answer', async () => {
    const old = exam('Midterm', -20, ['deck-1'], { pauseAnswered: true });
    const api = server([old, finals], [biology]);
    let answer: (response: Response) => void = () => {};
    api.refuse = () => new Promise((resolve) => (answer = resolve));
    renderApp('/today');
    const sheet = await openMidterm();
    fireEvent.click(sheet.getByRole('button', { name: /^Pause Cell Biology/ }));
    await waitFor(() => expect(api.pauses).toHaveLength(1));
    dismiss();
    fireEvent.click(sheet.getByRole('button', { name: /^Pause Cell Biology/ }));
    answer(jsonResponse(500));
    expect((await sheet.findByRole('alert')).textContent).toBe(
      'Your deck couldn’t be paused. Check your connection and try again.',
    );
    expect(api.pauses).toHaveLength(1);

    api.refuse = undefined;
    fireEvent.click(sheet.getByRole('button', { name: /^Pause Cell Biology/ }));
    expect(await screen.findByText('Cell Biology paused.')).toBeDefined();
  });

  it.each([
    ['a quiz', exam('Midterm', -1, ['deck-1'], { type: 'QUIZ' }), biology],
    ['an exam whose decks are all paused', exam('Midterm', -1, ['deck-1']), { ...biology, paused: true }],
    ['a server from before pausing', exam('Midterm', -1, ['deck-1'], { pauseAnswered: undefined }), biology],
  ])('has no pause row for %s', async (_, saved, choice) => {
    server([saved, finals], [choice]);
    renderApp('/today');
    const sheet = await openMidterm();
    expect(sheet.getByRole('button', { name: /^Edit/ })).toBeDefined();
    expect(sheet.queryByRole('button', { name: /^Pause/ })).toBeNull();
  });
});
