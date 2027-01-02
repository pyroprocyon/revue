import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExamOverview } from '../features/study/application/exams';
import type { StudyQueue } from '../features/study/application/reviews';
import { lastToday, rememberTodayExams, rememberTodayQueue } from '../features/study/presentation/lastToday';
import { examCardWasShown, rememberExamCard } from '../features/study/presentation/examCardMemory';
import { noteWrite } from '../shared/http/lastWrite';
import {
  LAST_TODAY_KEY,
  SIGNED_IN_AT_KEY,
  rememberLastLearner,
  saveSignedInHint,
  shouldWaitForSession,
} from '../shared/navigation/signedInHint';
import { studyDayAt } from '../shared/product/studyRules';
import { doubleTap } from '../test/doubleTap';
import { jsonResponse, renderApp } from '../test/renderApp';

const DAY_MS = 86_400_000;
const today = studyDayAt(Date.now());
const examDay = studyDayAt(Date.now() + 5 * DAY_MS);

const savedQueue: StudyQueue = {
  totalCards: 90,
  availableCards: 90,
  dueCards: 25,
  newCards: 0,
  nextReviewDate: null,
  cards: [],
  topics: [
    { id: 'deck-1', title: 'Cell Biology', dueCards: 20 },
    { id: 'deck-2', title: 'Genetics', dueCards: 5 },
  ],
  studyDays: [{ date: today, studied: false }],
  studyDay: 5,
};
const freshQueue: StudyQueue = {
  ...savedQueue,
  dueCards: 5,
  topics: [{ id: 'deck-2', title: 'Genetics', dueCards: 5 }],
};
const exams: ExamOverview = {
  today,
  latestDate: examDay,
  exams: [{ id: 'midterm', name: 'Biology midterm', date: examDay, type: 'EXAM', daysLeft: 5, covers: ['deck-1'] }],
  choices: [{ id: 'deck-1', title: 'Cell Biology', savedReviewer: false, paused: false, hasCards: true }],
  nearest: { date: examDay, newCards: null, studyDone: { cards: 40, days: 3 } },
  nextStartDay: null,
};

const openTodayWithHeldCheck = () => openWithHeldCheck('/today');

function openWithHeldCheck(route: string) {
  let answerCheck!: (response: Response) => void;
  let queue: () => Response | Promise<Response> = () => jsonResponse(200, freshQueue);
  let readExams = () => Promise.resolve(jsonResponse(200, exams));
  const fetcher = vi.fn(async (path: string) => {
    if (path === '/api/v1/me')
      return new Promise<Response>((done) => {
        answerCheck = done;
      });
    if (path.startsWith('/api/v1/cards/due')) return queue();
    if (path === '/api/v1/me/exams') return readExams();
    if (path === '/api/v1/auth/csrf') return jsonResponse(200, { token: 't', headerName: 'X-CSRF', username: null });
    if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: false });
    if (path === '/api/v1/auth/login') return jsonResponse(200, { username: 'ana' });
    return jsonResponse(404);
  });
  vi.stubGlobal('fetch', fetcher);
  const view = renderApp(route);
  return {
    ...view,
    paths: () => fetcher.mock.calls.map(([path]) => path),
    answerQueue: (answer: () => Response) => {
      queue = answer;
    },
    holdQueue: () => {
      let answerHeld!: (response: Response) => void;
      const held = new Promise<Response>((resolve) => (answerHeld = resolve));
      queue = () => held;
      return answerHeld;
    },
    answerExams: (overview: ExamOverview) => {
      readExams = () => Promise.resolve(jsonResponse(200, overview));
    },
    holdExams: () => {
      readExams = () => new Promise<Response>(() => undefined);
    },
    failExams: () => {
      readExams = () => Promise.resolve(jsonResponse(500));
    },
    answer: (response: Response) => act(async () => answerCheck(response)),
  };
}

function signInWithHeldCheck() {
  saveSignedInHint(false);
  const page = openWithHeldCheck('/sign-in');
  return {
    ...page,
    signIn: async () => {
      fireEvent.change(await screen.findByLabelText('Username or email'), { target: { value: 'ana' } });
      fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'long-enough-password' } });
      fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    },
  };
}

function changeSomethingLater() {
  const now = Date.now();
  vi.spyOn(Date, 'now').mockReturnValueOnce(now + 1);
  noteWrite();
}

const confirmAna = () => jsonResponse(200, { username: 'ana' });
const startLink = () => screen.findByRole('link', { name: 'Start with 5' });

beforeEach(() => {
  saveSignedInHint(true);
  rememberLastLearner('ana');
  rememberTodayQueue('ana', savedQueue, null, Date.now());
  rememberTodayExams('ana', exams, Date.now());
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Today before the server confirms the account', () => {
  it('shows the last Today at once, sends only the check, then shows the new counts', async () => {
    const page = openTodayWithHeldCheck();

    await startLink();
    expect(screen.getByRole('heading', { name: 'Cell Biology' })).toBeDefined();
    expect(screen.getByText('25', { selector: '.today-marker-face' })).toBeDefined();
    expect(screen.getByRole('button', { name: /5 days left.*Biology midterm/ })).toBeDefined();
    expect((await screen.findByRole('status')).textContent).toBe('Updating…');
    expect(page.paths()).toEqual(['/api/v1/me']);

    await page.answer(confirmAna());
    await screen.findByRole('heading', { name: 'Genetics' });
    expect(screen.getByText('5', { selector: '.today-marker-face' })).toBeDefined();
    expect(screen.queryByText('Updating…')).toBeNull();
    expect(lastToday('ana')?.queue.dueCards).toBe(5);
  });

  it('opens the review tapped early once the account is confirmed', async () => {
    const page = openTodayWithHeldCheck();

    fireEvent.click(await startLink());
    expect(screen.getByRole('link', { name: 'Opening…' })).toBeDefined();
    expect(page.router.state.location.pathname).toBe('/today');

    await page.answer(confirmAna());
    await waitFor(() => expect(page.router.state.location.pathname).toBe('/review/deck-1'));
  });

  it('opens the exams tapped early once the account is confirmed', async () => {
    const page = openTodayWithHeldCheck();

    fireEvent.click(await screen.findByRole('button', { name: /5 days left/ }));
    expect(screen.queryByRole('dialog')).toBeNull();

    await page.answer(confirmAna());
    expect(await screen.findByRole('dialog')).toBeDefined();
  });

  it('shows more topics without waiting', async () => {
    rememberTodayQueue(
      'ana',
      { ...savedQueue, topics: [1, 2, 3, 4].map((id) => ({ id: `deck-${id}`, title: `Deck ${id}`, dueCards: 5 })) },
      null,
      Date.now(),
    );
    openTodayWithHeldCheck();
    fireEvent.click(await screen.findByRole('button', { name: /Show \d more topics/ }));
    expect(screen.getByRole('link', { name: 'Deck 4' })).toBeDefined();
  });

  it('keeps the last Today and an early tap through a failed check', async () => {
    const page = openTodayWithHeldCheck();
    fireEvent.click(await startLink());

    await page.answer(jsonResponse(500));
    expect(screen.getByRole('alert').textContent).toMatch(/^Couldn’t connect. This is Today from \d+:\d\d/);
    expect(screen.queryByText('Your account couldn’t load')).toBeNull();
    expect(screen.queryByRole('link', { name: /Start with 5|Opening/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('link', { name: 'Opening…' })).toBeDefined();
    await page.answer(confirmAna());
    await waitFor(() => expect(page.router.state.location.pathname).toBe('/review/deck-1'));
  });

  it('keeps the last Today when only its own read fails, and reads it again', async () => {
    const page = openTodayWithHeldCheck();
    await startLink();
    page.answerQueue(() => jsonResponse(503));

    await page.answer(confirmAna());
    expect((await screen.findByRole('alert')).textContent).toMatch(/^Couldn’t connect/);
    page.answerQueue(() => jsonResponse(200, freshQueue));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('heading', { name: 'Genetics' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('removes the last Today and opens sign-in when the sign-in has ended', async () => {
    const page = openTodayWithHeldCheck();
    fireEvent.click(await startLink());

    await page.answer(jsonResponse(401));
    await screen.findByRole('heading', { name: 'Welcome back' });
    expect(screen.queryByText('Cell Biology')).toBeNull();
    expect(localStorage.getItem(LAST_TODAY_KEY)).toBeNull();
    expect(page.router.state.location.pathname).toBe('/sign-in');
  });

  it('drops the last Today and an early tap when another learner is signed in', async () => {
    const page = openTodayWithHeldCheck();
    fireEvent.click(await startLink());

    await page.answer(jsonResponse(200, { username: 'ben' }));
    await screen.findByRole('heading', { name: 'Genetics' });
    expect(screen.queryByText('Cell Biology')).toBeNull();
    expect(page.router.state.location.pathname).toBe('/today');
    expect(lastToday('ana')).toBeNull();
  });

  it('counts again instead of showing counts from before a change', async () => {
    changeSomethingLater();
    const page = openTodayWithHeldCheck();

    expect(await screen.findByText('Counting today’s cards…')).toBeDefined();
    expect(screen.queryByText('Cell Biology')).toBeNull();
    expect(screen.queryByText('25')).toBeNull();
    expect(screen.queryByText(/40 cards reviewed/)).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Study days and next exam' })).getByText('Day 5')).toBeDefined();

    await page.answer(jsonResponse(500));
    expect(screen.getByRole('heading', { name: 'Your review couldn’t load' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await page.answer(confirmAna());
    await screen.findByRole('heading', { name: 'Genetics' });
  });

  describe('with a test tomorrow and cards that won’t start in time', () => {
    const tomorrow = studyDayAt(Date.now() + DAY_MS);
    const newCards = { waiting: 58, startable: 50, dailyLimit: 10 };
    const testTomorrow: ExamOverview = {
      ...exams,
      exams: [{ ...exams.exams[0], date: tomorrow, daysLeft: 1 }],
      nearest: { date: tomorrow, newCards, studyDone: { cards: 40, days: 3 } },
    };
    const raiseLimit = { name: /Change to 20 a day$/ };
    const reviewedLine = () => document.querySelector('.today-path-reviewed');

    beforeEach(() => rememberTodayExams('ana', testTomorrow, Date.now()));

    it('holds the line’s place instead of an old count', async () => {
      changeSomethingLater();
      openTodayWithHeldCheck();

      await screen.findByText('Counting today’s cards…');
      expect(reviewedLine()?.textContent?.trim()).toBe('');
      expect(screen.queryByText('8 cards won’t start in time')).toBeNull();
    });

    it('keeps the note out of a current review card when its exams are from before a change', async () => {
      changeSomethingLater();
      rememberTodayQueue('ana', savedQueue, null, Date.now() + 1000);
      openTodayWithHeldCheck();

      await startLink();
      expect(screen.queryByText('8 cards won’t start in time')).toBeNull();
    });

    it('waits for the topics before it places the note', async () => {
      changeSomethingLater();
      rememberExamCard('ana', false);
      const page = openTodayWithHeldCheck();
      page.answerExams(testTomorrow);
      const answerQueue = page.holdQueue();
      await page.answer(confirmAna());

      await screen.findByText('40 exam cards reviewed');
      expect(screen.queryByRole('link', raiseLimit)).toBeNull();
      expect(examCardWasShown('ana')).toBe(false);
      await act(async () => answerQueue(jsonResponse(200, savedQueue)));
      const upNext = within(await screen.findByRole('region', { name: 'Up next' }));
      expect(upNext.getByRole('link', raiseLimit)).toBeDefined();
      expect(examCardWasShown('ana')).toBe(false);
    });

    describe('and only another topic due in the old queue', () => {
      const genetics = { ...savedQueue, topics: [{ id: 'deck-2', title: 'Genetics', dueCards: 5 }] };
      const allFits = { ...testTomorrow, nearest: { ...testTomorrow.nearest!, newCards: null } };
      const openAfterAChange = () => {
        rememberTodayQueue('ana', genetics, null, Date.now());
        changeSomethingLater();
        const page = openTodayWithHeldCheck();
        page.answerExams(allFits);
        return page;
      };
      afterEach(() => void (document.documentElement.style.fontSize = ''));

      it.each(['', '32px'])(
        'doesn’t say from it that no cards are due for the test, at text size "%s"',
        async (size) => {
          document.documentElement.style.fontSize = size;
          const page = openAfterAChange();
          const answerQueue = page.holdQueue();
          await page.answer(confirmAna());

          await screen.findByText(size ? '40 cards reviewed' : '40 exam cards reviewed');
          expect(screen.queryByText('No cards due today')).toBeNull();
          await act(async () => answerQueue(jsonResponse(200, genetics)));
          expect(await screen.findByText('No cards due today')).toBeDefined();
        },
      );

      it('doesn’t say so when the count fails', async () => {
        const page = openAfterAChange();
        page.answerQueue(() => jsonResponse(503));
        await page.answer(confirmAna());

        await screen.findByRole('heading', { name: 'Your review couldn’t load' });
        await screen.findByText('40 exam cards reviewed');
        expect(screen.queryByText('No cards due today')).toBeNull();
      });
    });

    it('shows the note when the count fails, but doesn’t expect its card on the next visit', async () => {
      changeSomethingLater();
      rememberExamCard('ana', false);
      const page = openTodayWithHeldCheck();
      page.answerExams(testTomorrow);
      page.answerQueue(() => jsonResponse(503));
      await page.answer(confirmAna());

      await screen.findByRole('heading', { name: 'Your review couldn’t load' });
      await screen.findByRole('link', raiseLimit);
      expect(examCardWasShown('ana')).toBe(false);
    });

    it('hides the note with the other topics when Today can’t connect', async () => {
      const page = openTodayWithHeldCheck();
      await screen.findByRole('link', raiseLimit);
      await page.answer(jsonResponse(500));
      expect(screen.getByRole('alert').textContent).toMatch(/^Couldn’t connect/);
      expect(screen.queryByRole('link', raiseLimit)).toBeNull();
    });
  });

  it('reads a double tap on Try again as one tap, though Start takes its place', async () => {
    const page = openTodayWithHeldCheck();
    await startLink();
    await page.answer(jsonResponse(500));
    await doubleTap(screen.getByRole('button', { name: 'Try again' }), startLink);
    expect(screen.queryByText('Opening…')).toBeNull();

    await page.answer(confirmAna());
    await screen.findByRole('heading', { name: 'Genetics' });
    expect(page.router.state.location.pathname).toBe('/today');
  });

  it('gives focus to the review when a failed check removes the focused button', async () => {
    const page = openTodayWithHeldCheck();
    (await startLink()).focus();
    await page.answer(jsonResponse(500));
    expect(document.activeElement?.contains(screen.getByRole('button', { name: 'Try again' }))).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
  });

  it.each([
    ['tapped', {}],
    ['clicked with Ctrl', { ctrlKey: true }],
    ['clicked with Shift', { shiftKey: true }],
  ])('sends an answer %s early once, after the account is confirmed', async (_how, keys) => {
    const quiz = {
      ...exams.exams[0],
      id: 'quiz',
      name: 'Anatomy quiz',
      type: 'QUIZ' as const,
      daysLeft: -1,
      result: null,
    };
    rememberTodayExams('ana', { ...exams, exams: [quiz] }, Date.now());
    const page = openTodayWithHeldCheck();
    fireEvent.click(await screen.findByRole('button', { name: /Hide/ }), keys);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(page.paths()).toEqual(['/api/v1/me']);

    await page.answer(confirmAna());
    await waitFor(() => expect(page.paths().filter((path) => path === '/api/v1/auth/csrf')).toHaveLength(1));
  });

  it('reports no problem while healthy reads are still loading', async () => {
    rememberTodayQueue('ana', { ...savedQueue, totalCards: 0, topics: [], studyDays: [] }, null, Date.now());
    localStorage.setItem(
      LAST_TODAY_KEY,
      JSON.stringify({ ...JSON.parse(localStorage.getItem(LAST_TODAY_KEY)!), exams: null }),
    );
    const page = openTodayWithHeldCheck();
    page.answerQueue(() => jsonResponse(200, { ...savedQueue, totalCards: 0, dueCards: 0, topics: [] }));
    page.holdExams();
    await screen.findByRole('heading', { name: 'No cards to review yet' });

    await page.answer(confirmAna());
    await waitFor(() => expect(page.paths()).toContain('/api/v1/me/exams'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the shape of Today with nothing saved, and the account problem if the check fails', async () => {
    localStorage.removeItem(LAST_TODAY_KEY);
    const page = openTodayWithHeldCheck();

    expect((await screen.findByRole('status')).textContent).toBe('Loading your review…');
    expect(screen.getByRole('heading', { name: 'Your review' })).toBeDefined();
    expect(page.paths()).toEqual(['/api/v1/me']);

    await page.answer(jsonResponse(500));
    expect(screen.getByRole('heading', { name: 'Your account couldn’t load' })).toBeDefined();
  });

  it.each([
    ['this device', 'held'],
    ['this device', 'failed'],
    ['another device', 'held'],
    ['another device', 'failed'],
  ] as const)(
    'doesn’t call a deck paused on %s empty from the saved deck list while the exams read is %s',
    async (device, read) => {
      const pausedHere = device === 'this device';
      if (pausedHere) changeSomethingLater();
      const page = openTodayWithHeldCheck();
      if (pausedHere) await screen.findByText('Counting today’s cards…');
      else await startLink();
      page.answerQueue(() => jsonResponse(200, { ...savedQueue, totalCards: 0, dueCards: 0, topics: [] }));
      if (read === 'held') page.holdExams();
      else page.failExams();

      await page.answer(confirmAna());
      await waitFor(() => expect(page.paths()).toContain('/api/v1/me/exams'));
      if (read === 'failed') await screen.findByRole('heading', { name: 'No cards to review yet' });
      else if (pausedHere) await screen.findByText('Counting today’s cards…');
      else await startLink();
      expect(screen.queryByRole('heading', { name: 'Your deck is empty' })).toBeNull();
    },
  );

  it.each([
    ['today', 'the check waits', 0],
    ['today', 'the check fails', 0],
    ['yesterday', 'the check waits', 1],
    ['yesterday', 'the check fails', 1],
  ] as const)('says every deck is paused from the Today saved %s while %s', async (_day, check, daysAgo) => {
    const savedAt = Date.now() - daysAgo * DAY_MS;
    const savedDay = studyDayAt(savedAt);
    const pausedDecks = exams.choices.map((deck) => ({ ...deck, paused: true }));
    const empty = { ...savedQueue, totalCards: 0, dueCards: 0, topics: [], studyDay: null };
    rememberTodayQueue('ana', { ...empty, studyDays: [{ date: savedDay, studied: false }] }, null, savedAt);
    rememberTodayExams('ana', { ...exams, today: savedDay, exams: [], nearest: null, choices: pausedDecks }, savedAt);

    const page = openTodayWithHeldCheck();
    await screen.findByRole('heading', { name: 'Your cards are paused' });
    if (check === 'the check fails') await page.answer(jsonResponse(500));
    expect(screen.getByRole('heading', { name: 'Your cards are paused' })).toBeDefined();
  });

  it('keeps the deck list when only an empty queue is read again', async () => {
    const page = openTodayWithHeldCheck();
    page.answerQueue(() => jsonResponse(200, { ...savedQueue, totalCards: 0, dueCards: 0, topics: [] }));
    await startLink();
    await page.answer(confirmAna());
    await screen.findByRole('heading', { name: 'Your deck is empty' });
    const queueReads = () => page.paths().filter((path) => path.startsWith('/api/v1/cards/due')).length;
    const before = queueReads();
    const readAt = lastToday('ana')!.readAt;

    vi.spyOn(Date, 'now').mockReturnValue(readAt + 1_000);
    await act(() => page.queryClient.refetchQueries({ predicate: ({ queryKey }) => !queryKey.includes('exams') }));
    expect(queueReads()).toBeGreaterThan(before);
    await waitFor(() => expect(lastToday('ana')?.readAt).toBe(readAt + 1_000));
    expect(lastToday('ana')?.exams).toEqual(exams);
  });

  it.each([
    ['confirmed', () => confirmAna(), 'Genetics'],
    ['failed', () => jsonResponse(500), 'Your account couldn’t load'],
  ])('keeps loading after the first sign-in when the queue fails, until the check has %s', async (_end, end, title) => {
    const page = signInWithHeldCheck();
    page.answerQueue(() => jsonResponse(500));
    await page.signIn();
    await screen.findByText('Loading your review…');
    await waitFor(() => expect(page.paths().some((path) => path.startsWith('/api/v1/cards/due'))).toBe(true));
    await act(async () => undefined);
    expect(screen.queryByText('Your review couldn’t load')).toBeNull();

    page.answerQueue(() => jsonResponse(200, freshQueue));
    await page.answer(end());
    await screen.findByRole('heading', { name: title });
  });

  it('saves Today during the first sign-in on this browser and keeps it through the confirmation', async () => {
    const page = signInWithHeldCheck();
    await page.signIn();
    await screen.findByRole('heading', { name: 'Genetics' });
    await page.answer(confirmAna());
    await waitFor(() => expect(lastToday('ana')).toMatchObject({ hasCounts: true, queue: { dueCards: 5 } }));
    expect(Number(localStorage.getItem(SIGNED_IN_AT_KEY))).toBeGreaterThan(0);
  });
});

describe('a browser that remembers no sign-in', () => {
  beforeEach(() => saveSignedInHint(false));

  const workspaceNavigation = () => screen.queryByRole('navigation', { name: 'Your workspace' });

  it.each(['/today', '/library', '/review/deck-1'])('keeps %s hidden until the server answers', async (route) => {
    const page = openWithHeldCheck(route);

    await screen.findByText('Loading your account…');
    expect(workspaceNavigation()).toBeNull();
    expect(screen.queryByRole('heading')).toBeNull();
    expect(page.paths()).toEqual(['/api/v1/me']);

    await page.answer(jsonResponse(401));
    await screen.findByRole('button', { name: 'Sign in' });
  });

  it('opens Today for a learner who is still signed in, and remembers it for the next open', async () => {
    const page = openTodayWithHeldCheck();
    await page.answer(confirmAna());

    await screen.findByRole('heading', { name: 'Genetics' });
    expect(workspaceNavigation()).not.toBeNull();
    expect(shouldWaitForSession()).toBe(true);
  });

  it('offers to try again when the check fails, without the workspace', async () => {
    const page = openTodayWithHeldCheck();
    await page.answer(jsonResponse(500));

    await screen.findByRole('button', { name: 'Try again' });
    expect(workspaceNavigation()).toBeNull();
  });
});
