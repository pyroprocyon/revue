import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, renderApp, requestBodyJson } from '../../../test/renderApp';
import { examCardWasShown } from './examCardMemory';
import type { ExamAces } from '../application/examAces';
import type { Exam, ExamOverview, ExamResult } from '../application/exams';

const TODAY = '2026-12-16';
const dateOf = (daysLeft: number) => new Date(Date.parse(TODAY) + daysLeft * 86_400_000).toISOString().slice(0, 10);

function exam(name: string, daysLeft: number, more: Partial<Exam> = {}): Exam {
  const date = dateOf(daysLeft);
  return { id: name, name, date, type: 'EXAM', daysLeft, covers: ['deck-1'], result: null, askAfter: null, ...more };
}

const answered = (more: Partial<ExamResult> = {}): ExamResult => ({
  feel: 'WELL',
  score: null,
  total: null,
  scoreKind: null,
  savedOn: '2026-12-14',
  studyDays: null,
  ...more,
});
const scored = { score: 42, total: 50, scoreKind: 'POINTS' } as const;
const biology = exam('Biology midterm', -1);
const english = exam('English midterm', -1);
const science = exam('Science exam', 1);

const noKeepers: ExamAces = { decks: [], dueBeforeExam: false, studyDone: { cards: 0, days: 0 } };

function countedAcrossTwoDecks(cards: number, keepers: number, aces: number): ExamAces {
  const first = { id: 'deck-1', cards: cards - 1, keepers: keepers - 1, aces };
  return { decks: [first, { id: 'deck-2', cards: 1, keepers: 1, aces: 0 }], dueBeforeExam: false, studyDone: null };
}

type Write = { path: string; method?: string; body?: unknown };

function server(saved: Exam[]) {
  const state = {
    exams: saved,
    cards: 8,
    refuse: undefined as ((write: Write) => Response | undefined | Promise<Response | undefined>) | undefined,
    writes: [] as Write[],
    queueReads: 0,
    examReads: 0,
    answeredExamReads: Infinity,
    readQueue: undefined as Promise<unknown> | undefined,
    readAces: (): Response | Promise<Response> => jsonResponse(200, noKeepers),
  };
  const overview = (): ExamOverview => {
    const nearest = state.exams.find(({ daysLeft }) => daysLeft >= 0);
    return {
      today: TODAY,
      latestDate: '2027-12-16',
      exams: state.exams,
      choices: [{ id: 'deck-1', title: 'Cell Biology', savedReviewer: false, paused: false, hasCards: true }],
      nearest: nearest ? { date: nearest.date, newCards: null, studyDone: null } : null,
      nextStartDay: null,
    };
  };

  function apply({ path, method, body }: Write) {
    const [id, action] = decodeURIComponent(path.slice('/api/v1/me/exams/'.length)).split('/');
    state.exams = state.exams.map((saved) => {
      if (saved.id !== id) return saved;
      if (action === 'ask-later') return { ...saved, askAfter: saved.result ? dateOf(2) : dateOf(saved.daysLeft + 8) };
      if (action === 'result' && method === 'DELETE')
        return { ...saved, result: null, askAfter: dateOf(saved.daysLeft + 8) };
      if (action === 'result') {
        const result = { ...answered(), ...saved.result, savedOn: TODAY, studyDays: 18, ...(body as object) };
        return { ...saved, result, askAfter: saved.result ? saved.askAfter : null };
      }
      const draft = body as Pick<Exam, 'name' | 'date'>;
      const daysLeft = (Date.parse(draft.date) - Date.parse(TODAY)) / 86_400_000;
      return { ...saved, ...draft, daysLeft };
    });
  }

  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    if (path === '/api/v1/me/exams') {
      state.examReads += 1;
      if (state.examReads > state.answeredExamReads) return new Promise(() => {});
      return jsonResponse(200, overview());
    }
    if (path.endsWith('/aces')) return state.readAces();
    if (path.startsWith('/api/v1/me/exams/')) {
      const write = { path, method: init?.method, body: init?.body ? requestBodyJson(init) : undefined };
      state.writes.push(write);
      const refusal = await state.refuse?.(write);
      if (refusal) return refusal;
      apply(write);
      return jsonResponse(200, overview());
    }
    if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
    if (path === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
    if (path === '/api/v1/auth/csrf')
      return jsonResponse(200, { token: 'form-token', headerName: 'X-XSRF-TOKEN', username: 'learner' });
    if (path.startsWith('/api/v1/cards/due')) {
      state.queueReads += 1;
      await state.readQueue;
      return jsonResponse(200, {
        totalCards: state.cards,
        availableCards: state.cards,
        dueCards: state.cards,
        newCards: 0,
        nextReviewDate: null,
        cards: [],
        topics: state.cards > 0 ? [{ id: 'deck-1', title: 'Cell Biology', dueCards: state.cards }] : [],
      });
    }
    return jsonResponse(404);
  });
  return state;
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const heading = (name: string) => screen.findByRole('heading', { name });
const answers = () => screen.getAllByRole('button', { pressed: false });

async function tap(name: string) {
  const target = await screen.findByRole('button', { name });
  target.focus();
  fireEvent.click(target);
  return target;
}

/** A mouse click. Testing Library's own click counts as a keyboard press. */
function press(name: string, clicksInARow = 1) {
  const target = button(name);
  fireEvent.pointerDown(target, { pointerType: 'mouse' });
  fireEvent.click(target, { detail: clicksInARow });
}

async function refresh() {
  vi.setSystemTime(Date.now() + 3_600_000);
  await act(async () => window.dispatchEvent(new Event('visibilitychange')));
}

async function sayYes() {
  await tap('Yes');
  return heading('How did Biology midterm go?');
}

async function openPast(name: string) {
  fireEvent.click(await screen.findByRole('button', { name: /^(Quizzes and exams|Science exam)/ }));
  const list = within(await screen.findByRole('dialog', { name: 'Quizzes and exams' }));
  fireEvent.click(list.getByRole('button', { name: new RegExp(`^${name}`) }));
  return within(await screen.findByRole('dialog', { name }));
}

const lostAnswer = () => {
  throw new TypeError('Failed to fetch');
};
const refusal = (status: number, reason: string) => () => jsonResponse(status, { reason });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-16T01:00:00Z') });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the question on Today', () => {
  it('asks above the countdown, and saves one tap with the reply, without reading the queue again', async () => {
    const api = server([biology, science]);
    renderApp('/today');
    expect((await heading('Did you take Biology midterm?')).nextSibling?.textContent).toBe('Tue, Dec 15');
    expect(screen.getByRole('button', { name: /^Tomorrow/ })).toBeDefined();

    const question = await sayYes();
    expect(document.activeElement).toBe(question);
    expect(screen.getByText('Good or bad, your answer helps us.')).toBeDefined();
    expect(api.writes).toEqual([]);
    const before = api.queueReads;
    const well = await tap('Well');
    expect(well.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText(/Nice work/)).toBeNull();

    const reply = await heading('Nice work.');
    expect(reply.nextSibling?.textContent).toBe('You studied for it on 18 days.');
    expect(screen.getByText('Any score helps, high or low.')).toBeDefined();
    expect(screen.queryByRole('button', { pressed: true })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(reply));
    expect(button('Add your score')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Hide this question' })).toBeNull();
    expect(api.writes).toEqual([
      { path: '/api/v1/me/exams/Biology%20midterm/result', method: 'PUT', body: { feel: 'WELL' } },
    ]);
    expect(api.queueReads).toBe(before);
  });

  it.each([
    ['Badly', 18, 'Thank you for telling us.', 'We’re with you for the next one.'],
    ['Not well', 0, 'Thank you for telling us.', 'We’re with you for the next one.'],
    ['Well', 0, 'Nice work.', undefined],
    ['Very well', 1, 'Nice work.', 'You studied for it on 1 day.'],
  ])('replies to %s after %i study days', async (label, studyDays, title, detail) => {
    const api = server([biology]);
    api.refuse = ({ body }) => {
      const result = answered({ ...(body as object), savedOn: TODAY, studyDays });
      api.exams = [{ ...biology, result }];
      return jsonResponse(500);
    };
    renderApp('/today');
    await sayYes();
    await tap(label);
    const reply = await heading(title);
    expect(reply.nextSibling?.textContent).toBe(detail);
    expect(reply.closest('section')?.textContent).not.toContain(label);
  });

  it('ignores the second half of a double click on Yes and on an answer that moved when it was saved', async () => {
    const api = server([biology]);
    renderApp('/today');
    await screen.findByRole('button', { name: 'Yes' });
    press('Yes');
    press('Not well', 2);
    press('Badly');
    await screen.findByText(/Thank you for telling us/);
    press('Change answer', 2);
    expect(screen.queryByRole('button', { name: 'Badly' })).toBeNull();
    press('Change answer');
    press('Well', 2);
    press('Very well');
    await screen.findByText(/Nice work/);
    expect(api.writes.map(({ body }) => body)).toEqual([{ feel: 'BADLY' }, { feel: 'VERY_WELL' }]);
  });

  it('shows the choices again to change an answer, and choosing the same one keeps it', async () => {
    const api = server([biology]);
    renderApp('/today');
    await sayYes();
    await tap('Badly');
    await heading('Thank you for telling us.');
    await tap('Change answer');
    const question = await heading('How did Biology midterm go?');
    await waitFor(() => expect(document.activeElement).toBe(question));
    expect(answers()).toHaveLength(3);
    expect(screen.queryByText('Any score helps, high or low.')).toBeNull();
    await tap('Badly');
    const reply = await heading('Thank you for telling us.');
    await waitFor(() => expect(document.activeElement).toBe(reply));
    expect(api.writes).toHaveLength(1);
  });

  it('keeps the picture’s height during a visit, and makes room for the question on the next one', async () => {
    const picture = () => screen.getByRole('region', { name: 'Study days and next exam' });
    server([biology]);
    const firstVisit = renderApp('/today');
    await screen.findByRole('button', { name: 'Yes' });
    expect(picture().classList).toContain('today-room-below');
    firstVisit.unmount();

    renderApp('/today');
    await screen.findByRole('button', { name: 'Yes' });
    expect(picture().classList).not.toContain('today-room-below');
  });

  it.each([
    ['nothing else to ask', [biology], false],
    ['another test to ask about', [biology, english], true],
  ])('expects a card on the next visit after an answer only with %s', async (_, exams, expected) => {
    server(exams);
    renderApp('/today');
    await sayYes();
    await tap('Badly');
    await heading('Thank you for telling us.');
    await waitFor(() => expect(examCardWasShown('learner')).toBe(expected));
  });

  it('is gone when the learner comes back to Today', async () => {
    server([biology]);
    const { unmount } = renderApp('/today');
    await sayYes();
    await tap('Badly');
    await heading('Thank you for telling us.');
    unmount();
    renderApp('/today');
    await screen.findByRole('button', { name: /^Quizzes and exams/ });
    expect(screen.queryByText(/Thank you|Badly|Biology midterm/)).toBeNull();
  });

  it('ignores the second half of a double click on Hide when the review button takes its place', async () => {
    server([biology]);
    renderApp('/today');
    await screen.findByRole('button', { name: 'Hide this question' });
    press('Hide this question');
    await screen.findByText('Question hidden.');
    const review = screen.getByRole('link', { name: /Start/ });
    fireEvent.click(review, { detail: 2 });
    expect(screen.getByRole('link', { name: /Start/ })).toBe(review);
  });

  it('ignores the second half of a double click on Hide when the list row takes its place', async () => {
    server([biology]).cards = 0;
    renderApp('/today');
    await screen.findByRole('button', { name: 'Hide this question' });
    press('Hide this question');
    fireEvent.click(await screen.findByRole('button', { name: /^Quizzes and exams/ }), { detail: 2 });
    await act(async () => vi.advanceTimersByTime(100));
    expect(screen.queryByRole('dialog')).toBeNull();
    click(/^Quizzes and exams/);
    expect(await screen.findByRole('dialog', { name: 'Quizzes and exams' })).toBeDefined();
  });

  it('counts the test being answered until its answer is saved', async () => {
    const api = server([biology, english]);
    let save = () => {};
    api.refuse = async () => {
      await new Promise<void>((resolve) => (save = resolve));
      return undefined;
    };
    renderApp('/today');
    const question = await sayYes();
    await tap('Well');
    await waitFor(() => expect(api.writes).toHaveLength(1));
    expect(question.nextSibling?.textContent).toBe('Tue, Dec 15 · 2 tests to answer');
    save();
    await screen.findByText(/Nice work/);
    expect(button('Next: English midterm')).toBeDefined();
  });

  it('keeps the first exam until Next, then counts and asks about the others', async () => {
    server([biology, english, exam('Filipino midterm', -1)]);
    renderApp('/today');
    expect((await heading('Did you take Biology midterm?')).nextSibling?.textContent).toBe(
      'Tue, Dec 15 · 3 tests to answer',
    );
    await sayYes();
    await tap('Badly');
    const next = await screen.findByRole('button', { name: 'Next: English midterm' });

    fireEvent.click(next);
    const nextQuestion = await heading('Did you take English midterm?');
    expect(nextQuestion.nextSibling?.textContent).toBe('Tue, Dec 15 · 2 tests to answer');
    await waitFor(() => expect(document.activeElement).toBe(nextQuestion));
  });

  it('keeps the answers, the message and the focus after a first answer fails, and the next tap saves', async () => {
    const api = server([biology, english]);
    api.refuse = () => jsonResponse(500);
    renderApp('/today');
    await sayYes();
    const well = await tap('Well');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'We couldn’t confirm the save. Check your connection and try again.',
    );
    expect(answers()).toHaveLength(4);
    expect(document.activeElement).toBe(well);

    api.refuse = undefined;
    fireEvent.click(well);
    expect(await screen.findByText(/Nice work/)).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('drops the failure once a later read shows the answer was saved', async () => {
    const api = server([biology]);
    api.refuse = () => jsonResponse(500);
    renderApp('/today');
    await sayYes();
    await tap('Well');
    await screen.findByRole('alert');
    api.exams = [{ ...biology, result: answered({ savedOn: TODAY, studyDays: 2 }) }];
    await refresh();
    expect(await screen.findByText(/You studied for it on 2 days/)).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('returns to the saved answer when changing it fails', async () => {
    const api = server([biology]);
    renderApp('/today');
    await sayYes();
    await tap('Well');
    await screen.findByText(/Nice work/);
    let fail = () => {};
    api.refuse = () => new Promise((resolve) => (fail = () => resolve(jsonResponse(500))));
    await tap('Change answer');
    await tap('Badly');
    await waitFor(() => expect(button('Badly').getAttribute('aria-pressed')).toBe('true'));
    fail();
    await screen.findByRole('alert');
    expect(button('Well').getAttribute('aria-pressed')).toBe('true');
    expect(button('Badly').getAttribute('aria-pressed')).toBe('false');
    await tap('Well');
    expect(await heading('Nice work.')).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ignores a second tap while the first is being saved, and finishes a save whose answer was lost', async () => {
    const api = server([biology]);
    let lose = () => {};
    api.refuse = async () => {
      await new Promise<void>((resolve) => (lose = resolve));
      api.exams = [{ ...biology, result: answered({ savedOn: TODAY, studyDays: 2 }) }];
      return lostAnswer();
    };
    renderApp('/today');
    await sayYes();
    await tap('Well');
    await tap('Badly');
    click('Hide this question');
    await waitFor(() => expect(api.writes).toHaveLength(1));
    lose();
    expect(await screen.findByText(/You studied for it on 2 days/)).toBeDefined();
    expect(api.writes).toHaveLength(1);
  });

  it('lets a queue read that is already running finish after an answer', async () => {
    const api = server([biology]);
    renderApp('/today');
    await sayYes();
    let finish = () => {};
    api.readQueue = new Promise<void>((resolve) => (finish = resolve));
    const before = api.queueReads;
    vi.setSystemTime(new Date('2026-12-16T02:00:00Z'));
    window.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(api.queueReads).toBe(before + 1));
    await tap('Well');
    await screen.findByText(/Nice work/);
    finish();
    await waitFor(() => expect(screen.getByRole('link', { name: /Start/ })).toBeDefined());
    expect(api.queueReads).toBe(before + 1);
  });

  it.each([
    ['the path', 8],
    ['the card that takes its place, without a path', 0],
  ])('hides the question, says so, and focuses %s', async (_, cards) => {
    const api = server([biology]);
    api.cards = cards;
    api.refuse = () => jsonResponse(500);
    renderApp('/today');
    await tap('Hide this question');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'We couldn’t hide this question. Check your connection and try again.',
    );
    api.refuse = undefined;
    await tap('Hide this question');
    expect(await screen.findByText('Question hidden.')).toBeDefined();
    const list = await screen.findByRole('button', { name: /^Quizzes and exams/ });
    await waitFor(() => expect(document.activeElement).toBe(list));
    expect(api.writes.at(-1)).toEqual({
      path: '/api/v1/me/exams/Biology%20midterm/ask-later',
      method: 'PUT',
      body: undefined,
    });
  });

  it.each([
    ['on the path', 8],
    ['in the card, without a path', 0],
  ])('keeps one way to the list %s, from the question to the reply', async (_, cards) => {
    server([biology]).cards = cards;
    renderApp('/today');
    const isTheOnlyEntry = () => {
      const [entry, ...others] = screen.getAllByRole('button', { name: /^(Quizzes and exams|Add )(?!your score)/ });
      expect(entry.textContent).toBe('Quizzes and examsAdd your next date');
      expect(entry.closest('.today-status') === null).toBe(cards > 0);
      expect(others).toEqual([]);
    };
    await heading('Did you take Biology midterm?');
    isTheOnlyEntry();
    await sayYes();
    isTheOnlyEntry();
    await tap('Well');
    await screen.findByText(/Nice work/);
    isTheOnlyEntry();

    const entry = button(/^Quizzes and exams/);
    entry.focus();
    fireEvent.click(entry);
    const list = within(await screen.findByRole('dialog', { name: 'Quizzes and exams' }));
    fireEvent.click(list.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(document.activeElement).toBe(entry));
  });

  it('keeps the way to the list in the card at large text', async () => {
    server([exam('Biology midterm', -3, { result: answered({ savedOn: '2026-12-13' }), askAfter: null })]);
    document.documentElement.style.fontSize = '32px';
    try {
      renderApp('/today');
      const card = await screen.findByRole('button', { name: /^Quizzes and exams/ });
      expect(card.closest('.today-status')).not.toBeNull();
      expect(button('Not yet')).toBeDefined();
    } finally {
      document.documentElement.style.fontSize = '';
    }
  });

  it('opens the form from the card at large text when no test was ever saved', async () => {
    server([]);
    document.documentElement.style.fontSize = '32px';
    try {
      renderApp('/today');
      const add = await screen.findByRole('button', { name: /^Add a quiz or exam date/ });
      expect(add.closest('.today-status')).not.toBeNull();
      fireEvent.click(add);
      expect(await screen.findByRole('dialog', { name: 'New quiz or exam' })).toBeDefined();
    } finally {
      document.documentElement.style.fontSize = '';
    }
  });

  it('opens the date from Not yet, then returns to Today', async () => {
    const api = server([biology]);
    renderApp('/today');
    const notYet = await tap('Not yet');
    const form = within(await screen.findByRole('dialog', { name: 'Change the date' }));
    fireEvent.click(form.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(notYet));

    fireEvent.click(notYet);
    const again = within(await screen.findByRole('dialog', { name: 'Change the date' }));
    fireEvent.change(again.getByLabelText('Date'), { target: { value: '2026-12-20' } });
    expect(again.queryByText('Decks it covers')).toBeNull();
    fireEvent.click(again.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('button', { name: /days left.*Biology midterm/ })).toBeDefined();
    expect(api.writes[0].body).toEqual({
      name: 'Biology midterm',
      date: '2026-12-20',
      type: 'EXAM',
      covers: ['deck-1'],
    });
  });

  it('focuses the next exam’s question after the first one gets a new date', async () => {
    server([biology, english]);
    renderApp('/today');
    await tap('Not yet');
    const form = within(await screen.findByRole('dialog', { name: 'Change the date' }));
    fireEvent.change(form.getByLabelText('Date'), { target: { value: '2026-12-20' } });
    fireEvent.click(form.getByRole('button', { name: 'Save changes' }));
    const next = await heading('Did you take English midterm?');
    await waitFor(() => expect(document.activeElement).toBe(next));
  });

  it('says another device changed the exam, and focuses what took its place', async () => {
    const api = server([biology]);
    renderApp('/today');
    await sayYes();
    api.exams = [];
    api.refuse = refusal(409, 'EXAM_CHANGED');
    api.answeredExamReads = api.examReads + 1;
    await tap('Well');
    expect(await screen.findByText('This quiz or exam changed on another device.')).toBeDefined();
    const add = await screen.findByRole('button', { name: /^Add a quiz or exam date/ });
    await waitFor(() => expect(document.activeElement).toBe(add));
    expect(screen.queryByText(/We couldn’t confirm the save/)).toBeNull();
  });

  it('closes the new date when another device answered first', async () => {
    const api = server([biology]);
    renderApp('/today');
    await tap('Not yet');
    const form = within(await screen.findByRole('dialog', { name: 'Change the date' }));
    fireEvent.change(form.getByLabelText('Date'), { target: { value: '2026-12-20' } });
    api.exams = [{ ...biology, result: answered({ score: 42, total: 50, scoreKind: 'POINTS' }) }];
    api.refuse = refusal(409, 'EXAM_CHANGED');
    fireEvent.click(form.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('This quiz or exam changed on another device.')).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('Did you take Biology midterm?')).toBeNull();
  });

  it('asks nothing when the server is older and sends no result', async () => {
    server([exam('Biology midterm', -1, { result: undefined, askAfter: undefined })]);
    renderApp('/today');
    expect(await screen.findByRole('button', { name: /^Quizzes and exams/ })).toBeDefined();
    expect(screen.queryByText(/Did you take/)).toBeNull();
  });
});

describe('the score', () => {
  const waiting = exam('Biology midterm', -3, { result: answered({ feel: 'BADLY' }) });

  it.each([
    [-3, 'We’ll ask again in two days.'],
    [-6, 'You can add it from Quizzes and exams.'],
  ])('is put off %i days after the exam', async (daysLeft, message) => {
    server([{ ...waiting, daysLeft, date: dateOf(daysLeft) }]);
    renderApp('/today');
    const card = (await heading('Is your Biology midterm score out?')).closest('section')!;
    expect(card.textContent).toContain('Any score helps, high or low.');
    expect(card.textContent).not.toContain('Badly');
    expect(screen.queryByRole('button', { name: 'Hide this question' })).toBeNull();
    await tap('Not yet');
    expect(await screen.findByText(message)).toBeDefined();
    expect(screen.queryByText(/score out/)).toBeNull();
  });

  it('is checked, keeps what was typed for each kind, and saves', async () => {
    const api = server([waiting]);
    renderApp('/today');
    await tap('Yes');
    const dialog = await screen.findByRole('dialog', { name: 'Biology midterm score' });
    expect(dialog.textContent).not.toContain('Badly');
    const sheet = within(dialog);
    const save = sheet.getByRole('button', { name: 'Save score' });
    const type = (label: string, value: string) => fireEvent.change(sheet.getByLabelText(label), { target: { value } });
    type('Your score', '51');
    expect(save.getAttribute('aria-disabled')).toBe('true');
    type('Total', '50');
    fireEvent.click(save);
    const score = sheet.getByLabelText('Your score');
    expect(document.activeElement).toBe(score);
    expect(document.getElementById(score.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Enter a score that isn’t above the total.',
    );
    expect(api.writes).toEqual([]);

    fireEvent.click(sheet.getByLabelText('Percent', { selector: '[type=radio]' }));
    expect(save.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(sheet.getByLabelText('Points'));
    expect((sheet.getByLabelText('Your score') as HTMLInputElement).value).toBe('51');
    type('Your score', '42.5');
    api.refuse = refusal(422, 'INVALID_RESULT');
    fireEvent.click(save);
    expect((await sheet.findByRole('alert')).textContent).toBe('We couldn’t save this score. Check it and try again.');
    api.refuse = undefined;
    fireEvent.click(save);
    expect(await screen.findByText('Score saved.')).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.writes.at(-1)?.body).toEqual({ score: 42.5, total: 50, scoreKind: 'POINTS' });
    expect(screen.queryByText(/Badly|42\.5/)).toBeNull();
    expect(button(/^Quizzes and exams/).textContent).toBe('Quizzes and examsAdd your next date');
  });

  it('ends the reply, and focus moves to the next exam’s question', async () => {
    server([biology, english]);
    renderApp('/today');
    await sayYes();
    await tap('Well');
    await tap('Add your score');
    const sheet = within(await screen.findByRole('dialog', { name: 'Biology midterm score' }));
    fireEvent.click(sheet.getByLabelText('Percent', { selector: '[type=radio]' }));
    fireEvent.change(sheet.getByRole('textbox', { name: 'Percent' }), { target: { value: '84' } });
    fireEvent.click(sheet.getByRole('button', { name: 'Save score' }));
    const next = await heading('Did you take English midterm?');
    await waitFor(() => expect(document.activeElement).toBe(next));
  });
});

describe('a past exam in the list', () => {
  const scoredQuiz = exam('Chemistry quiz', -12, {
    type: 'QUIZ',
    result: answered({ feel: 'VERY_WELL', ...scored }),
  });

  it('shows each result, and saves an answer without closing or asking on Today', async () => {
    const api = server([exam('Physics midterm', -30), scoredQuiz]);
    renderApp('/today');
    fireEvent.click(await screen.findByRole('button', { name: /^Quizzes and exams/ }));
    const list = within(await screen.findByRole('dialog', { name: 'Quizzes and exams' }));
    expect(list.getByRole('button', { name: /^Chemistry quiz/ }).textContent).toBe(
      'Chemistry quizFri, Dec 4 · QuizVery well · 42 of 50',
    );
    expect(list.getByRole('button', { name: /^Physics midterm/ }).textContent).toContain('Add your result');
    fireEvent.click(list.getByRole('button', { name: /^Physics midterm/ }));

    const sheet = within(await screen.findByRole('dialog', { name: 'Physics midterm' }));
    const addScore = sheet.getByRole('button', { name: /^Add your score/ }) as HTMLButtonElement;
    expect(addScore.disabled).toBe(true);
    expect(addScore.textContent).toContain('Choose how it went first');
    expect(sheet.queryByRole('button', { name: 'Remove result' })).toBeNull();
    fireEvent.click(sheet.getByRole('button', { name: 'Not well' }));
    expect(await sheet.findByText(/Thank you for telling us/)).toBeDefined();
    expect(addScore.disabled).toBe(false);
    expect(api.writes).toHaveLength(1);

    fireEvent.click(sheet.getByRole('button', { name: 'Close' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Quizzes and exams' })).getByRole('button', { name: 'Close' }),
    );
    expect(button(/^Quizzes and exams/)).toBeDefined();
    expect(screen.queryByText(/Physics midterm/)).toBeNull();
  });

  it('returns focus to the score and edit rows when their sheets close', async () => {
    server([scoredQuiz]);
    renderApp('/today');
    const sheet = await openPast('Chemistry quiz');
    fireEvent.click(sheet.getByRole('button', { name: /^Your score/ }));
    const score = within(await screen.findByRole('dialog', { name: 'Chemistry quiz score' }));
    expect((score.getByLabelText('Total') as HTMLInputElement).value).toBe('50');
    fireEvent.click(score.getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(button(/^Your score/));
    click('Edit quiz');
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Edit quiz' })).getByRole('button', { name: 'Close' }),
    );
    expect(document.activeElement).toBe(button('Edit quiz'));
  });

  it('keeps a past test’s date and decks, sends no result with a new name, and says what Remove does to it', async () => {
    const api = server([scoredQuiz]);
    renderApp('/today');
    const sheet = await openPast('Chemistry quiz');
    fireEvent.click(sheet.getByRole('button', { name: 'Edit quiz' }));
    const form = within(await screen.findByRole('dialog', { name: 'Edit quiz' }));
    expect(form.getByText('The date and decks stay as they were on quiz day.')).toBeDefined();
    expect(form.queryByLabelText('Date')).toBeNull();
    expect(form.queryByText('Decks it covers')).toBeNull();
    fireEvent.click(form.getByRole('button', { name: 'Remove' }));
    expect(screen.getByText(/^This removes the quiz, its countdown and its result\./)).toBeDefined();
    click('Keep');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Chemistry test' } });
    click('Save changes');
    expect(await screen.findByText('Changes saved.')).toBeDefined();
    const { date, type, covers } = scoredQuiz;
    expect(api.writes[0].body).toEqual({ name: 'Chemistry test', date, type, covers });
  });

  it('renames a past test whose decks were all deleted', async () => {
    const api = server([{ ...scoredQuiz, covers: [] }]);
    renderApp('/today');
    const sheet = await openPast('Chemistry quiz');
    fireEvent.click(sheet.getByRole('button', { name: 'Edit quiz' }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Chemistry test' } });
    click('Save changes');
    expect(await screen.findByText('Changes saved.')).toBeDefined();
    expect(api.writes[0].body).toMatchObject({ name: 'Chemistry test', covers: [] });
  });

  it('asks before it removes a result, and reports a removal it can’t confirm', async () => {
    const api = server([scoredQuiz]);
    renderApp('/today');
    const sheet = await openPast('Chemistry quiz');
    fireEvent.click(sheet.getByRole('button', { name: 'Remove result' }));
    const confirmation = within(screen.getByRole('dialog', { name: 'Remove result?' }));
    expect(confirmation.getByRole('listitem').textContent).toBe('Chemistry quizVery well · 42 of 50');
    fireEvent.click(confirmation.getByRole('button', { name: 'Keep' }));
    expect(document.activeElement).toBe(button('Remove result'));
    expect(api.writes).toEqual([]);

    api.refuse = () => jsonResponse(500);
    click('Remove result');
    click('Remove');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'We couldn’t confirm the removal. Check your connection and try again.',
    );
    api.refuse = undefined;
    click('Remove');
    expect(await screen.findByText('Result removed.')).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows only the confirmation until the removed result’s sheet closes', async () => {
    vi.useRealTimers();
    server([scoredQuiz]);
    renderApp('/today');
    const sheet = await openPast('Chemistry quiz');
    fireEvent.click(sheet.getByRole('button', { name: 'Remove result' }));
    const titles = new Set<string | null | undefined>();
    const changes = new MutationObserver(() => titles.add(document.querySelector('dialog h2')?.textContent));
    changes.observe(document.body, { childList: true, subtree: true });
    click('Remove');
    await screen.findByText('Result removed.');
    changes.disconnect();
    expect(titles).not.toContain('Chemistry quiz');
  });

  it('keeps the confirmation when another device removes the result, and Keep leaves it', async () => {
    const api = server([scoredQuiz]);
    renderApp('/today');
    const sheet = await openPast('Chemistry quiz');
    fireEvent.click(sheet.getByRole('button', { name: 'Remove result' }));
    api.exams = [{ ...scoredQuiz, result: null }];
    await refresh();
    await waitFor(() => expect(api.examReads).toBeGreaterThan(1));
    expect(screen.getByRole('dialog', { name: 'Remove result?' })).toBeDefined();
    click('Keep');
    await tap('Well');
    expect(await screen.findByText(/Nice work/)).toBeDefined();
    expect(screen.getByRole('dialog', { name: 'Chemistry quiz' })).toBeDefined();
  });

  it('stays open until an answer is saved, and ignores a double click on answers that moved', async () => {
    const api = server([exam('Physics midterm', -30)]);
    let answerSave = () => {};
    api.refuse = async () => {
      await new Promise<void>((resolve) => (answerSave = resolve));
      return jsonResponse(500);
    };
    renderApp('/today');
    const sheet = await openPast('Physics midterm');
    press('Badly');
    await waitFor(() => expect(api.writes).toHaveLength(1));
    for (const name of ['Close', 'Edit exam']) {
      expect(button(name).getAttribute('aria-disabled')).toBe('true');
      click(name);
    }
    expect(screen.getByRole('dialog', { name: 'Physics midterm' })).toBeDefined();
    answerSave();
    expect((await sheet.findByRole('alert')).textContent).toMatch(/^We couldn’t confirm the save\./);

    api.refuse = undefined;
    press('Badly');
    await sheet.findByText(/Thank you for telling us/);
    press('Well', 2);
    press('Very well');
    await sheet.findByText(/Nice work/);
    expect(api.writes.map(({ body }) => body)).toEqual([{ feel: 'BADLY' }, { feel: 'BADLY' }, { feel: 'VERY_WELL' }]);
  });

  it.each([
    { sent: 'an answer', go: () => click('Badly') },
    {
      sent: 'a score',
      go: () => {
        click(/^Your score/);
        fireEvent.change(screen.getByLabelText('Your score'), { target: { value: '43' } });
        click('Save score');
      },
    },
    {
      sent: 'a removal',
      go: () => {
        click('Remove result');
        click('Remove');
      },
    },
  ])('closes at once, without a failure, when another device changed the exam before $sent', async ({ go }) => {
    vi.useRealTimers();
    const api = server([scoredQuiz]);
    renderApp('/today');
    await openPast('Chemistry quiz');
    const alerts: (string | null)[] = [];
    const changes = new MutationObserver(() => {
      for (const alert of document.querySelectorAll('dialog [role="alert"]')) alerts.push(alert.textContent);
    });
    changes.observe(document.body, { childList: true, subtree: true });
    api.exams = [];
    api.refuse = refusal(409, 'EXAM_CHANGED');
    api.readQueue = new Promise(() => {});
    go();
    expect(await screen.findByText('This quiz or exam changed on another device.')).toBeDefined();
    changes.disconnect();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(alerts).toEqual([]);
  });
});

describe('the hand on a past exam', () => {
  const physics = exam('Physics midterm', -3, { id: '6f1d2c3b', result: answered() });
  const hand = (day = 'exam') => screen.findByRole('region', { name: `Your hand on ${day} day` });

  function serveCounts(counts: ExamAces, saved = physics) {
    const api = server([saved]);
    api.readAces = () => jsonResponse(200, counts);
    renderApp('/today');
    return api;
  }

  it('adds up the decks, and the cards show the share that became Keepers and Aces', async () => {
    serveCounts(countedAcrossTwoDecks(60, 42, 11));
    await openPast('Physics midterm');
    const [keepers, aces] = [...(await hand()).querySelectorAll<HTMLElement>('.exam-hand-card')];
    expect([keepers.textContent, keepers.dataset.metal]).toEqual(['42 Keepers', 'gold']);
    expect([aces.textContent, aces.dataset.badge]).toEqual(['11 Aces', 'thin']);
    expect(screen.getByText('Keepers can wait a week for a review. Aces can wait a month.')).toBeDefined();
  });

  it('leaves out the Aces card without an Ace', async () => {
    const quiz = exam('Physics midterm', -3, { type: 'QUIZ' });
    serveCounts(
      { decks: [{ id: 'deck-1', cards: 20, keepers: 1, aces: 0 }], dueBeforeExam: false, studyDone: null },
      quiz,
    );
    await openPast('Physics midterm');
    expect((await hand('quiz')).querySelector('.exam-hand-cards')?.textContent).toBe('1 Keeper');
    expect(screen.getByText('A Keeper can wait a week or more for its next review.')).toBeDefined();
  });

  it.each([
    ['no card became a Keeper', () => jsonResponse(200, noKeepers)],
    ['the counts can’t load', () => jsonResponse(503)],
  ])('shows the sheet without a hand when %s', async (_, readAces) => {
    const api = server([physics]);
    const reads = vi.fn(readAces);
    api.readAces = reads;
    renderApp('/today');
    const sheet = await openPast('Physics midterm');
    await waitFor(() => expect(reads).toHaveBeenCalled());
    await act(async () => {});
    expect(sheet.getByText('How did it go?')).toBeDefined();
    expect(sheet.queryByRole('region')).toBeNull();
  });

  it('reads the counts of the latest past exam while the list shows, so its hand is there when the sheet opens', async () => {
    const api = server([exam('Chemistry final', -20, { id: '7a2e3d4c', result: answered() }), physics]);
    const reads = vi.fn(() => jsonResponse(200, countedAcrossTwoDecks(60, 42, 11)));
    api.readAces = reads;
    renderApp('/today');
    fireEvent.click(await screen.findByRole('button', { name: /^Quizzes and exams/ }));
    await waitFor(() => expect(reads).toHaveBeenCalledOnce());
    fireEvent.click(await screen.findByRole('button', { name: /^Physics midterm.*Exam/ }));
    expect(screen.getByRole('region', { name: 'Your hand on exam day' })).toBeDefined();
    expect(reads).toHaveBeenCalledOnce();
  });

  it('ignores a tap aimed before a late hand moved the answers', async () => {
    const api = server([physics]);
    let sendCounts = () => {};
    api.readAces = () =>
      new Promise<Response>((resolve) => {
        sendCounts = () => resolve(jsonResponse(200, countedAcrossTwoDecks(60, 42, 11)));
      });
    renderApp('/today');
    const sheet = await openPast('Physics midterm');
    await act(async () => sendCounts());
    await hand();
    press('Badly');
    expect(api.writes).toEqual([]);

    await act(async () => vi.advanceTimersByTime(600));
    press('Very well');
    await sheet.findByText(/Nice work/);
    expect(api.writes.map(({ body }) => body)).toEqual([{ feel: 'VERY_WELL' }]);
  });

  it('deals the cards only the first time this browser shows them', async () => {
    serveCounts(countedAcrossTwoDecks(60, 42, 11));
    const sheet = await openPast('Physics midterm');
    expect((await hand()).dataset.dealing).toBe('true');

    click('Remove result');
    click('Keep');
    expect((await hand()).dataset.dealing).toBeUndefined();

    fireEvent.click(sheet.getByRole('button', { name: 'Close' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Physics midterm/ }));
    expect((await hand()).dataset.dealing).toBeUndefined();
  });
});
