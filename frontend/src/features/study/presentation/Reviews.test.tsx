import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { jsonResponse, renderApp, requestBodyJson, requestBodyText } from '../../../test/renderApp';
import { doubleTap } from '../../../test/doubleTap';
import { cloudflareRefusal } from '../../../test/networkLimits';
import type { Exam, ExamOverview } from '../application/exams';
import type { RatingRequest, StudyQueue } from '../application/reviews';
import { lastConfirmedProfile } from '../../account/presentation/confirmedProfile';
import { focusManager } from '@tanstack/react-query';
import { deckKeys, reviewKeys } from '../../../shared/cache/queryKeys';
import { lastToday, rememberTodayQueue } from './lastToday';

const card = {
  id: '23',
  question: 'What do plants need?',
  answer: 'Water',
  explanation: null,
  memoryHook: null,
  source: 'https://example.com',
  setTitle: 'Plant life',
  publisherName: 'Revue',
  contentVersion: 1,
  version: 0,
};
const empty: StudyQueue = {
  totalCards: 0,
  availableCards: 0,
  dueCards: 0,
  newCards: 0,
  nextReviewDate: null,
  cards: [],
  topics: [],
};
const ready: StudyQueue = {
  ...empty,
  totalCards: 1,
  availableCards: 1,
  dueCards: 1,
  cards: [card],
  topics: [{ id: 'set-1', title: 'Plant life', dueCards: 1 }],
};
const done: StudyQueue = { ...ready, dueCards: 0, cards: [], topics: [], nextReviewDate: '2026-11-14' };
const doneForToday: StudyQueue = { ...done, studyDays: [{ date: '2026-11-13', studied: true }] };
const plantLife = { id: 'set-1', title: 'Plant life', dueCards: 4 };
const genetics = { id: 'deck-2', title: 'Genetics', dueCards: 7 };
const anatomy = { id: 'deck-3', title: 'Anatomy', dueCards: 3 };
const chemistry = { id: 'deck-4', title: 'Chemistry', dueCards: 5 };

function topicPaths(list: HTMLElement) {
  return within(list)
    .getAllByRole('link')
    .map((link) => link.getAttribute('href'));
}

function stubPhoneWidth() {
  let phone = true;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query === '(width < 40rem)' && phone;
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }));
  return function leavePhoneWidth() {
    phone = false;
    listeners.forEach((listener) => listener());
  };
}

function pausedSummary({ topicTitle, dueCards, newCards, unintroducedCards }: StudyQueue) {
  return { topicTitle, dueCards, newCards, unintroducedCards };
}

function api(queue = empty, write?: (input: RatingRequest) => Promise<Response>) {
  let current = queue;
  const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
    if (path === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
    if (path.startsWith('/api/v1/cards/due')) {
      return jsonResponse(
        200,
        path.includes('pausedTopic=') ? { continuation: pausedSummary(current), ...current } : current,
      );
    }
    if (path === '/api/v1/auth/csrf')
      return jsonResponse(200, { token: 'form-token', headerName: 'X-XSRF-TOKEN', username: 'learner' });
    if (path === '/api/v1/reviews/23') {
      const input = requestBodyJson(init) as RatingRequest;
      const result = write
        ? await write(input)
        : jsonResponse(200, { cardId: '23', requestId: input.requestId, scheduleVersion: 1 });
      if (result.ok) current = done;
      return result;
    }
    return jsonResponse(404);
  });
  vi.stubGlobal('fetch', fetcher);
  return {
    fetcher,
    setQueue(value: StudyQueue) {
      current = value;
    },
  };
}

function examTomorrow(cardsReviewed: number): ExamOverview {
  const exam: Exam = {
    id: '6f1d2c3b-0000-4000-8000-000000000001',
    name: 'Biology midterm',
    date: '2026-12-17',
    type: 'EXAM',
    daysLeft: 1,
    covers: ['set-1'],
  };
  return {
    today: '2026-12-16',
    latestDate: '2027-12-16',
    exams: [exam],
    choices: [{ id: 'set-1', title: 'Plant life', savedReviewer: true, paused: false, hasCards: true }],
    nearest: { date: exam.date, newCards: null, studyDone: { cards: cardsReviewed, days: 2 } },
    nextStartDay: null,
  };
}

type TodayAnswer = StudyQueue | 'fails';

function finishTopic(topicAfter: StudyQueue, todayAfter: TodayAnswer | (() => TodayAnswer)) {
  const fixture = api(ready);
  const respond = fixture.fetcher.getMockImplementation()!;
  let rated = false;
  let todayAnswered = false;
  fixture.fetcher.mockImplementation(async (path: string, init?: RequestInit) => {
    if (path.startsWith('/api/v1/reviews/')) rated = true;
    if (rated && path.startsWith('/api/v1/cards/due')) {
      if (path.includes('topic=')) return jsonResponse(200, topicAfter);
      todayAnswered = true;
      const answer = typeof todayAfter === 'function' ? todayAfter() : todayAfter;
      return answer === 'fails' ? jsonResponse(500) : jsonResponse(200, answer);
    }
    return respond(path, init);
  });
  renderApp('/review/set-1/start');
  return async function afterTodayAnswers() {
    await waitFor(() => expect(todayAnswered).toBe(true));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  };
}

const todayReads = () =>
  vi
    .mocked(fetch)
    .mock.calls.filter(
      ([path]) => typeof path === 'string' && path.startsWith('/api/v1/cards/due') && !path.includes('topic='),
    ).length;

async function returnToTheTab(secondsAway: number) {
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now + secondsAway * 1_000);
  try {
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
  } finally {
    clock.mockRestore();
  }
}

async function refetchTodayOnFocus() {
  const readsBefore = todayReads();
  try {
    await returnToTheTab(31);
    await waitFor(() => expect(todayReads()).toBe(readsBefore + 1));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  } finally {
    focusManager.setFocused(undefined);
  }
}

async function rateTheOnlyCard() {
  fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
  fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
  expect(await screen.findByText('Review complete for Plant life')).toBeDefined();
}

describe('saved daily study', () => {
  it('refreshes an open Today page at Manila midnight', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-31T15:59:00Z') });
    try {
      const server = api({ ...done, nextReviewDate: '2027-01-01' });
      renderApp('/today');
      await screen.findByRole('heading', { name: 'All caught up' });

      server.setQueue(ready);
      await act(() => vi.advanceTimersByTimeAsync(50_000));
      expect(screen.getByRole('heading', { name: 'All caught up' })).toBeDefined();
      await act(() => vi.advanceTimersByTimeAsync(11_000));
      expect(await screen.findByRole('link', { name: 'Review 1 card' })).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the summary the finished review just read when Back to Today opens Today', async () => {
    const { fetcher } = api(ready);
    renderApp('/review/set-1');
    await rateTheOnlyCard();
    const summaryReads = () =>
      fetcher.mock.calls.filter(([path]) => path === '/api/v1/cards/due?summaryOnly=true').length;
    await waitFor(() => expect(summaryReads()).toBe(1));

    fireEvent.click(await screen.findByRole('link', { name: 'Back to Today' }));

    expect(await screen.findByRole('heading', { name: 'All caught up' })).toBeDefined();
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(summaryReads()).toBe(1);
  });

  it('saves the summary the finished review read, so the next open doesn’t show counts from before it', async () => {
    rememberTodayQueue('learner', ready, null, Date.now());
    api(ready);
    renderApp('/review/set-1');
    await rateTheOnlyCard();
    await waitFor(() => expect(lastToday('learner')).toMatchObject({ hasCounts: true, queue: { dueCards: 0 } }));
  });

  it('shows Continue review from the summary the finished batch just read', async () => {
    finishTopic({ ...done, newCards: 2, topicTitle: 'Plant life' }, () => ({
      ...done,
      newCards: 2,
      continuation: { topicTitle: 'Plant life', dueCards: 0, newCards: 2 },
    }));
    fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    await waitFor(() => expect(todayReads()).toBe(1));

    fireEvent.click(await screen.findByRole('link', { name: 'Back to Today' }));

    expect(await screen.findByRole('link', { name: 'Continue' })).toHaveProperty('pathname', '/review/set-1/start');
    expect(screen.getByText('Next batch · 2 cards')).toBeDefined();
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(todayReads()).toBe(1);
  });

  it('reads Today once when the batch finishes a topic that could have continued', async () => {
    api(ready);
    renderApp('/review/set-1/start');
    await rateTheOnlyCard();
    await waitFor(() => expect(localStorage.getItem('revue.paused-review.learner')).toBeNull());

    fireEvent.click(await screen.findByRole('link', { name: 'Back to Today' }));

    expect(await screen.findByRole('heading', { name: 'All caught up' })).toBeDefined();
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(todayReads()).toBe(1);
  });

  it('reads Today again when the finished review stayed open for a while', async () => {
    api(ready);
    renderApp('/review/set-1/start');
    await rateTheOnlyCard();
    await waitFor(() => expect(localStorage.getItem('revue.paused-review.learner')).toBeNull());

    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 31_000);
    try {
      fireEvent.click(await screen.findByRole('link', { name: 'Back to Today' }));
      expect(await screen.findByRole('heading', { name: 'All caught up' })).toBeDefined();
      await waitFor(() => expect(todayReads()).toBe(2));
    } finally {
      clock.mockRestore();
    }
  });

  it('joins the summary read still running when the learner goes back to Today early', async () => {
    const { fetcher } = api(ready);
    const respond = fetcher.getMockImplementation()!;
    let answerSummary: (response: Response) => void = () => {};
    const summary = new Promise<Response>((resolve) => {
      answerSummary = resolve;
    });
    fetcher.mockImplementation((path: string, init?: RequestInit) =>
      path.includes('summaryOnly=true') && !path.includes('topic=') ? summary : respond(path, init),
    );
    renderApp('/review/set-1/start');
    fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    await screen.findByText('Checking your remaining cards…', undefined, { timeout: 3000 });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    fireEvent.click(screen.getByRole('link', { name: 'Back to Today' }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(todayReads()).toBe(1);

    answerSummary(jsonResponse(200, { ...done, continuation: pausedSummary(done) }));
    expect(await screen.findByRole('heading', { name: 'All caught up' })).toBeDefined();
    await waitFor(() => expect(localStorage.getItem('revue.paused-review.learner')).toBeNull());
    expect(todayReads()).toBe(1);
  });

  it('gives Library the summary read for a paused topic until a change makes it out of date', async () => {
    localStorage.setItem('revue.paused-review.learner', 'set-1');
    api({ ...ready, topicTitle: 'Plant life' });
    const { queryClient, router } = renderApp('/today');
    await screen.findByRole('link', { name: 'Continue' });
    expect(queryClient.getQueryData(reviewKeys.today('learner'))).toBeUndefined();
    await act(() => router.navigate('/library'));
    await screen.findByRole('heading', { name: 'Library' });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(todayReads()).toBe(1);

    await act(() => router.navigate('/help'));
    queryClient.removeQueries({ queryKey: reviewKeys.today('learner'), exact: true });
    await queryClient.invalidateQueries({ queryKey: reviewKeys.today('learner') });
    await act(() => router.navigate('/library'));
    await waitFor(() => expect(todayReads()).toBe(2));
  });

  it('shows the exam card at once after a review, then refreshes it', async () => {
    const { fetcher } = api(ready);
    const respond = fetcher.getMockImplementation()!;
    let answerSecondRead: (response: Response) => void = () => {};
    const secondRead = new Promise<Response>((resolve) => {
      answerSecondRead = resolve;
    });
    let examReads = 0;
    fetcher.mockImplementation((path: string, init?: RequestInit) => {
      if (path !== '/api/v1/me/exams') return respond(path, init);
      examReads += 1;
      return examReads === 1 ? Promise.resolve(jsonResponse(200, examTomorrow(10))) : secondRead;
    });
    renderApp('/today');
    await screen.findByText('10 cards reviewed');
    fireEvent.click(screen.getByRole('link', { name: 'Review 1 card' }));
    await rateTheOnlyCard();
    expect(examReads).toBe(1);
    fireEvent.click(await screen.findByRole('link', { name: 'Back to Today' }));

    expect(await screen.findByText('10 cards reviewed')).toBeDefined();
    answerSecondRead(jsonResponse(200, examTomorrow(11)));
    expect(await screen.findByText('11 cards reviewed')).toBeDefined();
    expect(examReads).toBe(2);
  });

  it('reads Today again when the browser goes back to the Today a finished review opened', async () => {
    const { fetcher } = api(ready);
    const { router } = renderApp('/review/set-1');
    await rateTheOnlyCard();
    const summaryReads = () =>
      fetcher.mock.calls.filter(([path]) => path === '/api/v1/cards/due?summaryOnly=true').length;
    fireEvent.click(await screen.findByRole('link', { name: 'Back to Today' }));
    await screen.findByRole('heading', { name: 'All caught up' });
    await waitFor(() => expect(summaryReads()).toBe(1));

    await act(() => router.navigate('/help'));
    await act(() => router.navigate(-1));

    await screen.findByRole('heading', { name: 'All caught up' });
    await waitFor(() => expect(summaryReads()).toBe(2));
  });

  it('keeps one backdrop on screen when a review hands back to Today', async () => {
    api(ready);
    renderApp('/review/set-1/start');
    await screen.findByRole('button', { name: 'Show answer' });
    const [backdrop] = document.querySelectorAll('.page-framing');
    expect(backdrop).toBeDefined();

    fireEvent.click(screen.getByRole('link', { name: 'Finish for now' }));
    await screen.findByRole('heading', { level: 1, name: 'Your review' });
    expect(document.querySelectorAll('.page-framing')).toHaveLength(1);
    expect(document.querySelector('.page-framing')).toBe(backdrop);
  });

  it('keeps an unfinished fresh review on Today across a reload and clears it when no cards remain', async () => {
    const fresh = { ...ready, dueCards: 0, newCards: 1, topics: [], topicTitle: 'Plant life' };
    const server = api(fresh);
    const started = renderApp('/review/set-1/start');
    await screen.findByRole('button', { name: 'Show answer' });
    fireEvent.click(screen.getByRole('link', { name: 'Finish for now' }));
    expect(await screen.findByRole('link', { name: 'Continue' })).toHaveProperty('pathname', '/review/set-1/start');
    expect(screen.queryByRole('heading', { name: 'No cards due today' })).toBeNull();
    started.unmount();
    const reloaded = renderApp('/today');
    const continuation = await screen.findByRole('link', { name: 'Continue' });
    const description = document.getElementById(continuation.getAttribute('aria-describedby') ?? '');
    expect(description?.querySelector('h3')?.textContent).toBe('Plant life');
    expect(server.fetcher.mock.calls.some(([path]) => path.includes('summaryOnly=true'))).toBe(true);
    reloaded.unmount();
    server.setQueue({ ...done, newCards: 0 });
    renderApp('/today');
    await screen.findByRole('heading', { name: 'All caught up' });
    expect(screen.queryByRole('link', { name: 'Continue' })).toBeNull();
    expect(localStorage.getItem('revue.paused-review.learner')).toBeNull();
  });

  it('shows the next batch on a paused Today visit with one summary request', async () => {
    localStorage.setItem('revue.paused-review.learner', 'set-1');
    const { fetcher } = api({
      ...empty,
      totalCards: 24,
      availableCards: 24,
      dueCards: 16,
      newCards: 6,
      continuation: { topicTitle: 'Plant life', dueCards: 15, newCards: 6, unintroducedCards: 8 },
      topics: [
        { id: 'set-1', title: 'Plant life', dueCards: 15 },
        { id: 'set-2', title: 'Chemistry', dueCards: 1 },
      ],
    });
    renderApp('/today');
    const continuation = await screen.findByRole('region', { name: 'Continue review' });
    expect(within(continuation).getByText('Next batch · 5 cards')).toBeDefined();
    expect(within(continuation).queryByText(/21 cards/)).toBeNull();
    expect(screen.queryByRole('region', { name: 'Up next' })).toBeNull();
    const next = within(continuation).getByRole('list', { name: 'Up next' });
    const chemistry = within(next).getByRole('link', { name: 'Chemistry' });
    expect(chemistry).toHaveProperty('pathname', '/review/set-2');
    expect(chemistry.getAttribute('aria-describedby')).toBeTruthy();
    expect(document.getElementById(chemistry.getAttribute('aria-describedby')!)?.textContent).toBe('1 due');
    expect(fetcher.mock.calls.map(([path]) => path).filter((path) => path.startsWith('/api/v1/cards/due'))).toEqual([
      '/api/v1/cards/due?summaryOnly=true&pausedTopic=set-1',
    ]);
  });

  it('keeps Continue and Up next visible while Today refreshes on return from Library', async () => {
    localStorage.setItem('revue.paused-review.learner', 'set-1');
    const otherTopic = { id: 'set-2', title: 'Chemistry', dueCards: 1 };
    const paused = { topicTitle: 'Plant life', dueCards: 0, newCards: 2 };
    const queue = { ...ready, continuation: paused, topics: [otherTopic] };
    const { fetcher } = api(queue);
    renderApp('/today');
    await screen.findByRole('link', { name: 'Continue' });

    const workspace = within(screen.getByRole('navigation', { name: 'Your workspace' }));
    fireEvent.click(workspace.getByRole('link', { name: 'Library' }));
    await screen.findByRole('heading', { name: 'Library' });
    const respond = fetcher.getMockImplementation()!;
    let finishRefresh!: (response: Response) => void;
    const refresh = new Promise<Response>((resolve) => {
      finishRefresh = resolve;
    });
    const fetchRefresh = vi.fn(() => refresh);
    fetcher.mockImplementation((path, init) =>
      path.includes('pausedTopic=set-1') ? fetchRefresh() : respond(path, init),
    );

    fireEvent.click(workspace.getByRole('link', { name: 'Today' }));
    await waitFor(() => expect(fetchRefresh).toHaveBeenCalledOnce());
    const continuation = screen.getByRole('link', { name: 'Continue' });
    expect(screen.getByText('Next batch · 2 cards')).toBeDefined();
    const next = screen.getByRole('list', { name: 'Up next' });
    expect(within(next).getByText('1 due')).toBeDefined();

    await act(async () => {
      finishRefresh(
        jsonResponse(200, {
          ...queue,
          continuation: { ...paused, newCards: 1 },
          topics: [{ ...otherTopic, dueCards: 2 }],
        }),
      );
    });
    await screen.findByText('Next batch · 1 card');
    expect(screen.getByRole('link', { name: 'Continue' })).toBe(continuation);
    expect(within(next).getByText('2 due')).toBeDefined();
  });

  it('keeps other due topics available when the combined summary fails', async () => {
    localStorage.setItem('revue.paused-review.learner', 'set-1');
    const { fetcher } = api({ ...ready, topics: [{ id: 'set-2', title: 'Chemistry', dueCards: 1 }] });
    const ordinary = fetcher.getMockImplementation()!;
    fetcher.mockImplementation((path, init) =>
      path.includes('pausedTopic=') ? Promise.resolve(jsonResponse(503)) : ordinary(path, init),
    );
    renderApp('/today');
    await screen.findByText('Your unfinished review couldn’t load');
    expect(screen.getByRole('link', { name: 'Review 1 card' })).toHaveProperty('pathname', '/review/set-2');
    expect(screen.getByRole('button', { name: 'Try again' }).className).not.toContain('glass-accent-control');
    expect(localStorage.getItem('revue.paused-review.learner')).toBe('set-1');
  });

  it("does not show another learner's paused topic or pretend a failed continuation is empty", async () => {
    localStorage.setItem('revue.paused-review.someone-else', 'set-1');
    api();
    const first = renderApp('/today');
    await screen.findByRole('heading', { name: 'No cards to review yet' });
    expect(screen.queryByRole('link', { name: 'Continue' })).toBeNull();
    first.unmount();
    localStorage.setItem('revue.paused-review.learner', 'set-1');
    const server = api({ ...ready, newCards: 1, topics: [{ id: 'set-2', title: 'Chemistry', dueCards: 1 }] });
    const ordinary = server.fetcher.getMockImplementation()!;
    server.fetcher.mockImplementation((path, init) =>
      path.includes('pausedTopic=set-1') ? Promise.resolve(jsonResponse(503)) : ordinary(path, init),
    );
    renderApp('/today');
    expect((await screen.findByRole('alert')).textContent).toContain('unfinished review couldn’t load');
    expect(screen.queryByRole('heading', { name: 'No cards due today' })).toBeNull();
    expect(localStorage.getItem('revue.paused-review.learner')).toBe('set-1');
    expect(screen.getByRole('link', { name: 'Review 1 card' })).toHaveProperty('pathname', '/review/set-2');
  });

  it('offers a retry when Cloudflare refuses Today', async () => {
    const { fetcher } = api(ready);
    const ordinary = fetcher.getMockImplementation()!;
    fetcher.mockImplementation((path, init) =>
      path.startsWith('/api/v1/cards/due') ? Promise.resolve(cloudflareRefusal()) : ordinary(path, init),
    );
    renderApp('/today');
    const retry = await screen.findByRole('button', { name: 'Try again' });
    fetcher.mockImplementation(ordinary);
    fireEvent.click(retry);
    expect(await screen.findByRole('link', { name: 'Review 1 card' })).toBeDefined();
  });

  it('offers one due topic and opens another from its row', async () => {
    const { fetcher } = api({
      ...ready,
      topics: [
        { id: 'set-1', title: 'Plant life', dueCards: 1 },
        { id: 'deck-2', title: 'Biology quiz', dueCards: 6 },
      ],
    });
    renderApp('/today');
    const next = await screen.findByRole('region', { name: 'Up next' });
    expect(within(next).getByRole('link', { name: 'Review 1 card' }).getAttribute('href')).toBe('/review/set-1');
    expect(screen.queryByRole('link', { name: 'Start with 5' })).toBeNull();
    const others = within(next).getByRole('list', { name: 'Other topics' });
    expect(within(others).queryByRole('link', { name: 'Plant life' })).toBeNull();
    expect(within(others).getByText('6 due')).toBeDefined();
    expect(within(next).queryByText(/more topic/)).toBeNull();
    fireEvent.click(within(others).getByRole('link', { name: 'Biology quiz' }));
    await screen.findByRole('button', { name: 'Show answer' });
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringMatching(/^\/api\/v1\/cards\/due\?topic=deck-2&includeNew=false$/),
      expect.anything(),
    );
  });

  it('shows only Show more topics on phones until the learner opens the list', async () => {
    stubPhoneWidth();
    localStorage.setItem('revue.paused-review.learner', 'set-1');
    api({
      ...ready,
      continuation: { topicTitle: 'Plant life', dueCards: 4, newCards: 0 },
      topics: [plantLife, genetics, anatomy, chemistry],
    });
    renderApp('/today');
    const continuation = within(await screen.findByRole('region', { name: 'Continue review' }));
    expect(continuation.getAllByRole('link').map((link) => link.textContent)).toEqual(['Continue']);
    expect(continuation.queryByRole('heading', { name: 'Up next' })).toBeNull();
    const more = continuation.getByRole('button', { name: 'Show 3 more topics' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(more.getAttribute('aria-controls')).toBeNull();

    fireEvent.click(more);
    const upNext = continuation.getByRole('list', { name: 'Up next' });
    expect(topicPaths(upNext)).toEqual(['/review/deck-2', '/review/deck-3', '/review/deck-4']);
    expect(more.textContent).toBe('Show fewer topics');
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(more.getAttribute('aria-controls')).toBe(upNext.id);

    fireEvent.click(more);
    expect(upNext.isConnected).toBe(false);
    expect(more.textContent).toBe('Show 3 more topics');
  });

  it('shows one other topic before Show more topics on tablets and desktop', async () => {
    api({ ...ready, topics: [plantLife, genetics, anatomy, chemistry] });
    renderApp('/today');
    const next = within(await screen.findByRole('region', { name: 'Up next' }));
    const others = next.getByRole('list', { name: 'Other topics' });
    expect(topicPaths(others)).toEqual(['/review/deck-2']);
    const more = next.getByRole('button', { name: 'Show 2 more topics' });
    expect(more.getAttribute('aria-controls')).toBe(others.id);

    fireEvent.click(more);
    expect(topicPaths(others)).toEqual(['/review/deck-2', '/review/deck-3', '/review/deck-4']);
    fireEvent.click(more);
    expect(topicPaths(others)).toEqual(['/review/deck-2']);
  });

  it.each([
    { screenSize: 'phones', stubWidth: stubPhoneWidth, firstNewTopic: 'Genetics' },
    { screenSize: 'tablets and desktop', stubWidth: () => undefined, firstNewTopic: 'Anatomy' },
  ])('moves keyboard focus to the first new topic on $screenSize', async ({ stubWidth, firstNewTopic }) => {
    stubWidth();
    api({ ...ready, topics: [plantLife, genetics, anatomy, chemistry] });
    renderApp('/today');
    const next = within(await screen.findByRole('region', { name: 'Up next' }));
    const toggle = next.getByRole('button', { name: /more topics/ });
    const keyboardClick = { detail: 0 };
    const tap = { detail: 1 };

    toggle.focus();
    fireEvent.click(toggle, keyboardClick);
    expect(document.activeElement).toBe(next.getByRole('link', { name: firstNewTopic }));

    toggle.focus();
    fireEvent.click(toggle, keyboardClick);
    expect(document.activeElement).toBe(toggle);

    fireEvent.click(toggle, tap);
    expect(document.activeElement).toBe(toggle);
  });

  it.each([
    { screenSize: 'phones', stubWidth: stubPhoneWidth, otherTopics: [genetics] },
    { screenSize: 'tablets and desktop', stubWidth: () => undefined, otherTopics: [genetics, anatomy] },
  ])('never hides a single topic behind the button on $screenSize', async ({ stubWidth, otherTopics }) => {
    stubWidth();
    api({ ...ready, topics: [plantLife, ...otherTopics] });
    renderApp('/today');
    const next = within(await screen.findByRole('region', { name: 'Up next' }));
    expect(topicPaths(next.getByRole('list', { name: 'Other topics' }))).toEqual(
      otherTopics.map(({ id }) => `/review/${id}`),
    );
    expect(next.queryByRole('button', { name: /more topics/ })).toBeNull();
  });

  it('moves focus to the last topic when a wider screen no longer needs Show more topics', async () => {
    const leavePhoneWidth = stubPhoneWidth();
    api({ ...ready, topics: [plantLife, genetics, anatomy] });
    renderApp('/today');
    const next = within(await screen.findByRole('region', { name: 'Up next' }));
    const more = next.getByRole('button', { name: 'Show 2 more topics' });
    more.focus();
    act(leavePhoneWidth);
    expect(more.isConnected).toBe(false);
    expect(document.activeElement).toBe(next.getByRole('link', { name: 'Anatomy' }));
  });

  it('shows recent study days when the learner is caught up', async () => {
    const studyDays = [
      { date: '2026-11-08', studied: false },
      { date: '2026-11-09', studied: true },
      { date: '2026-11-10', studied: false },
      { date: '2026-11-11', studied: false },
      { date: '2026-11-12', studied: false },
      { date: '2026-11-13', studied: true },
      { date: '2026-11-14', studied: false },
    ];
    api({ ...done, studyDays });
    renderApp('/today');
    expect(await screen.findByRole('heading', { name: 'All caught up' })).toBeDefined();
    expect(screen.getAllByText(/, studied$/)).toHaveLength(2);
  });

  it('lists only the last seven study days', async () => {
    const studyDays = Array.from({ length: 30 }, (_, index) => ({
      date: `2026-11-${String(index + 1).padStart(2, '0')}`,
      studied: index % 2 === 0,
    }));
    api({ ...done, studyDays });
    renderApp('/today');
    await screen.findByRole('list', { name: 'Recent study days' });
    expect(screen.getAllByText(/, studied$/)).toHaveLength(3);
  });

  it.each(['2026-11-14', null])('celebrates completed reviews with next date %s', async (nextReviewDate) => {
    api({ ...done, nextReviewDate, studyDays: [{ date: '2026-11-13', studied: true }] });
    renderApp('/today');
    const celebration = await screen.findByRole('region', { name: 'Nice work today!' });
    expect(within(celebration).queryByText(/complete/)).toBeNull();
    expect(within(celebration).getByRole('link', { name: 'Open Library' }).getAttribute('href')).toBe('/library');
    if (nextReviewDate) {
      expect(within(celebration).getByText('Saturday, Nov 14').getAttribute('datetime')).toBe(nextReviewDate);
    } else {
      expect(within(celebration).queryByText('Next review')).toBeNull();
    }
  });

  it('celebrates completed scheduled reviews while new cards are available in Library', async () => {
    api({ ...done, newCards: 2, unintroducedCards: 3, studyDays: [{ date: '2026-11-13', studied: true }] });
    renderApp('/today');
    const celebration = await screen.findByRole('region', { name: 'Nice work today!' });
    expect(within(celebration).getByText(/^Scheduled reviews complete\./)).toBeDefined();
    expect(within(celebration).getByRole('link', { name: 'Open Library' }).getAttribute('href')).toBe('/library');
    expect(within(celebration).queryByText('Next review')).toBeNull();
  });

  it('keeps the continuation for tomorrow when the daily new-card allowance is exhausted', async () => {
    localStorage.setItem('revue.paused-review.learner', 'set-1');
    const server = api({ ...done, newCards: 0, unintroducedCards: 4 });
    const today = renderApp('/today');
    await screen.findByRole('heading', { name: 'All caught up' });
    expect(screen.queryByRole('link', { name: 'Continue' })).toBeNull();
    expect(localStorage.getItem('revue.paused-review.learner')).toBe('set-1');
    today.unmount();
    server.setQueue({ ...ready, dueCards: 0, newCards: 4, unintroducedCards: 4, topics: [], topicTitle: 'Plant life' });
    renderApp('/today');
    expect(await screen.findByRole('link', { name: 'Continue' })).toBeDefined();
  });

  it('offers Library in place of a topic picker when there are only new cards', async () => {
    api({ ...ready, dueCards: 0, newCards: 1, topics: [] });
    renderApp('/today');
    await screen.findByRole('heading', { name: 'No cards due today' });
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Review 1 card' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Open Library' }).getAttribute('href')).toBe('/library');
  });

  it.each(['confirmed', 'lost'])(
    'refreshes Today when a rating settles after leaving the batch (%s response)',
    async (response) => {
      let finish: (() => void) | undefined;
      const fixture = api(
        ready,
        (input) =>
          new Promise<Response>((resolve, reject) => {
            finish = () => {
              fixture.setQueue(done);
              if (response === 'lost') reject(new TypeError('lost response'));
              else resolve(jsonResponse(200, { cardId: card.id, requestId: input.requestId, scheduleVersion: 1 }));
            };
          }),
      );
      renderApp('/review/set-1/start');
      fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
      fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
      await waitFor(() => expect(finish).toBeDefined());
      fireEvent.click(screen.getByRole('link', { name: 'Finish for now' }));
      await screen.findByRole('region', { name: 'Continue review' });

      await act(async () => finish!());
      expect(await screen.findByRole('heading', { name: 'All caught up' })).toBeDefined();
      expect(screen.queryByRole('region', { name: 'Up next' })).toBeNull();
    },
  );

  it('marks deck pages stale when a rating settles, so a deck read before it refreshes', async () => {
    api(ready);
    const { queryClient } = renderApp('/review/set-1/start');
    await screen.findByRole('button', { name: 'Show answer' });
    const deckPage = deckKeys.cardPage('learner', '7', {});
    queryClient.setQueryData(deckPage, { pages: [], pageParams: [] });
    await rateTheOnlyCard();
    await waitFor(() => expect(queryClient.getQueryState(deckPage)?.isInvalidated).toBe(true));
  });

  it('replaces an unfinished Today read when the rating settles and ignores its late response', async () => {
    let finish: (() => void) | undefined;
    const { fetcher } = api(
      ready,
      (input) =>
        new Promise<Response>((resolve) => {
          finish = () =>
            resolve(jsonResponse(200, { cardId: card.id, requestId: input.requestId, scheduleVersion: 1 }));
        }),
    );
    const respond = fetcher.getMockImplementation()!;
    let finishOldRead: (() => void) | undefined;
    let queueReads = 0;
    fetcher.mockImplementation((path, init) => {
      if (path.startsWith('/api/v1/cards/due') && ++queueReads === 2) {
        return new Promise<Response>((resolve) => {
          finishOldRead = () => resolve(jsonResponse(200, ready));
        });
      }
      return respond(path, init);
    });
    renderApp('/review/set-1/start');
    fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    await waitFor(() => expect(finish).toBeDefined());
    fireEvent.click(screen.getByRole('link', { name: 'Finish for now' }));
    await waitFor(() => expect(finishOldRead).toBeDefined());

    await act(async () => finish!());
    await screen.findByRole('heading', { name: 'All caught up' });
    await act(async () => finishOldRead!());
    expect(screen.getByRole('heading', { name: 'All caught up' })).toBeDefined();
    expect(screen.queryByRole('region', { name: 'Up next' })).toBeNull();
  });

  it('explains that new cards wait for tomorrow when Start finds the daily limit used up', async () => {
    api({ ...done, newCards: 0, unintroducedCards: 4, topicTitle: 'Plant life' });
    renderApp('/review/set-1/start');
    expect(await screen.findByRole('heading', { name: 'Daily new-card limit reached' })).toBeDefined();
    expect(screen.getByText('Plant life', { exact: true })).toBeDefined();
    expect(screen.getByText('You can start this topic’s new cards tomorrow.')).toBeDefined();
  });

  it('refreshes an empty batch when a saved daily limit makes cards available', async () => {
    const server = api({ ...done, unintroducedCards: 4, topicTitle: 'Plant life' });
    const { queryClient } = renderApp('/review/set-1/start');
    await screen.findByRole('heading', { name: 'Daily new-card limit reached' });

    server.setQueue(ready);
    await act(() => queryClient.invalidateQueries({ queryKey: reviewKeys.all }));
    expect(await screen.findByRole('heading', { name: card.question })).toBeDefined();
  });

  it('says no cards are ready when a due review finds none', async () => {
    api({ ...done, newCards: 0, unintroducedCards: 4, topicTitle: 'Plant life' });
    renderApp('/review/set-1');
    expect(await screen.findByRole('heading', { name: 'No cards ready right now' })).toBeDefined();
    expect(screen.getByText('Plant life', { exact: true })).toBeDefined();
    fireEvent.click(screen.getByRole('link', { name: 'Back to Today' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Your review' })).toBeDefined();
  });

  it('returns to sign-in when the tab-return session check reports an expired session', async () => {
    const { fetcher } = api(ready);
    const respond = fetcher.getMockImplementation()!;
    renderApp('/review/set-1/start');
    await screen.findByLabelText('Your answer (optional)');
    fetcher.mockImplementation((path, init) => {
      if (path.startsWith('/api/v1/cards/due') || path === '/api/v1/me') return Promise.resolve(jsonResponse(401));
      if (path === '/api/v1/auth/session') return Promise.resolve(jsonResponse(200, { signedIn: false }));
      return respond(path, init);
    });
    using clock = vi.spyOn(Date, 'now');
    clock.mockReturnValue(Date.now() + 30_000);
    fireEvent.blur(window);
    fireEvent.focus(window);
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeDefined();
    expect(screen.queryByRole('heading', { name: card.question })).toBeNull();
  });

  it('keeps the draft and exact retry on tab return without fetching an unused queue', async () => {
    const inputs: RatingRequest[] = [];
    const { fetcher } = api(ready, async (input) => {
      inputs.push(input);
      if (inputs.length === 1) throw new TypeError('lost response');
      return jsonResponse(200, { cardId: card.id, requestId: input.requestId, scheduleVersion: 1 });
    });
    renderApp('/review/set-1/start');
    fireEvent.change(await screen.findByLabelText('Your answer (optional)'), {
      target: { value: 'Keep this answer through a tab return' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    await screen.findByRole('button', { name: 'Retry rating' });

    const queueReads = fetcher.mock.calls.filter(([path]) => path.startsWith('/api/v1/cards/due')).length;
    try {
      await act(async () => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
        fireEvent.blur(window);
        fireEvent.focus(window);
      });
      expect(fetcher.mock.calls.filter(([path]) => path.startsWith('/api/v1/cards/due'))).toHaveLength(queueReads);
    } finally {
      focusManager.setFocused(undefined);
    }

    expect(screen.getByRole('button', { name: 'Retry rating' })).toBeDefined();
    expect(screen.getByRole('heading', { name: card.answer })).toBeDefined();
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('0');
    fireEvent.click(screen.getByRole('button', { name: 'Back to question' }));
    expect(screen.getByText('Keep this answer through a tab return', { selector: 'p' })).toBeDefined();
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to answer' }));
    expect(inputs).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Retry rating' }));
    await screen.findByText('1 card reviewed');
    expect(inputs).toHaveLength(2);
    expect(inputs[1]).toEqual(inputs[0]);
  });

  it('advances batch progress only after the rating is confirmed', async () => {
    let confirm: (() => void) | undefined;
    api(
      {
        ...ready,
        totalCards: 2,
        availableCards: 2,
        newCards: 2,
        cards: [card, { ...card, id: '24', question: 'What do roots absorb?' }],
      },
      (input) =>
        new Promise<Response>((resolve) => {
          confirm = () =>
            resolve(jsonResponse(200, { cardId: card.id, requestId: input.requestId, scheduleVersion: 1 }));
        }),
    );
    renderApp('/review/set-1/start');
    const progress = await screen.findByRole('progressbar', { name: 'Batch progress' });
    expect(progress.getAttribute('value')).toBe('0');
    expect(progress.getAttribute('max')).toBe('2');
    expect(screen.queryByText('Try to remember')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show answer' }));
    expect(progress.getAttribute('value')).toBe('0');
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    await screen.findByText('Saving your rating…');
    expect(progress.getAttribute('value')).toBe('0');
    confirm!();
    await screen.findByRole('heading', { name: 'What do roots absorb?' });
    expect(progress.getAttribute('value')).toBe('1');
    expect(screen.getByLabelText('Your answer (optional)')).toHaveProperty('value', '');
  });

  it('fetches the form token once the cards show, so the first rating goes out without waiting for it', async () => {
    const { fetcher } = api(ready);
    const requests = (path: string) => fetcher.mock.calls.filter(([requested]) => requested === path).length;
    renderApp('/review/set-1/start');
    await screen.findByRole('button', { name: 'Show answer' });
    await waitFor(() => expect(requests('/api/v1/auth/csrf')).toBe(1));
    expect(requests('/api/v1/reviews/23')).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    await screen.findByRole('heading', { name: '1 card reviewed' });

    expect(requests('/api/v1/reviews/23')).toBe(1);
    expect(requests('/api/v1/auth/csrf')).toBe(1);
  });

  it('starts a fresh batch on Continue while keeping the total confirmed reviews', async () => {
    const { fetcher } = api(ready);
    const respond = fetcher.getMockImplementation()!;
    const nextCard = { ...card, id: '24', question: 'What do roots absorb?' };
    let queue = ready;
    fetcher.mockImplementation(async (path, init) => {
      if (path.startsWith('/api/v1/cards/due')) return jsonResponse(200, queue);
      if (path === '/api/v1/reviews/24') {
        const input = requestBodyJson(init) as RatingRequest;
        queue = done;
        return jsonResponse(200, { cardId: nextCard.id, requestId: input.requestId, scheduleVersion: 1 });
      }
      const response = await respond(path, init);
      if (path === '/api/v1/reviews/23') queue = { ...ready, cards: [nextCard] };
      return response;
    });
    renderApp('/review/set-1/start');
    fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    await screen.findByRole('heading', { name: '1 card reviewed' });
    expect(await screen.findByText('1 card remains in Plant life')).toBeDefined();
    fireEvent.click(await screen.findByRole('button', { name: 'Review 1 card' }));
    await screen.findByRole('heading', { name: nextCard.question });
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('0');
    expect(screen.getByLabelText('Your answer (optional)')).toHaveProperty('value', '');
    fireEvent.click(screen.getByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    await screen.findByRole('heading', { name: '2 cards reviewed' });
    expect(await screen.findByText('Review complete for Plant life')).toBeDefined();
  });

  it('first shows the completion card with Up next when both summaries arrive quickly', async () => {
    const { fetcher } = api(ready);
    const respond = fetcher.getMockImplementation()!;
    let releaseToday!: (response: Response) => void;
    const todayResponse = new Promise<Response>((resolve) => {
      releaseToday = resolve;
    });
    let todayRequested = false;
    fetcher.mockImplementation((path, init) => {
      if (path.startsWith('/api/v1/cards/due') && path.includes('summaryOnly=true') && !path.includes('topic=')) {
        todayRequested = true;
        return todayResponse;
      }
      return respond(path, init);
    });
    renderApp('/review/set-1/start');
    fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    await waitFor(() => expect(todayRequested).toBe(true));
    expect(screen.queryByRole('heading', { name: 'Nice work!' })).toBeNull();
    expect(screen.getByText(card.answer)).toBeDefined();
    await act(async () => {
      releaseToday(
        jsonResponse(200, { ...done, dueCards: 2, topics: [{ id: 'set-2', title: 'Weather', dueCards: 2 }] }),
      );
    });
    await screen.findByRole('heading', { name: 'Nice work!' });
    expect(
      within(screen.getByRole('region', { name: 'Up next' })).getByRole('link', { name: 'Review 2 cards' }),
    ).toBeDefined();
    expect(screen.getAllByRole('link', { name: 'Back to Today' })).toHaveLength(1);
  });

  it.each(['loading', 'failed'])('keeps an exit when the completion queue is $0', async (state) => {
    const { fetcher } = api(ready);
    const respond = fetcher.getMockImplementation()!;
    let queueReads = 0;
    fetcher.mockImplementation((path, init) => {
      if (path.startsWith('/api/v1/cards/due') && ++queueReads > 1) {
        return state === 'loading' ? new Promise<Response>(() => {}) : Promise.resolve(jsonResponse(503));
      }
      return respond(path, init);
    });
    renderApp('/review/set-1/start');
    fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    if (state === 'loading') await screen.findByText('Checking your remaining cards…', undefined, { timeout: 3000 });
    else await screen.findByRole('alert');
    expect(screen.getByRole('heading', { name: '1 card reviewed' })).toBeDefined();
    const exit = screen.getByRole('link', { name: 'Back to Today' });
    expect(screen.queryByRole('link', { name: 'Finish for now' })).toBeNull();
    fireEvent.click(exit);
    expect(await screen.findByRole('heading', { name: 'Your review' })).toBeDefined();
    expect(fetcher.mock.calls.filter(([path]) => path.includes('/reviews/'))).toHaveLength(1);
  });

  it.each([
    { reveal: 'Show answer', mode: 'ANSWERED', rating: /^Good:/ },
    { reveal: 'I don’t know', mode: 'SHOWN', rating: /^Finish batch$/ },
  ])(
    'preserves the $mode attempt and shows the draft only after an answer attempt',
    async ({ reveal, mode, rating }) => {
      const { fetcher } = api(ready);
      renderApp('/review/set-1/start');
      const question = await screen.findByRole('heading', { name: card.question });
      fireEvent.change(screen.getByLabelText('Your answer (optional)'), { target: { value: 'My first recall' } });
      fireEvent.click(question);
      expect(screen.queryByRole('heading', { name: card.answer })).toBeNull();
      expect(screen.queryByRole('button', { name: rating })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: reveal }));
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: card.answer }));
      expect(screen.queryByRole('heading', { name: card.question })).toBeNull();
      expect(screen.queryByText('My first recall', { selector: 'p' }) !== null).toBe(mode === 'ANSWERED');
      if (mode === 'ANSWERED') {
        expect(within(screen.getByRole('region', { name: 'Answer' })).getByText('My first recall')).toBeDefined();
      }
      const ratingAction = screen.getByRole('button', { name: rating });
      fireEvent.click(screen.getByRole('button', { name: 'Back to question' }));
      expect(document.activeElement).toBe(question);
      expect(screen.queryByRole('region', { name: 'Answer' })).toBeNull();
      expect(screen.queryByRole('textbox')).toBeNull();
      expect(screen.getByRole('button', { name: rating })).toBe(ratingAction);
      expect(screen.queryByRole('button', { name: 'I don’t know' })).toBeNull();
      expect(fetcher.mock.calls.filter(([path]) => path.includes('/reviews/'))).toHaveLength(0);
      fireEvent.click(ratingAction);
      await screen.findByText('1 card reviewed');
      const ratingInit = fetcher.mock.calls.find(([path]) => path.includes('/reviews/'))?.[1];
      expect(requestBodyJson(ratingInit)).toMatchObject({ attemptMode: mode });
      expect(requestBodyText(ratingInit)).not.toContain('My first recall');
    },
  );

  it('keeps every line of the draft on the answer face with card details still available', async () => {
    const detailCard = {
      ...card,
      explanation: 'Plants use water for photosynthesis.',
      memoryHook: 'Think about watering a plant.',
    };
    api({ ...ready, cards: [detailCard] });
    renderApp('/review/set-1/start');
    const draft = 'First line\nSecond line\nThird line\nFourth line';
    fireEvent.change(await screen.findByLabelText('Your answer (optional)'), { target: { value: draft } });
    fireEvent.click(screen.getByRole('button', { name: 'Show answer' }));
    const answer = screen.getByRole('region', { name: 'Answer' });
    expect(within(answer).getByRole('heading', { name: 'Water' })).toBeDefined();
    const response = within(answer).getByText('First line Second line Third line Fourth line', { exact: true });
    expect(response.textContent).toBe(draft);
    expect(screen.queryByRole('dialog')).toBeNull();
    const detailsButton = screen.getByRole('button', { name: 'Card details' });
    expect(answer.contains(detailsButton)).toBe(false);
    expect(screen.queryByRole('button', { name: 'Compare with your answer' })).toBeNull();
    fireEvent.click(detailsButton);
    const details = within(screen.getByRole('dialog', { name: 'Card details' }));
    expect(details.getByRole('heading', { name: 'Tip to remember' })).toBeDefined();
    expect(details.getByRole('heading', { name: 'Explanation' })).toBeDefined();
  });

  it('keeps an over-limit paste out of the draft and reveals the full 175 characters inside the card', async () => {
    api(ready);
    renderApp('/review/set-1/start');
    const field = await screen.findByLabelText<HTMLTextAreaElement>('Your answer (optional)');
    expect(field.maxLength).toBe(175);
    const draft = 'A learner’s answer with enough text to reach its limit. '.repeat(4).slice(0, 175);
    fireEvent.change(field, { target: { value: draft } });
    expect(screen.getByText('175 of 175 characters')).toBeDefined();

    field.setSelectionRange(174, 175);
    expect(fireEvent.paste(field, { clipboardData: { getData: () => 'x' } })).toBe(true);
    expect(fireEvent.paste(field, { clipboardData: { getData: () => 'xy' } })).toBe(false);
    expect(screen.getAllByRole('status').map((status) => status.textContent)).toContain(
      'Shorten the pasted text to fit 175 characters.',
    );
    expect(field.value).toBe(draft);

    fireEvent.click(screen.getByRole('button', { name: 'Show answer' }));
    const answer = within(screen.getByRole('region', { name: 'Answer' }));
    expect(answer.getByText('Reference', { exact: true })).toBeDefined();
    expect(answer.getByText('Your response', { exact: true })).toBeDefined();
    expect(answer.getByText(draft.trim())).toBeDefined();
  });

  it.each(['/', '/sign-in', '/join', '/i', '/register'])('opens Today from the signed-in entry %s', async (path) => {
    const { fetcher } = api();
    const respond = fetcher.getMockImplementation()!;
    fetcher.mockImplementation(async (url, init) =>
      url === '/api/v1/me/exams'
        ? jsonResponse(200, { ...examTomorrow(0), exams: [], choices: [] })
        : respond(url, init),
    );
    renderApp(path);
    expect(await screen.findByRole('heading', { name: 'Your review' })).toBeDefined();
    expect(await screen.findByText('No cards to review yet')).toBeDefined();
    expect(screen.queryByText('All caught up')).toBeNull();
    expect(screen.getByRole('link', { name: 'Browse reviewers' }).getAttribute('href')).toBe('/published');
    expect(screen.getByRole('link', { name: 'Revue' }).getAttribute('href')).toBe('/today');
    fireEvent.click(screen.getByRole('link', { name: 'Account' }));
    expect(await screen.findByRole('heading', { name: 'Your account' })).toBeDefined();
  });

  it('keeps unknown writes unconfirmed and retries the same payload without sending typed recall', async () => {
    const inputs: RatingRequest[] = [];
    const { fetcher } = api(ready, async (input) => {
      inputs.push(input);
      if (inputs.length === 1) throw new TypeError('lost response');
      return jsonResponse(200, { cardId: '23', requestId: input.requestId, scheduleVersion: 1 });
    });
    using clock = vi.spyOn(performance, 'now');
    clock.mockReturnValue(0);
    renderApp('/review/set-1/start');
    fireEvent.change(await screen.findByLabelText('Your answer (optional)'), {
      target: { value: 'private recall draft' },
    });
    expect(screen.queryByRole('heading', { name: 'Water' })).toBeNull();
    clock.mockReturnValue(4_000);
    fireEvent.click(screen.getByRole('button', { name: 'Show answer' }));
    clock.mockReturnValue(9_000);
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'We couldn’t confirm your rating. Retry to check and save it safely.',
    );
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('0');
    expect(screen.queryByText('1 card reviewed')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to question' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to answer' }));
    clock.mockReturnValue(60_000);
    fireEvent.click(screen.getByRole('button', { name: 'Retry rating' }));
    expect(await screen.findByText('1 card reviewed')).toBeDefined();
    expect(await screen.findByText('Review complete for Plant life')).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Finish for now' })).toBeNull();
    expect(screen.getAllByRole('link', { name: 'Back to Today' })).toHaveLength(1);
    expect(inputs).toHaveLength(2);
    expect(inputs[1]).toEqual(inputs[0]);
    expect(inputs[0]).toEqual({
      rating: 'GOOD',
      attemptMode: 'ANSWERED',
      requestId: expect.any(String),
      expectedVersion: 0,
      contentVersion: 1,
      revealMs: 4_000,
      ratingMs: 5_000,
      answerTyped: true,
    });
    expect(JSON.stringify(fetcher.mock.calls)).not.toContain('private recall draft');
  });

  it('keeps a rating that Cloudflare refused, and saves it once on the retry', async () => {
    const inputs: RatingRequest[] = [];
    api(ready, async (input) => {
      inputs.push(input);
      if (inputs.length === 1) return cloudflareRefusal();
      return jsonResponse(200, { cardId: '23', requestId: input.requestId, scheduleVersion: 1 });
    });
    renderApp('/review/set-1/start');
    fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'We couldn’t confirm your rating. Retry to check and save it safely.',
    );
    expect(screen.getByRole('progressbar').getAttribute('value')).toBe('0');
    fireEvent.click(screen.getByRole('button', { name: 'Retry rating' }));
    expect(await screen.findByText('1 card reviewed')).toBeDefined();
    expect(inputs).toHaveLength(2);
    expect(inputs[1]).toEqual(inputs[0]);
  });

  it('records seeing the answer first only as a miss and never rates on reveal', async () => {
    const { fetcher } = api(ready);
    renderApp('/review/set-1/start');
    const dontKnow = await screen.findByRole('button', { name: 'I don’t know' });
    expect(
      within(dontKnow.parentElement!)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['I don’t know', 'Show answer']);
    fireEvent.click(dontKnow);
    expect(screen.queryByRole('button', { name: /^Good:/ })).toBeNull();
    expect(fetcher.mock.calls.filter(([path]) => path.includes('/reviews/'))).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Finish batch' }));
    await screen.findByText('1 card reviewed');
    const ratingInit = fetcher.mock.calls.find(([path]) => path.includes('/reviews/'))?.[1];
    expect(requestBodyJson(ratingInit)).toMatchObject({
      rating: 'AGAIN',
      attemptMode: 'SHOWN',
      revealMs: expect.any(Number),
      ratingMs: expect.any(Number),
      answerTyped: false,
    });
  });

  it('saves no miss on the next card when a rating is tapped twice', async () => {
    const next = { ...card, id: '2', question: 'What do roots take in?' };
    const { fetcher } = api({ ...ready, cards: [card, next] });
    renderApp('/review/set-1/start');
    fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
    await doubleTap(screen.getByRole('button', { name: /^Good:/ }), async () => {
      await screen.findByRole('heading', { name: next.question });
      return screen.getByRole('button', { name: 'I don’t know' });
    });

    expect(screen.getByRole('button', { name: 'Show answer' })).toBeDefined();
    expect(fetcher.mock.calls.filter(([path]) => path.includes('/reviews/'))).toHaveLength(1);
  });

  it('leaves an unresolved rating and reloads from authoritative state without replay storage', async () => {
    const fixture = api(ready, async () => {
      throw new TypeError('offline');
    });
    renderApp('/review/set-1/start');
    fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    await screen.findByRole('button', { name: 'Retry rating' });
    fixture.setQueue(done);
    fireEvent.click(screen.getByRole('link', { name: 'Finish for now' }));
    expect(await screen.findByText('All caught up')).toBeDefined();
    expect(fixture.fetcher.mock.calls.filter(([path]) => path.includes('/reviews/'))).toHaveLength(1);
  });

  it('shows an edited card again and saves only the rating of its updated text', async () => {
    const edited = { ...card, question: 'What do plants need most?', contentVersion: 2 };
    const sent: RatingRequest[] = [];
    api(ready, async (input) => {
      sent.push(input);
      if (sent.length === 1) return jsonResponse(409, { reason: 'CONTENT_CHANGED', card: edited });
      return jsonResponse(200, { cardId: '23', requestId: input.requestId, scheduleVersion: 1 });
    });
    renderApp('/review/set-1/start');
    fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));

    expect(await screen.findByRole('heading', { name: 'What do plants need most?' })).toBeDefined();
    expect(screen.getByRole('status').textContent).toBe(
      'This card was edited. Your rating wasn’t saved, so try the updated question.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));

    expect(await screen.findByText('1 card reviewed')).toBeDefined();
    expect(sent.map((input) => input.contentVersion)).toEqual([1, 2]);
    expect(sent[1].requestId).not.toBe(sent[0].requestId);
  });

  it('names cards due in other topics from the full Today summary once this topic is caught up', async () => {
    const otherTopic = { id: 'set-2', title: 'Weather', dueCards: 2 };
    const lastTopic = { id: 'deck-4', title: 'Biology quiz', dueCards: 1 };
    finishTopic(done, { ...done, dueCards: 3, topics: [otherTopic, lastTopic], nextReviewDate: '2026-11-13' });
    await rateTheOnlyCard();
    expect(await screen.findByText('3 cards are due in other topics.')).toBeDefined();
    const upNext = screen.getByRole('region', { name: 'Up next' });
    expect(within(upNext).getByRole('heading', { name: 'Weather' })).toBeDefined();
    expect(within(upNext).getByRole('link', { name: 'Review 2 cards' }).getAttribute('href')).toBe('/review/set-2');
    expect(screen.queryByText(/^Next review/)).toBeNull();
  });

  it.each([
    ['only the finished topic', [{ id: 'set-1', title: 'Plant life', dueCards: 2 }], null],
    [
      'the finished topic and another',
      [
        { id: 'set-1', title: 'Plant life', dueCards: 1 },
        { id: 'set-2', title: 'Weather', dueCards: 2 },
      ],
      '2 cards are due in other topics.',
    ],
  ])('leaves the finished topic out of the other-topic count when %s is due', async (_, topics, message) => {
    const dueCards = topics.reduce((total, topic) => total + topic.dueCards, 0);
    const afterTodayAnswers = finishTopic(done, { ...done, dueCards, topics, nextReviewDate: '2026-11-13' });
    await rateTheOnlyCard();
    await afterTodayAnswers();
    if (message) expect(screen.getByText(message)).toBeDefined();
    else {
      expect(screen.queryByText(/^Next review|due in/)).toBeNull();
      expect(screen.queryByRole('region', { name: 'Up next' })).toBeNull();
    }
  });

  it('turns the day card over at the first finish of the day and keeps it small at the next one', async () => {
    async function rateOneCard() {
      fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
      fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    }
    finishTopic({ ...ready, daysStudied: 23 }, ready);
    await rateOneCard();
    const summary = (await screen.findByRole('heading', { name: 'Day 23 is yours!' })).closest('[data-turning]');
    expect(summary).not.toBeNull();
    expect(screen.queryByText(/^You get a card for every day/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Review 1 card' }));
    await rateOneCard();
    const nextFinish = await screen.findByRole('heading', { name: 'Nice work!' });
    expect(nextFinish.closest('[data-turning]')).toBeNull();
    expect(nextFinish.closest('.is-quiet')?.querySelector('.day-card')?.textContent).toBe('Day23Sunset');
  });

  it('gives a milestone the finish once that day, and names the new day card below it', async () => {
    const progress = {
      today: '2026-11-13',
      cards: 60,
      keepers: 30,
      keepersBeforeToday: 29,
      aces: 0,
      acesBeforeToday: 0,
      allAces: 0,
      allAcesBeforeToday: 0,
    };
    async function rateOneCard() {
      fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
      fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    }
    finishTopic({ ...ready, daysStudied: 23, progress }, ready);
    await rateOneCard();
    const title = await screen.findByRole('heading', { name: 'This deck turned gold!' });
    expect(title.closest('[data-milestone-turning]')).not.toBeNull();
    expect(screen.getByText('Half of its cards can now wait a week or more for a review.')).toBeDefined();
    expect(screen.getByText('Day 23 is yours too.')).toBeDefined();
    expect(document.querySelector('.milestone-front')?.textContent).toBe('Keepers30of 60');
    const focused = screen.getByRole('heading', { name: '1 card reviewed' });
    expect(document.getElementById(focused.getAttribute('aria-describedby')!)).toBe(title);

    fireEvent.click(screen.getByRole('button', { name: 'Review 1 card' }));
    await rateOneCard();
    expect(await screen.findByRole('heading', { name: 'Nice work!' })).toBeDefined();
    expect(document.querySelector('.milestone-stage')).toBeNull();
  });

  it('waits for a slow day count, so the day card still leads the finish', async () => {
    const { fetcher } = api(ready);
    const respond = fetcher.getMockImplementation()!;
    let rated = false;
    fetcher.mockImplementation(async (path, init) => {
      if (path.startsWith('/api/v1/reviews/')) rated = true;
      if (!rated || !path.startsWith('/api/v1/cards/due')) return respond(path, init);
      await new Promise((resolve) => setTimeout(resolve, 600));
      return jsonResponse(200, path.includes('topic=') ? { ...done, daysStudied: 23 } : doneForToday);
    });
    renderApp('/review/set-1/start');
    await rateTheOnlyCard();
    await screen.findByRole('heading', { name: '1 card reviewed' }, { timeout: 2000 });
    expect(screen.getByRole('heading', { name: 'Day 23 is yours!' })).toBeDefined();
    expect(document.querySelector('.day-card-tag')?.textContent).toBe('SatNov 14');
  });

  it('shows the day card with the note when the last card was refused after a saved one', async () => {
    const second = { ...card, id: '24', question: 'What do roots do?' };
    const { fetcher } = api({ ...ready, dueCards: 2, cards: [card, second] });
    const respond = fetcher.getMockImplementation()!;
    let refused = false;
    fetcher.mockImplementation(async (path, init) => {
      if (path === '/api/v1/reviews/24') {
        refused = true;
        return jsonResponse(409, { reason: 'NOT_DUE' });
      }
      if (!refused || !path.startsWith('/api/v1/cards/due')) return respond(path, init);
      return jsonResponse(200, path.includes('topic=') ? { ...done, daysStudied: 23 } : doneForToday);
    });
    renderApp('/review/set-1/start');
    for (const { question } of [card, second]) {
      await screen.findByRole('heading', { name: question });
      fireEvent.click(screen.getByRole('button', { name: 'Show answer' }));
      fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    }
    expect(await screen.findByRole('heading', { name: 'Day 23 is yours!' })).toBeDefined();
    expect(screen.getByText(/already reviewed or changed in another tab/)).toBeDefined();
  });

  it('says cards are ready tomorrow when only the daily limit holds new cards back', async () => {
    finishTopic({ ...done, daysStudied: 5 }, { ...doneForToday, unintroducedCards: 60, nextReviewDate: '2026-11-21' });
    await rateTheOnlyCard();
    expect(await screen.findByText('Day 6 is next. Cards are ready Saturday, Nov 14.')).toBeDefined();
  });

  it('explains the first day card and says when the next one is ready', async () => {
    finishTopic({ ...done, daysStudied: 1 }, doneForToday);
    await rateTheOnlyCard();
    expect(await screen.findByRole('heading', { name: 'Day 1 is yours!' })).toBeDefined();
    expect(
      screen.getByText('You get a card for every day you review. Skip a day and you keep them all.'),
    ).toBeDefined();
    expect(screen.getByText('Day 2 is next. Cards are ready Saturday, Nov 14.')).toBeDefined();
    expect(screen.queryByText(/^Next review/)).toBeNull();
  });

  it('takes the next review date from the full Today summary, not from the finished topic', async () => {
    finishTopic({ ...done, nextReviewDate: '2026-11-20' }, doneForToday);
    await rateTheOnlyCard();
    const next = await screen.findByText(/^Next review/);
    expect(next.textContent).toContain('Nov 14');
  });

  it.each([
    ['no review is scheduled', { ...done, nextReviewDate: null }],
    ['only new cards are waiting', { ...done, newCards: 4 }],
  ])('makes no overall claim when %s', async (_, today) => {
    const afterTodayAnswers = finishTopic(done, today);
    await rateTheOnlyCard();
    await afterTodayAnswers();
    expect(screen.queryByText(/^Next review|due in/)).toBeNull();
  });

  it('hides the overall due count when a later refresh of the Today summary fails', async () => {
    let todayAnswer: TodayAnswer = { ...done, dueCards: 2, topics: [{ id: 'set-2', title: 'Weather', dueCards: 2 }] };
    finishTopic(done, () => todayAnswer);
    await rateTheOnlyCard();
    expect(await screen.findByText('2 cards are due in other topics.')).toBeDefined();

    todayAnswer = 'fails';
    await refetchTodayOnFocus();

    expect(screen.queryByText(/due in other topics/)).toBeNull();
    expect(screen.queryByRole('region', { name: 'Up next' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to Today' }).getAttribute('href')).toBe('/today');
  });

  it('reads the Today summary again on a return to the tab only after 30 seconds', async () => {
    finishTopic(done, () => ({ ...done, dueCards: 2, topics: [{ id: 'set-2', title: 'Weather', dueCards: 2 }] }));
    await rateTheOnlyCard();
    expect(await screen.findByText('2 cards are due in other topics.')).toBeDefined();
    const readsBefore = todayReads();

    try {
      await returnToTheTab(29);
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      expect(todayReads()).toBe(readsBefore);
    } finally {
      focusManager.setFocused(undefined);
    }
    await refetchTodayOnFocus();
    expect(todayReads()).toBe(readsBefore + 1);
  });

  it('keeps the confirmed count and Back to Today when a refresh returns the previous server’s summary', async () => {
    let todayAnswer: TodayAnswer = { ...done, dueCards: 2, topics: [{ id: 'set-2', title: 'Weather', dueCards: 2 }] };
    finishTopic(done, () => todayAnswer);
    await rateTheOnlyCard();
    expect(await screen.findByText('2 cards are due in other topics.')).toBeDefined();

    todayAnswer = { ...done, dueCards: 2, topics: undefined };
    await refetchTodayOnFocus();

    expect(screen.getByText('1 card reviewed')).toBeDefined();
    expect(screen.queryByText(/^Next review|due in/)).toBeNull();
    expect(screen.queryByRole('region', { name: 'Up next' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to Today' }).getAttribute('href')).toBe('/today');
  });

  it('pauses the review and offers Today, not a retry, when the previous server’s form token cannot name the learner', async () => {
    const { fetcher } = api(ready);
    const respond = fetcher.getMockImplementation()!;
    fetcher.mockImplementation(async (path: string, init?: RequestInit) =>
      path === '/api/v1/auth/csrf'
        ? jsonResponse(200, { token: 'form-token', headerName: 'X-XSRF-TOKEN' })
        : respond(path, init),
    );
    renderApp('/review/set-1/start');
    fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));

    expect(await screen.findByRole('heading', { name: 'Revue changed while this page was open' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Go to Today' }).closest('[inert]')).toBeNull();
    expect(screen.getByText('Your last change wasn’t sent. Go to Today to keep studying.')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Retry rating' }).closest('[inert]')).not.toBeNull();
    expect(fetcher.mock.calls.filter(([path]) => path.startsWith('/api/v1/reviews/'))).toHaveLength(0);
  });

  it('keeps Back to Today and omits overall claims when the Today summary fails', async () => {
    const afterTodayAnswers = finishTopic(done, 'fails');
    await rateTheOnlyCard();
    await afterTodayAnswers();
    expect(screen.getByRole('link', { name: 'Back to Today' }).getAttribute('href')).toBe('/today');
    expect(screen.queryByText(/^Next review|due in/)).toBeNull();
    expect(localStorage.getItem('revue.paused-review.learner')).toBeNull();
  });

  it('refreshes a stale tab without counting the rejected rating as completed', async () => {
    const fixture = api(ready, async () => {
      fixture.setQueue(done);
      return jsonResponse(409, { reason: 'STALE_SCHEDULE' });
    });
    renderApp('/review/set-1/start');
    fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    expect(await screen.findByText('0 cards reviewed')).toBeDefined();
    expect(await screen.findByText('Review complete for Plant life')).toBeDefined();
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('another tab'));
  });

  it('keeps a short draft inline when it ends with blank lines', async () => {
    api(ready);
    renderApp('/review/set-1/start');
    fireEvent.change(await screen.findByLabelText('Your answer (optional)'), { target: { value: 'Water\n\n\n\n' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show answer' }));
    const answer = within(screen.getByRole('region', { name: 'Answer' }));
    expect(answer.getByText('Water', { selector: 'p' })).toHaveProperty('textContent', 'Water');
  });

  it('shows publisher credit on the question and Card details only on the answer', async () => {
    api({ ...ready, cards: [{ ...card, explanation: null, source: 'Biology notes, page 12' }] });
    renderApp('/review/set-1/start');
    const reveal = await screen.findByRole('button', { name: 'Show answer' });
    expect(screen.getByText('Published by Revue').closest('.review-front')).not.toBeNull();
    expect(screen.queryByText(/Not yet checked/)).toBeNull();
    const detailAction = () => screen.queryByRole('button', { name: /^(Source|Card details)$/ });
    expect(detailAction()).toBeNull();
    fireEvent.click(reveal);
    const details = screen.getByRole('button', { name: 'Card details' });
    expect(details.closest('.review-back')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to question' }));
    expect(detailAction()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to answer' }));
    expect(detailAction()).toBe(details);
  });

  it('credits nobody on a card from the learner’s own deck', async () => {
    api({ ...ready, cards: [{ ...card, publisherName: null, source: null }] });
    renderApp('/review/set-1/start');
    expect(await screen.findByRole('heading', { name: card.question })).toBeDefined();
    expect(screen.queryByText(/Published by/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Card details' })).toBeNull();
  });

  it('says when saved cards are not available to study', async () => {
    api({ ...empty, totalCards: 3 });
    renderApp('/today');
    expect(await screen.findByRole('heading', { name: 'No cards available right now' })).toBeDefined();
    expect(screen.queryByText(/Next review/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Open Library' }).getAttribute('href')).toBe('/library');
  });

  it('says new cards can start tomorrow apart from the next scheduled review', async () => {
    api({ ...done, newCards: 0, unintroducedCards: 4, nextReviewDate: '2026-11-24' });
    renderApp('/today');
    expect(await screen.findByRole('heading', { name: 'All caught up' })).toBeDefined();
    expect(screen.getByText('You’ve reached today’s new-card limit. You can start more tomorrow.')).toBeDefined();
    expect(screen.getByText('Next review: Tuesday, Nov 24')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Open Library' }).getAttribute('href')).toBe('/library');
  });

  it('names the next review day once every available card is done', async () => {
    api(done);
    renderApp('/today');
    expect(await screen.findByRole('heading', { name: 'All caught up' })).toBeDefined();
    expect(screen.getByText('Next review: Saturday, Nov 14')).toBeDefined();
  });
});

describe('signed-in navigation without flicker', () => {
  it('shows the last Today summary on a return visit and replaces it after a rating', async () => {
    const { fetcher } = api(ready);
    const respond = fetcher.getMockImplementation()!;
    let queueReads = 0;
    let holdQueue = false;
    fetcher.mockImplementation((path, init) => {
      if (path.startsWith('/api/v1/cards/due')) {
        queueReads += 1;
        if (holdQueue) return new Promise<Response>(() => {});
      }
      return respond(path, init);
    });
    renderApp('/today');
    await screen.findByRole('region', { name: 'Up next' });

    holdQueue = true;
    fireEvent.click(screen.getByRole('link', { name: 'Account' }));
    await screen.findByRole('heading', { name: 'Your account' });
    fireEvent.click(screen.getByRole('link', { name: 'Today' }));
    expect(await screen.findByRole('region', { name: 'Up next' })).toBeDefined();
    await waitFor(() => expect(queueReads).toBe(2));

    holdQueue = false;
    fireEvent.click(screen.getByRole('link', { name: /Review 1 card/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Show answer' }));
    fireEvent.click(screen.getByRole('button', { name: /^Good:/ }));
    await screen.findByText('1 card reviewed');
    fireEvent.click(screen.getByRole('link', { name: 'Back to Today' }));
    expect(await screen.findByRole('heading', { name: 'All caught up' })).toBeDefined();
    expect(screen.queryByRole('region', { name: 'Up next' })).toBeNull();
  });

  it('keeps the workspace layout when Help opens before the session check answers', async () => {
    const { fetcher } = api();
    const respond = fetcher.getMockImplementation()!;
    renderApp('/today');
    await screen.findByText('No cards to review yet');
    using clock = vi.spyOn(Date, 'now');
    clock.mockReturnValue(Date.now() + 30_000);
    fetcher.mockImplementation((path, init) =>
      path === '/api/v1/auth/session' ? new Promise<Response>(() => {}) : respond(path, init),
    );
    fireEvent.click(screen.getByRole('link', { name: 'Help' }));
    expect(await screen.findByRole('heading', { name: 'Help' })).toBeDefined();
    expect(screen.getByRole('navigation', { name: 'Your workspace' })).toBeDefined();
  });

  it('shows Today at once when returning from Help after the confirmation expires', async () => {
    const { fetcher } = api(ready);
    const respond = fetcher.getMockImplementation()!;
    renderApp('/today');
    await screen.findByRole('region', { name: 'Up next' });
    fireEvent.click(screen.getByRole('link', { name: 'Help' }));
    await screen.findByRole('heading', { name: 'Help' });
    using clock = vi.spyOn(Date, 'now');
    clock.mockReturnValue(Date.now() + 30_000);
    fetcher.mockImplementation((path, init) =>
      path === '/api/v1/me' ? new Promise<Response>(() => {}) : respond(path, init),
    );
    fireEvent.click(screen.getByRole('link', { name: 'Today' }));
    expect(await screen.findByRole('region', { name: 'Up next' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Review 1 card' }).closest('[inert]')).not.toBeNull();
  });

  it('forgets the remembered account when a public page learns the session has ended', async () => {
    const { fetcher } = api(ready);
    const respond = fetcher.getMockImplementation()!;
    const { queryClient } = renderApp('/today');
    await screen.findByRole('region', { name: 'Up next' });
    expect(lastConfirmedProfile(queryClient)).toEqual({ username: 'learner' });
    using clock = vi.spyOn(Date, 'now');
    clock.mockReturnValue(Date.now() + 30_000);
    fetcher.mockImplementation((path, init) =>
      path === '/api/v1/auth/session' ? Promise.resolve(jsonResponse(200, { signedIn: false })) : respond(path, init),
    );
    fireEvent.click(screen.getByRole('link', { name: 'Help' }));
    await waitFor(() => expect(lastConfirmedProfile(queryClient)).toBeUndefined());
    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'Your workspace' })).toBeNull());
    expect(screen.getByRole('heading', { name: 'Help' })).toBeDefined();
  });

  it('opens Help immediately and adds workspace navigation after sign-in is confirmed', async () => {
    const { fetcher } = api();
    const respond = fetcher.getMockImplementation()!;
    let answerSession: (() => void) | undefined;
    fetcher.mockImplementation((path, init) =>
      path === '/api/v1/auth/session'
        ? new Promise<Response>((resolve) => {
            answerSession = () => resolve(jsonResponse(200, { signedIn: true }));
          })
        : respond(path, init),
    );
    renderApp('/help');
    await waitFor(() => expect(answerSession).toBeDefined());
    expect(screen.getByRole('heading', { name: 'Help' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Privacy notice' })).toBeDefined();
    expect(screen.queryByRole('navigation', { name: 'Your workspace' })).toBeNull();
    await act(async () => answerSession!());
    expect(await screen.findByRole('heading', { name: 'Help' })).toBeDefined();
    expect(screen.getByRole('navigation', { name: 'Your workspace' })).toBeDefined();
  });
});
