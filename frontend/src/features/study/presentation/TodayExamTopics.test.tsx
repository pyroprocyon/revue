import { focusManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, renderApp } from '../../../test/renderApp';
import type { Exam, ExamOverview } from '../application/exams';
import type { StudyQueue } from '../application/reviews';

const midterm: Exam = {
  id: '6f1d2c3b-0000-4000-8000-000000000001',
  name: 'Biology midterm',
  date: '2026-12-21',
  type: 'EXAM',
  daysLeft: 5,
  covers: ['deck-1'],
};
const onlyNewCards: StudyQueue = {
  totalCards: 15,
  availableCards: 15,
  dueCards: 0,
  newCards: 10,
  unintroducedCards: 15,
  nextReviewDate: null,
  cards: [],
  topics: [],
};
const cellsChoice = { id: 'deck-1', title: 'Cell Biology', savedReviewer: false, paused: false, hasCards: true };
const cells = { id: 'deck-1', title: 'Cell Biology', newCards: 10, examName: midterm.name };
const genetics = { id: 'set-2', title: 'Genetics', newCards: 3, examName: midterm.name };
const chemistry = { id: 'deck-3', title: 'Chemistry', dueCards: 7, examName: null };
const heredity = { id: 'deck-4', title: 'Heredity', dueCards: 2, examName: midterm.name };
const studiedToday = [{ date: '2026-12-16', studied: true }];
const nothingLeftToday = { topicTitle: 'Plant life', dueCards: 0, newCards: 0, unintroducedCards: 4 };

type QueueAnswer = StudyQueue | Promise<Response> | 'fails';

function exams(saved: readonly Exam[], more: Partial<ExamOverview> = {}): ExamOverview {
  const nearest = saved.length > 0 ? { date: saved[0].date, newCards: null, studyDone: null } : null;
  const choices = [cellsChoice];
  return { today: '2026-12-16', latestDate: '2027-12-16', exams: saved, choices, nearest, nextStartDay: null, ...more };
}

function api(
  queue: QueueAnswer | ((path: string) => QueueAnswer),
  savedExams = [midterm],
  more: Partial<ExamOverview> = {},
) {
  let answer = queue;
  const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
    if (path === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
    if (path === '/api/v1/auth/csrf')
      return jsonResponse(200, { token: 'form-token', headerName: 'X-XSRF-TOKEN', username: 'learner' });
    if (path === '/api/v1/me/exams') return jsonResponse(200, exams(savedExams, more));
    if (path.startsWith('/api/v1/me/exams/')) {
      return jsonResponse(200, exams(init?.method === 'DELETE' ? [] : savedExams));
    }
    if (!path.startsWith('/api/v1/cards/due')) return jsonResponse(404);
    const now = typeof answer === 'function' ? answer(path) : answer;
    if (now === 'fails') return jsonResponse(503);
    return now instanceof Promise ? now : jsonResponse(200, now);
  });
  vi.stubGlobal('fetch', fetcher);
  return {
    answerWith: (next: QueueAnswer) => {
      answer = next;
    },
    reads: (path: string) => fetcher.mock.calls.filter(([called]) => called === path).length,
    queueReads: () => fetcher.mock.calls.filter(([path]) => path.startsWith('/api/v1/cards/due')).length,
  };
}

function descriptionOf(link: HTMLElement) {
  const ids = link.getAttribute('aria-describedby')?.split(' ') ?? [];
  return ids.map((id) => document.getElementById(id)?.textContent).join(', ');
}

const rememberPlantLife = () => localStorage.setItem('revue.paused-review.learner', 'set-9');

async function returnToTheTabLater() {
  vi.setSystemTime(Date.now() + 31_000);
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-16T01:00:00Z') });
});
afterEach(() => {
  focusManager.setFocused(undefined);
  vi.useRealTimers();
});

describe('an exam’s topics on Today', () => {
  it('keeps a saved exam on the path when its cards are gone and nothing was studied', async () => {
    api({ ...onlyNewCards, totalCards: 0, availableCards: 0, newCards: 0, unintroducedCards: 0 });
    renderApp('/today');

    const path = within(await screen.findByRole('region', { name: 'Study days and next exam' }));
    expect(await path.findByRole('button', { name: /5 days left.*Biology midterm/ })).toBeDefined();
  });

  it('draws no path for a learner with no cards, no study days and only past exams', async () => {
    const result = {
      feel: 'WELL',
      score: 40,
      total: 50,
      scoreKind: 'POINTS',
      savedOn: '2026-12-11',
      studyDays: 0,
    } as const;
    const past = { ...midterm, date: '2026-12-10', daysLeft: -6, result };
    api({ ...onlyNewCards, totalCards: 0, availableCards: 0, newCards: 0, unintroducedCards: 0 }, [past], {
      nearest: null,
    });
    renderApp('/today');

    const entry = await screen.findByRole('button', { name: /^Quizzes and exams/ });
    expect(screen.getAllByRole('button', { name: /quiz/i })).toEqual([entry]);
    expect(screen.queryByRole('region', { name: 'Study days and next exam' })).toBeNull();
  });

  it('starts the exam’s first new topic when nothing is due and nothing was studied today', async () => {
    api({ ...onlyNewCards, newTopics: [cells, genetics] });
    renderApp('/today');

    const next = within(await screen.findByRole('region', { name: 'Up next' }));
    const start = next.getByRole('link', { name: 'Start with 5' });
    expect(start.getAttribute('href')).toBe('/review/deck-1/start');
    expect(descriptionOf(start)).toBe('Cell Biology10 new cards · For Biology midterm');
    const row = within(next.getByRole('list', { name: 'Other topics' })).getByRole('link', { name: 'Genetics' });
    expect(row.getAttribute('href')).toBe('/review/set-2/start');
    expect(descriptionOf(row)).toBe('3 new, For Biology midterm');
  });

  it('reads the exams without waiting for the queue', async () => {
    const server = api(new Promise<Response>(() => {}));
    renderApp('/today');
    await waitFor(() => expect(server.queueReads()).toBe(1));
    await waitFor(() => expect(server.reads('/api/v1/me/exams')).toBe(1));
  });

  it('brings the exams back after a first load that failed completely', async () => {
    let online = false;
    const server = api(onlyNewCards);
    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (path, init) => {
      const isTodayRead = typeof path === 'string' && /\/(me\/exams|cards\/due)/.test(path);
      return isTodayRead && !online ? jsonResponse(503) : answer(path, init);
    });
    renderApp('/today');
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(server.reads('/api/v1/me/exams')).toBe(1);

    online = true;
    fireEvent.click(retry);

    expect(await screen.findByRole('button', { name: /Biology midterm/ })).toBeDefined();
    expect(server.reads('/api/v1/me/exams')).toBe(2);
  });

  it('lists due topics before new ones and names the exam on its own topics', async () => {
    api({ ...onlyNewCards, dueCards: 9, topics: [heredity, chemistry], newTopics: [cells], studyDays: studiedToday });
    renderApp('/today');

    const next = within(await screen.findByRole('region', { name: 'Up next' }));
    const review = next.getByRole('link', { name: 'Review 2 cards' });
    expect(review.getAttribute('href')).toBe('/review/deck-4');
    expect(descriptionOf(review)).toBe('Heredity2 cards due · For Biology midterm');
    const others = within(next.getByRole('list', { name: 'Other topics' })).getAllByRole('link');
    expect(others.map((row) => [row.getAttribute('href'), descriptionOf(row)])).toEqual([
      ['/review/deck-3', '7 due'],
      ['/review/deck-1/start', '10 new, For Biology midterm'],
    ]);
  });

  it.each([
    [1, 'Start 1 new card'],
    [4, 'Start 4 new cards'],
    [5, 'Start with 5'],
  ])('offers %i new cards as "%s"', async (newCards, action) => {
    api({ ...onlyNewCards, newTopics: [{ ...cells, newCards }] });
    renderApp('/today');
    const start = await screen.findByRole('link', { name: action });
    expect(start.getAttribute('href')).toBe('/review/deck-1/start');
  });

  it('offers the exam’s first new topic after the day’s reviews', async () => {
    api({ ...onlyNewCards, newTopics: [{ ...cells, newCards: 1 }, genetics], studyDays: studiedToday });
    renderApp('/today');

    const celebration = within(await screen.findByRole('region', { name: 'Nice work today!' }));
    const start = celebration.getByRole('link', { name: 'Start 1 new card' });
    expect(start.getAttribute('href')).toBe('/review/deck-1/start');
    expect(descriptionOf(start)).toBe(
      'Scheduled reviews complete. Next for Biology midterm: 1 new card in Cell Biology.',
    );
    expect(celebration.queryByRole('link', { name: 'Open Library' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Up next' })).toBeNull();
  });

  it('keeps Continue review first and leaves its topic out of the list', async () => {
    localStorage.setItem('revue.paused-review.learner', 'deck-1');
    api({
      ...onlyNewCards,
      continuation: { topicTitle: 'Cell Biology', dueCards: 0, newCards: 10, unintroducedCards: 10 },
      newTopics: [cells, genetics],
    });
    renderApp('/today');

    const unfinished = within(await screen.findByRole('region', { name: 'Continue review' }));
    const upNext = within(unfinished.getByRole('list', { name: 'Up next' })).getAllByRole('link');
    expect(upNext.map((row) => row.getAttribute('href'))).toEqual(['/review/set-2/start']);
  });
});

describe('the exam card when its decks aren’t on Today', () => {
  const chemistryDue = { ...onlyNewCards, dueCards: 7, topics: [chemistry] };
  const unstarted = { waiting: 4, startable: 50, dailyLimit: 10 };
  const chemistryQuiz: Exam = { ...midterm, id: 'quiz', name: 'Chemistry quiz', type: 'QUIZ', covers: ['deck-3'] };
  const examFacts = async () => {
    await screen.findByRole('button', { name: /days left.*Biology midterm/ });
    return screen.queryByRole('region', { name: 'Next exam' })?.textContent;
  };

  it.each<[string, Partial<ExamOverview>]>([
    ['every card has started', {}],
    ['only a later exam has unstarted cards', { nextStartDay: { date: '2026-12-30', newCards: unstarted } }],
  ])('says no cards are due today when %s', async (_, more) => {
    api(chemistryDue, [midterm], more);
    renderApp('/today');
    expect(await examFacts()).toBe('For Biology midtermNo cards due today');
  });

  it.each<[string, StudyQueue, Exam[], Partial<ExamOverview>]>([
    ['a deck it covers is due', { ...chemistryDue, topics: [chemistry, { ...cells, dueCards: 2 }] }, [midterm], {}],
    ['a deck it covers has new cards to start', { ...chemistryDue, newTopics: [cells] }, [midterm], {}],
    ['another exam that day has a deck due', chemistryDue, [midterm, chemistryQuiz], {}],
    ['Today lists no topics', { ...onlyNewCards, studyDays: studiedToday }, [midterm], {}],
    [
      'its unstarted cards wait for another day',
      chemistryDue,
      [midterm],
      { nextStartDay: { date: midterm.date, newCards: unstarted } },
    ],
    ['a deck it covers is paused', chemistryDue, [midterm], { choices: [{ ...cellsChoice, paused: true }] }],
    ['its deck has no cards', chemistryDue, [midterm], { choices: [{ ...cellsChoice, hasCards: false }] }],
  ])('doesn’t say so when %s', async (_, queue, saved, more) => {
    api(queue, saved, more);
    renderApp('/today');
    expect(await examFacts()).toBeUndefined();
  });
});

describe('the paused review’s check beside an exam’s new topics', () => {
  it('shows no new topic when the check fails, and goes to Nice work after a retry finds it finished', async () => {
    rememberPlantLife();
    const studied = { ...onlyNewCards, newTopics: [cells], studyDays: studiedToday };
    const { answerWith } = api((path) => (path.includes('pausedTopic=') ? 'fails' : studied));
    renderApp('/today');
    await screen.findByText('Your unfinished review couldn’t load');
    expect(screen.queryByRole('link', { name: 'Start with 5' })).toBeNull();

    let finishCheck!: (response: Response) => void;
    answerWith(new Promise<Response>((resolve) => (finishCheck = resolve)));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(screen.queryByRole('region', { name: 'Up next' })).toBeNull();

    finishCheck(jsonResponse(200, { ...studied, continuation: { ...nothingLeftToday, unintroducedCards: 0 } }));
    await screen.findByRole('region', { name: 'Nice work today!' });
    expect(screen.queryByRole('region', { name: 'Up next' })).toBeNull();
  });

  it('keeps the main card during a slow and a failed refresh once the check has answered', async () => {
    rememberPlantLife();
    const usedUp = { ...onlyNewCards, newCards: 0, continuation: nothingLeftToday };
    const { answerWith, queueReads } = api(usedUp);
    renderApp('/today');
    const mainCard = await screen.findByRole('heading', { name: 'All caught up' });

    let finishRefresh!: (response: Response) => void;
    answerWith(new Promise<Response>((resolve) => (finishRefresh = resolve)));
    const readsBefore = queueReads();
    await returnToTheTabLater();
    await waitFor(() => expect(queueReads()).toBe(readsBefore + 1));
    await settle();
    expect(screen.getByRole('heading', { name: 'All caught up' })).toBe(mainCard);

    finishRefresh(jsonResponse(503));
    await settle();
    expect(screen.getByRole('heading', { name: 'All caught up' })).toBe(mainCard);
    expect(screen.queryByText('Your unfinished review couldn’t load')).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('Your review couldn’t refresh.');
  });
});

describe('Today’s queue after an exam changes', () => {
  async function openSavedExam() {
    fireEvent.click(await screen.findByRole('button', { name: /Biology midterm/ }));
    const list = within(await screen.findByRole('dialog', { name: 'Quizzes and exams' }));
    fireEvent.click(list.getByRole('button', { name: /^Biology midterm/ }));
    return within(await screen.findByRole('dialog', { name: 'Edit exam' }));
  }

  it.each(['with', 'without'])('reads the queue again after a save %s a paused topic', async (paused) => {
    const continuation = paused === 'with' ? nothingLeftToday : null;
    if (paused === 'with') rememberPlantLife();
    const { answerWith, queueReads, reads } = api({ ...onlyNewCards, continuation });
    renderApp('/today');
    const form = await openSavedExam();
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Biology finals' } });
    answerWith({ ...onlyNewCards, continuation, newTopics: [{ ...cells, examName: 'Biology finals' }] });
    const before = { queue: queueReads(), exams: reads('/api/v1/me/exams') };
    fireEvent.click(form.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('For Biology finals')).toBeDefined();
    expect(queueReads()).toBe(before.queue + 1);
    expect(reads('/api/v1/me/exams')).toBe(before.exams);
  });

  it('says when the queue couldn’t refresh after a save, and shows the new order after a retry', async () => {
    const { answerWith } = api(onlyNewCards);
    renderApp('/today');
    const form = await openSavedExam();
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Biology finals' } });
    answerWith('fails');
    fireEvent.click(form.getByRole('button', { name: 'Save changes' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Your review couldn’t refresh.');
    expect(screen.getByRole('heading', { name: 'No cards due today' })).toBeDefined();
    answerWith({ ...onlyNewCards, newTopics: [{ ...cells, examName: 'Biology finals' }] });
    const retry = screen.getByRole('button', { name: 'Try again' });
    retry.focus();
    fireEvent.click(retry);
    const upNext = await screen.findByRole('region', { name: 'Up next' });
    expect(within(upNext).getByText('For Biology finals')).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.contains(upNext)).toBe(true);
  });

  it('leaves focus where the learner moved it while a retry was still loading', async () => {
    const { answerWith } = api(onlyNewCards);
    renderApp('/today');
    await screen.findByRole('heading', { name: 'No cards due today' });
    answerWith('fails');
    await returnToTheTabLater();
    const retry = await screen.findByRole('button', { name: 'Try again' });
    let answerSlowly: (response: Response) => void = () => {};
    answerWith(new Promise((resolve) => (answerSlowly = resolve)));
    retry.focus();
    fireEvent.click(retry);
    const library = screen.getAllByRole('link', { name: 'Library' })[0];
    library.focus();
    answerSlowly(jsonResponse(200, { ...onlyNewCards, newTopics: [cells] }));
    await screen.findByRole('region', { name: 'Up next' });
    expect(document.activeElement).toBe(library);
  });

  it('keeps focus on Today when a background refresh removes the focused Try again', async () => {
    const { answerWith } = api(onlyNewCards);
    renderApp('/today');
    await screen.findByRole('heading', { name: 'No cards due today' });
    answerWith('fails');
    await returnToTheTabLater();
    (await screen.findByRole('button', { name: 'Try again' })).focus();
    answerWith({ ...onlyNewCards, newTopics: [cells] });
    await returnToTheTabLater();
    const upNext = await screen.findByRole('region', { name: 'Up next' });
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    expect(document.activeElement?.contains(upNext)).toBe(true);
  });

  it('reads the queue again after a removal', async () => {
    const { answerWith } = api({ ...onlyNewCards, newTopics: [cells] });
    renderApp('/today');
    await screen.findByRole('region', { name: 'Up next' });
    const form = await openSavedExam();
    fireEvent.click(form.getByRole('button', { name: 'Remove' }));
    answerWith(onlyNewCards);
    const confirmation = within(screen.getByRole('dialog', { name: 'Remove exam?' }));
    fireEvent.click(confirmation.getByRole('button', { name: 'Remove' }));

    expect(await screen.findByRole('heading', { name: 'No cards due today' })).toBeDefined();
    expect(screen.queryByRole('region', { name: 'Up next' })).toBeNull();
  });
});
