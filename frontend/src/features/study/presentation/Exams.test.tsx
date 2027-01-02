import { focusManager, onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, renderApp, requestBodyJson } from '../../../test/renderApp';
import type { ExamAces } from '../application/examAces';
import type { Exam, ExamChoice, ExamOverview } from '../application/exams';
import { examCardWasShown, rememberExamCard } from './examCardMemory';

const choice = (id: string, title: string, more: Partial<ExamChoice> = {}): ExamChoice => ({
  id,
  title,
  savedReviewer: false,
  paused: false,
  hasCards: true,
  ...more,
});
const cells = choice('deck-1', 'Cell Biology');
const genetics = choice('deck-2', 'Genetics');
const manyChoices = [
  choice('deck-2', 'Algebra'),
  choice('deck-3', 'Biology 1', { paused: true }),
  cells,
  choice('deck-4', 'Drama'),
  choice('deck-5', 'Economics'),
  choice('deck-6', 'Geometry'),
  choice('deck-7', 'World History'),
];
const midterm: Exam = {
  id: '6f1d2c3b-0000-4000-8000-000000000001',
  name: 'Biology midterm',
  date: '2026-12-21',
  type: 'EXAM',
  daysLeft: 5,
  covers: ['deck-1'],
};
const pastQuiz: Exam = {
  ...midterm,
  id: 'past',
  name: 'Physics quiz',
  date: '2026-11-30',
  type: 'QUIZ',
  daysLeft: -16,
};

const noAces: ExamAces = { decks: [], dueBeforeExam: false, studyDone: { cards: 0, days: 0 } };

type Facts = Partial<NonNullable<ExamOverview['nearest']>>;

function overview(exams: Exam[], facts: Facts = {}, choices = [cells, genetics]): ExamOverview {
  const nearest = exams.find((exam) => exam.daysLeft >= 0);
  return {
    today: '2026-12-16',
    latestDate: '2027-12-16',
    exams,
    choices,
    nearest: nearest ? { date: nearest.date, newCards: null, studyDone: null, ...facts } : null,
    nextStartDay: null,
  };
}

function api(exams: 'fails' | ExamOverview | (() => ExamOverview), write?: (path: string) => Promise<Response>) {
  const queue = { totalCards: 8, availableCards: 8, dueCards: 8, newCards: 0, nextReviewDate: null, cards: [] };
  const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/v1/me/exams') {
      if (exams === 'fails') return jsonResponse(503);
      return jsonResponse(200, typeof exams === 'function' ? exams() : exams);
    }
    if (path.endsWith('/aces')) return jsonResponse(200, noAces);
    if (path.startsWith('/api/v1/me/exams/') && write) return write(path);
    if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
    if (path === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
    if (path.startsWith('/api/v1/cards/due'))
      return jsonResponse(200, { ...queue, topics: [{ id: 'deck-1', title: 'Cell Biology', dueCards: 8 }] });
    if (path === '/api/v1/auth/csrf')
      return jsonResponse(200, { token: 'form-token', headerName: 'X-XSRF-TOKEN', username: 'learner' });
    return jsonResponse(404, init && {});
  });
  vi.stubGlobal('fetch', fetcher);
  return () =>
    fetcher.mock.calls
      .filter(([path]) => path.startsWith('/api/v1/me/exams/') && !path.endsWith('/aces'))
      .map(([path, init]) => ({ path, method: init?.method, body: init?.body ? requestBodyJson(init) : undefined }));
}

async function openNewExam() {
  fireEvent.click(await screen.findByRole('button', { name: /^Add a quiz or exam date/ }));
  return within(await screen.findByRole('dialog', { name: 'New quiz or exam' }));
}

async function openSavedExam() {
  fireEvent.click(await screen.findByRole('button', { name: /Biology midterm/ }));
  const list = within(await screen.findByRole('dialog', { name: 'Quizzes and exams' }));
  fireEvent.click(list.getByRole('button', { name: /^Biology midterm/ }));
  const sheet = within(await screen.findByRole('dialog', { name: 'Biology midterm' }));
  fireEvent.click(sheet.getByRole('button', { name: /^Edit exam/ }));
  return within(await screen.findByRole('dialog', { name: 'Edit exam' }));
}

const deckChooser = /^(Choose decks|\d+ decks?)/;

function openDeckChoices() {
  fireEvent.click(screen.getByRole('button', { name: deckChooser }));
  return within(screen.getByRole('dialog', { name: 'Choose decks' }));
}

function toggleDeck(title: string) {
  const picker = openDeckChoices();
  fireEvent.click(picker.getByLabelText(title));
  fireEvent.click(picker.getByRole('button', { name: 'Done' }));
}

/** Long enough away that the exams are read again. */
async function returnToTheTab() {
  await act(async () => {
    vi.setSystemTime(Date.now() + 31_000);
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  focusManager.setFocused(undefined);
}

const isUnavailable = (button: HTMLElement) => button.getAttribute('aria-disabled') === 'true';

describe('exams on Today', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-16T01:00:00Z') });
  });
  afterEach(() => vi.useRealTimers());

  it.each([
    [5, '2026-12-21', '5 days left Mon, Dec 21Biology midterm'],
    [23, '2027-01-08', '23 days left Fri, Jan 8, 2027Biology midterm'],
    [1, '2026-12-17', 'Tomorrow Thu, Dec 17Biology midterm'],
    [0, '2026-12-16', 'Today Biology midterm'],
  ])('counts down with %i days left', async (daysLeft, date, text) => {
    api(overview([{ ...midterm, daysLeft, date }]));
    renderApp('/today');

    expect((await screen.findByRole('button', { name: /Biology midterm/ })).textContent).toBe(text);
  });

  it.each([
    [{ waiting: 58, startable: 50, dailyLimit: 10 }, '8 cards', true],
    [{ waiting: 51, startable: 50, dailyLimit: 10 }, '1 card', true],
    [{ waiting: 114, startable: 100, dailyLimit: 20 }, '14 cards', false],
    [{ waiting: 1400, startable: 50, dailyLimit: 10 }, '1,350 cards', true],
  ])('says how many cards won’t start, and offers 20 a day only below it: %o', async (newCards, count, offersMore) => {
    api(overview([midterm], { newCards }));
    renderApp('/today');

    const upNext = within(await screen.findByRole('region', { name: 'Up next' }));
    const sentence = `${count} won’t start in time at ${newCards.dailyLimit} a day`;
    expect((await upNext.findByText(`${count} won’t start in time`)).parentElement?.textContent).toBe(sentence);
    const link = upNext.queryByRole('link', { name: /Change to 20 a day$/ });
    expect(link?.getAttribute('href')).toBe(offersMore ? '/account#daily-new-cards-label' : undefined);
    expect(screen.queryByRole('region', { name: 'Next exam' }), 'no second card').toBeNull();
  });

  it('leaves out both lines when every card can start and nothing was reviewed', async () => {
    api(
      overview([midterm], {
        newCards: { waiting: 50, startable: 50, dailyLimit: 10 },
        studyDone: { cards: 0, days: 0 },
      }),
    );
    renderApp('/today');

    await screen.findByRole('button', { name: /Biology midterm/ });
    expect(screen.queryByText(/won’t start in time|reviewed/)).toBeNull();
  });

  it.each([
    [{ cards: 52, days: 12 }, 'EXAM', '52 exam cards reviewed'],
    [{ cards: 1, days: 1 }, 'QUIZ', '1 quiz card reviewed'],
    [{ cards: 1200, days: 12 }, 'EXAM', '1,200 exam cards reviewed'],
  ] as const)('says in the sky what the student has done: %o for a %s', async (studyDone, type, text) => {
    api(overview([{ ...midterm, type, daysLeft: 1 }], { studyDone }));
    renderApp('/today');

    const sky = within(await screen.findByRole('region', { name: 'Study days and next exam' }));
    expect(await sky.findByText(text)).toBeDefined();
    expect(screen.queryByRole('region', { name: /^Next/ }), 'no second card').toBeNull();
  });

  describe('with large text, which hides the sky’s words', () => {
    beforeEach(() => void (document.documentElement.style.fontSize = '32px'));
    afterEach(() => void (document.documentElement.style.fontSize = ''));

    it('keeps the test’s name, cards and dates in its own card', async () => {
      const newCards = { waiting: 58, startable: 50, dailyLimit: 10 };
      api(overview([{ ...midterm, daysLeft: 1 }], { studyDone: { cards: 52, days: 12 }, newCards }));
      renderApp('/today');

      const exam = within(await screen.findByRole('region', { name: 'Next exam' }));
      expect(exam.getByRole('button', { name: /Biology midterm/ })).toBeDefined();
      expect(exam.getByText('52 cards reviewed').parentElement?.textContent).toBe('52 cards reviewed over 12 days');
      expect(exam.getByRole('link', { name: 'Change to 20 a day' })).toBeDefined();
      expect(screen.getAllByText('8 cards won’t start in time')).toHaveLength(1);
    });
  });

  it('offers no exam date until some deck has a card', async () => {
    api(overview([], {}, [choice('deck-1', 'Empty deck', { hasCards: false })]));
    renderApp('/today');

    await screen.findByRole('link', { name: /Start/ });
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/v1/me/exams', expect.anything()));
    expect(screen.queryByRole('button', { name: /^Add a quiz or exam date/ })).toBeNull();
  });

  it('keeps past exams reachable when no exam is ahead', async () => {
    api(overview([pastQuiz]));
    renderApp('/today');

    const path = within(await screen.findByRole('region', { name: 'Study days and next exam' }));
    const entry = await path.findByRole('button', { name: /^Quizzes and exams/ });
    expect(entry.textContent).toBe('Quizzes and examsAdd your next date');
    expect(screen.getAllByRole('button', { name: /quiz/i })).toEqual([entry]);
    fireEvent.click(entry);
    const list = within(await screen.findByRole('dialog', { name: 'Quizzes and exams' }));
    expect(list.getByRole('heading', { name: 'November 2026' })).toBeDefined();
    expect(list.getByRole('button', { name: /^Physics quiz/ }).textContent).toBe('Physics quizMon, Nov 30 · Quiz');
  });

  it('offers past exams without a new date when no deck has cards', async () => {
    api(overview([pastQuiz], {}, [choice('deck-1', 'Empty deck', { hasCards: false })]));
    renderApp('/today');

    const entry = await screen.findByRole('button', { name: /^Quizzes and exams/ });
    expect(entry.textContent).toBe('Quizzes and examsSee your past tests');
  });

  it.each([
    [['Chemistry quiz'], 'Biology midterm and Chemistry quiz'],
    [['Chemistry quiz', 'Physics quiz'], 'Biology midterm and 2 more'],
  ])('names the others on the same day: %o', async (names, text) => {
    const others = names.map((name) => ({ ...midterm, id: name, name, type: 'QUIZ' as const }));
    const later = { ...midterm, id: 'later', name: 'Later quiz', date: '2026-12-22', daysLeft: 6 };
    api(overview([midterm, ...others, later], { studyDone: { cards: 1, days: 1 } }));
    renderApp('/today');

    const path = await screen.findByRole('button', { name: /Biology midterm/ });
    expect(path.textContent).toBe(`5 days left Mon, Dec 21${text}`);
    expect(screen.getByText('1 test card reviewed')).toBeDefined();
  });

  it.each([
    [['Chemistry quiz', 'Physics quiz'], 'Chemistry quiz · Physics quiz'],
    [['Quiz 1', 'Quiz 2', 'Quiz 3', 'Quiz 4', 'Quiz 5'], 'Quiz 1 · Quiz 2 · Quiz 3 and 2 more'],
  ])('names the others on the same day beside a wide path: %o', async (names, text) => {
    const wideScreen = (query: string) => ({
      matches: query === '(width >= 40rem)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('matchMedia', wideScreen);
    const others = names.map((name) => ({ ...midterm, id: name, name, type: 'QUIZ' as const }));
    api(overview([midterm, ...others]));
    renderApp('/today');

    const path = await screen.findByRole('button', { name: /Biology midterm/ });
    expect(path.textContent).toBe(`5 days left Mon, Dec 21Biology midterm ${text}`);
  });

  it('lists past exams from the latest day, with an exam before a quiz on the same day', async () => {
    const pastExam = {
      ...pastQuiz,
      id: '00000000-0000-4000-8000-000000000009',
      name: 'Physics exam',
      type: 'EXAM' as const,
    };
    const older = {
      ...pastQuiz,
      id: '00000000-0000-4000-8000-000000000008',
      name: 'Older quiz',
      date: '2026-11-20',
      daysLeft: -26,
    };
    api(overview([older, pastExam, pastQuiz]));
    renderApp('/today');

    fireEvent.click(await screen.findByRole('button', { name: /^Quizzes and exams/ }));
    const month = within(await screen.findByRole('list', { name: 'November 2026' })).getAllByRole('button');
    expect(month.map((row) => row.textContent?.match(/^(Older quiz|Physics exam|Physics quiz)/)?.[0])).toEqual([
      'Physics exam',
      'Physics quiz',
      'Older quiz',
    ]);
  });

  it.each([
    ['load', 'a card last time', true, overview([])],
    ['load', 'no card last time', false, overview([])],
    ['fail to load', 'a card last time', true, 'fails' as const],
    ['fail to load', 'no card last time', false, 'fails' as const],
  ])('holds the exam card’s place until the exams %s, after %s', async (_, _lastTime, cardWasShown, exams) => {
    rememberExamCard('learner', cardWasShown);
    let answer = () => {};
    api(exams);
    const respond = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (path, init) => {
      if (path === '/api/v1/me/exams') await new Promise<void>((resolve) => (answer = resolve));
      return respond(path, init);
    });
    renderApp('/today');

    const layout = (await screen.findByRole('link', { name: /Start/ })).closest('.today-overview')!;
    const heldColumn = () => layout.querySelector('.today-status[data-holds-column]');
    expect(heldColumn() !== null).toBe(cardWasShown);
    answer();
    if (exams === 'fails') await waitFor(() => expect(layout.querySelector('.today-ahead')).toBeNull());
    else await screen.findByRole('button', { name: /^Add a quiz or exam date/ });
    expect(heldColumn()).toBeNull();
    if (exams !== 'fails') expect(examCardWasShown('learner')).toBe(false);
  });

  it('doesn’t hold the exam card’s place again while a failed read of the exams is repeated', async () => {
    rememberExamCard('learner', true);
    api('fails');
    renderApp('/today');
    const layout = (await screen.findByRole('link', { name: /Start/ })).closest('.today-overview')!;
    const heldColumn = () => layout.querySelector('.today-status[data-holds-column]');
    await waitFor(() => expect(layout.querySelector('.today-ahead')).toBeNull());

    const respond = vi.mocked(fetch).getMockImplementation()!;
    const repeatedRead = vi.fn(() => new Promise<Response>(() => {}));
    vi.mocked(fetch).mockImplementation((path, init) =>
      path === '/api/v1/me/exams' ? repeatedRead() : respond(path, init),
    );
    await returnToTheTab();
    await waitFor(() => expect(repeatedRead).toHaveBeenCalled());
    await waitFor(() => expect(layout.querySelector('.today-ahead')).not.toBeNull());
    expect(heldColumn()).toBeNull();
  });

  it('keeps the date and decks of an exam that ends while its form is open', async () => {
    const examDay = { ...midterm, date: '2026-12-16', daysLeft: 0 };
    let exam: Exam = examDay;
    const writes = api(
      () => overview([exam]),
      async () => jsonResponse(200, overview([exam])),
    );
    renderApp('/today');
    const form = await openSavedExam();
    fireEvent.change(form.getByLabelText('Date'), { target: { value: '2026-12-20' } });
    toggleDeck('Genetics');
    openDeckChoices();

    exam = { ...examDay, daysLeft: -1, result: null, askAfter: null };
    await returnToTheTab();
    await screen.findByText('The date and decks stay as they were on exam day.');
    expect(screen.queryByRole('dialog', { name: 'Choose decks' })).toBeNull();
    expect(isUnavailable(screen.getByRole('button', { name: 'Save changes' }))).toBe(true);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].body).toEqual({ name: 'Renamed', date: '2026-12-16', type: 'EXAM', covers: ['deck-1'] });
  });

  it('remembers that an exam card stood beside the main card', async () => {
    const sameDay = { ...midterm, id: 'same-day', name: 'Chemistry midterm' };
    api(overview([midterm, sameDay], { newCards: { waiting: 58, startable: 50, dailyLimit: 10 } }));
    renderApp('/today');
    await screen.findByRole('button', { name: /Biology midterm/ });
    expect(document.querySelector('.today-status')?.childElementCount).toBe(1);
    expect(examCardWasShown('learner')).toBe(true);
  });

  it('keeps Today usable when the exams can’t load', async () => {
    api('fails');
    renderApp('/today');

    expect(await screen.findByRole('link', { name: /Start/ })).toBeDefined();
    expect(screen.queryByRole('button', { name: /^Add a quiz or exam date/ })).toBeNull();
  });
});

function pastTests(count: number): Exam[] {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(2026, 10, 30 - index * 16)).toISOString().slice(0, 10);
    const name = index % 2 === 0 ? `Chemistry quiz ${index}` : `Physics quiz ${index}`;
    return { ...pastQuiz, id: `past-${index}`, name, date, daysLeft: -16 - index * 16, result: null, askAfter: null };
  });
}

async function openList(opener: RegExp | string) {
  fireEvent.click(await screen.findByRole('button', { name: opener }));
  return within(await screen.findByRole('dialog', { name: 'Quizzes and exams' }));
}

const rowNames = (list: ReturnType<typeof within>) =>
  list.queryAllByRole('listitem').map((row: HTMLElement) => row.querySelector('.wrap-anywhere')?.textContent);

describe('the exam list', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-16T01:00:00Z') });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('opens on the tests ahead, groups past tests by month, and keeps Add in reach in both', async () => {
    api(overview([midterm, ...pastTests(3)]));
    renderApp('/today');

    let list = await openList(/Biology midterm/);
    expect(list.getByRole('button', { name: 'Upcoming 1' }).getAttribute('aria-pressed')).toBe('true');
    expect(rowNames(list)).toEqual(['Biology midterm']);
    expect(list.getByRole('button', { name: 'Add a quiz or exam' })).toBeDefined();

    fireEvent.click(list.getByRole('button', { name: 'Past 3' }));
    expect(list.getByRole('button', { name: 'Past 3' }).getAttribute('aria-pressed')).toBe('true');
    expect(list.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
      'November 2026',
      'October 2026',
    ]);
    expect(within(list.getByRole('list', { name: 'November 2026' })).getAllByRole('listitem')).toHaveLength(2);
    expect(rowNames(list)).toEqual(['Chemistry quiz 0', 'Physics quiz 1', 'Chemistry quiz 2']);
    expect(list.queryByRole('searchbox')).toBeNull();

    const listArea = () => screen.getByRole('dialog').querySelector('.exam-list-scroll')!;
    listArea().scrollTop = 300;
    fireEvent.click(list.getByRole('button', { name: 'Add a quiz or exam' }));
    const form = within(await screen.findByRole('dialog', { name: 'New quiz or exam' }));
    fireEvent.click(form.getByRole('button', { name: 'Close' }));
    list = within(await screen.findByRole('dialog', { name: 'Quizzes and exams' }));
    expect(list.getByRole('button', { name: 'Past 3' }).getAttribute('aria-pressed')).toBe('true');
    expect(listArea().scrollTop).toBe(300);
  });

  it('searches every test, and keeps the search after a test is opened', async () => {
    api(overview([midterm, ...pastTests(7)]));
    renderApp('/today');

    let list = await openList(/Biology midterm/);
    fireEvent.click(list.getByRole('button', { name: 'Past 7' }));
    fireEvent.click(list.getByRole('button', { name: 'Search quizzes and exams' }));
    expect(rowNames(list)).toHaveLength(7);
    fireEvent.change(list.getByRole('searchbox', { name: 'Search quizzes and exams' }), {
      target: { value: ' CHEM ' },
    });
    expect(list.getByRole('status').textContent).toBe('4 tests match');
    expect(rowNames(list)).toEqual(['Chemistry quiz 0', 'Chemistry quiz 2', 'Chemistry quiz 4', 'Chemistry quiz 6']);
    expect(list.queryByRole('button', { name: /^(Upcoming|Past) / })).toBeNull();

    fireEvent.click(list.getByRole('button', { name: /^Chemistry quiz 2/ }));
    const sheet = within(await screen.findByRole('dialog', { name: 'Chemistry quiz 2' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Close' }));
    list = within(await screen.findByRole('dialog', { name: 'Quizzes and exams' }));
    const search = list.getByRole<HTMLInputElement>('searchbox', { name: 'Search quizzes and exams' });
    expect(search.value).toBe(' CHEM ');
    expect(rowNames(list)).toHaveLength(4);
    expect(document.activeElement).toBe(list.getByRole('button', { name: /^Chemistry quiz 2/ }));

    fireEvent.change(search, { target: { value: 'history' } });
    expect(list.getByRole('status').textContent).toBe('No quizzes or exams match “history”.');
    expect(rowNames(list)).toEqual([]);

    search.focus();
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(search.value).toBe('');
    expect(document.activeElement).toBe(search);
    expect(rowNames(list)).toHaveLength(7);
  });

  it.each([
    ['Cancel', (list: ReturnType<typeof within>) => fireEvent.click(list.getByRole('button', { name: 'Cancel' }))],
    ['Back', () => fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))],
  ])('%s leaves the search where the list was before it', async (_, leave) => {
    api(overview([midterm, ...pastTests(7)]));
    renderApp('/today');

    const list = await openList(/Biology midterm/);
    fireEvent.click(list.getByRole('button', { name: 'Past 7' }));
    const area = screen.getByRole('dialog').querySelector('.exam-list-scroll')!;
    area.scrollTop = 300;
    fireEvent.click(list.getByRole('button', { name: 'Search quizzes and exams' }));
    const search = list.getByRole('searchbox', { name: 'Search quizzes and exams' });
    expect(document.activeElement).toBe(search);
    expect(list.queryByRole('button', { name: 'Close' })).toBeNull();
    fireEvent.change(search, { target: { value: 'chem' } });
    expect(area.scrollTop).toBe(0);

    leave(list);
    expect(list.queryByRole('searchbox')).toBeNull();
    expect(document.activeElement).toBe(list.getByRole('button', { name: 'Search quizzes and exams' }));
    expect(area.scrollTop).toBe(300);
    expect(rowNames(list)).toHaveLength(7);
    expect(list.getByRole('button', { name: 'Close' })).toBeDefined();
  });

  it('finds tests on both sides of today, upcoming first, whichever part was open', async () => {
    const later = { ...midterm, id: 'later', name: 'Chemistry finals' };
    api(overview([midterm, later, ...pastTests(7)]));
    renderApp('/today');

    const list = await openList(/Biology midterm/);
    fireEvent.click(list.getByRole('button', { name: 'Search quizzes and exams' }));
    fireEvent.change(list.getByRole('searchbox'), { target: { value: 'chemistry quiz 0' } });
    expect(list.getByRole('status').textContent).toBe('1 test matches');
    expect(list.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
      'Past · November 2026',
    ]);

    fireEvent.change(list.getByRole('searchbox'), { target: { value: 'chem' } });
    expect(list.getByRole('status').textContent).toBe('5 tests match');
    expect(rowNames(list).slice(0, 2)).toEqual(['Chemistry finals', 'Chemistry quiz 0']);
    expect(list.getAllByRole('heading', { level: 3 })[0].textContent).toMatch(/^Upcoming · /);
  });

  it.each([
    [6, false],
    [7, true],
  ])('groups %i upcoming tests by month: %s', async (count, grouped) => {
    api(overview(Array.from({ length: count }, (_, index) => ({ ...midterm, id: `ahead-${index}` }))));
    renderApp('/today');

    fireEvent.click((await screen.findAllByRole('button', { name: /Biology midterm/ }))[0]);
    const list = within(await screen.findByRole('dialog', { name: 'Quizzes and exams' }));
    expect(list.queryAllByRole('heading', { level: 3 })).toHaveLength(grouped ? 1 : 0);
    expect(rowNames(list)).toHaveLength(count);
  });

  it('stays open without the search when the browser closes it on a second Back', async () => {
    api(overview([midterm, ...pastTests(7)]));
    renderApp('/today');

    const list = await openList(/Biology midterm/);
    fireEvent.click(list.getByRole('button', { name: 'Search quizzes and exams' }));
    const sheet = screen.getByRole<HTMLDialogElement>('dialog');
    fireEvent(sheet, new Event('cancel', { cancelable: false }));
    sheet.close();
    fireEvent(sheet, new Event('close'));

    await waitFor(() => expect(sheet.open).toBe(true));
    expect(list.queryByRole('searchbox')).toBeNull();
    expect(rowNames(list)).toEqual(['Biology midterm']);
  });

  it('moves to the past tests when the last test ahead is over', async () => {
    let exams = [midterm, ...pastTests(2)];
    api(() => overview(exams));
    renderApp('/today');

    const list = await openList(/Biology midterm/);
    fireEvent.click(list.getByRole('button', { name: 'Past 2' }));
    fireEvent.click(list.getByRole('button', { name: 'Upcoming 1' }));
    exams = pastTests(2);
    await returnToTheTab();
    await waitFor(() => expect(rowNames(list)).toEqual(['Chemistry quiz 0', 'Physics quiz 1']));

    exams = [];
    await returnToTheTab();
    await waitFor(() => expect(list.queryByRole('list')).toBeNull());
    expect(list.getByRole('button', { name: 'Add a quiz or exam' })).toBeDefined();
  });

  it('keeps an open search when another device removes a test', async () => {
    let exams = [midterm, ...pastTests(6)];
    api(() => overview(exams));
    renderApp('/today');

    const list = await openList(/Biology midterm/);
    fireEvent.click(list.getByRole('button', { name: 'Search quizzes and exams' }));
    const search = list.getByRole<HTMLInputElement>('searchbox');
    fireEvent.change(search, { target: { value: 'physics' } });
    exams = exams.slice(0, -1);
    await returnToTheTab();

    await waitFor(() => expect(list.getByRole('status').textContent).toBe('2 tests match'));
    expect(search.value).toBe('physics');
    expect(document.activeElement).toBe(search);
    fireEvent.click(list.getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(list.getByRole('button', { name: 'Close' }));
  });

  it('closes an empty search when the learner switches to Upcoming', async () => {
    api(overview([midterm, ...pastTests(7)]));
    renderApp('/today');

    const list = await openList(/Biology midterm/);
    fireEvent.click(list.getByRole('button', { name: 'Past 7' }));
    fireEvent.click(list.getByRole('button', { name: 'Search quizzes and exams' }));
    fireEvent.click(list.getByRole('button', { name: 'Upcoming 1' }));
    expect(list.queryByRole('searchbox')).toBeNull();
    fireEvent.click(list.getByRole('button', { name: 'Past 7' }));
    expect(list.queryByRole('searchbox')).toBeNull();
  });

  it.each([
    [5, false],
    [6, true],
  ])('offers a search with one test ahead and %i past: %s', async (count, shown) => {
    api(overview([midterm, ...pastTests(count)]));
    renderApp('/today');

    const list = await openList(/Biology midterm/);
    const offersSearch = () => list.queryByRole('button', { name: 'Search quizzes and exams' }) !== null;
    expect(offersSearch()).toBe(shown);
    fireEvent.click(list.getByRole('button', { name: `Past ${count}` }));
    expect(offersSearch()).toBe(shown);
  });

  it('shows no switch before a test has passed', async () => {
    api(overview([midterm]));
    renderApp('/today');

    const list = await openList(/Biology midterm/);
    expect(list.queryByRole('button', { name: /^Upcoming/ })).toBeNull();
    expect(rowNames(list)).toEqual(['Biology midterm']);
  });

  it('shows only the past tests, by month, when none is ahead', async () => {
    api(overview(pastTests(2)));
    renderApp('/today');

    const list = await openList(/^Quizzes and exams/);
    expect(list.queryByRole('button', { name: /^(Upcoming|Past)/ })).toBeNull();
    expect(list.getByRole('heading', { name: 'November 2026' })).toBeDefined();
    expect(rowNames(list)).toEqual(['Chemistry quiz 0', 'Physics quiz 1']);
    expect(list.getByRole('button', { name: 'Add a quiz or exam' })).toBeDefined();
  });
});

describe('the exam form', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-16T01:00:00Z') });
  });
  afterEach(() => vi.useRealTimers());

  it.each([
    ['the only active deck', [cells, choice('deck-3', 'Old deck', { paused: true })], /^1 deck ?Cell Biology$/],
    ['nothing when several are active', [cells, genetics], 'Choose decks'],
  ])('starts with %s chosen', async (_, choices, name) => {
    api(overview([], {}, choices));
    renderApp('/today');
    const form = await openNewExam();
    expect(form.getByRole('button', { name })).toBeDefined();
  });

  it('saves only a named exam with a date in range, a type and a deck, and retries as the same exam', async () => {
    let answers = 0;
    const writes = api(overview([]), async () =>
      ++answers === 1 ? jsonResponse(500) : jsonResponse(200, overview([midterm])),
    );
    renderApp('/today');
    const form = await openNewExam();
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Biology midterm' } });
    fireEvent.click(form.getByLabelText('Exam'));
    toggleDeck('Cell Biology');
    const save = form.getByRole('button', { name: 'Save' });
    expect(isUnavailable(save)).toBe(true);
    fireEvent.change(form.getByLabelText('Date'), { target: { value: '2026-12-15' } });
    expect(form.getByText('Choose a date from today to Thu, Dec 16, 2027.')).toBeDefined();
    expect(isUnavailable(save)).toBe(true);
    fireEvent.change(form.getByLabelText('Date'), { target: { value: '2027-12-17' } });
    expect(isUnavailable(save)).toBe(true);
    fireEvent.change(form.getByLabelText('Date'), { target: { value: '2027-12-16' } });
    expect(isUnavailable(save)).toBe(false);
    fireEvent.change(form.getByLabelText('Date'), { target: { value: '2026-12-21' } });

    fireEvent.click(save);
    expect((await form.findByRole('alert')).textContent).toContain('What you entered is still here.');
    expect(form.getByLabelText<HTMLInputElement>('Name').value).toBe('Biology midterm');
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: /days left/ })).toBeDefined();

    const [first, second] = writes();
    expect(first.body).toEqual({ name: 'Biology midterm', date: '2026-12-21', type: 'EXAM', covers: ['deck-1'] });
    expect(second).toEqual(first);
  });

  it('starts a fresh exam after a save whose answer was lost, so the saved one isn’t replaced', async () => {
    let saved: Exam[] = [];
    let connected = true;
    api(
      () => {
        if (connected) return overview(saved);
        connected = true;
        throw new TypeError('Failed to fetch');
      },
      async (path) => {
        saved = [{ ...midterm, id: path.split('/').at(-1)! }];
        connected = false;
        return jsonResponse(500);
      },
    );
    renderApp('/today');
    const form = await openNewExam();
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Biology midterm' } });
    fireEvent.change(form.getByLabelText('Date'), { target: { value: '2026-12-21' } });
    fireEvent.click(form.getByLabelText('Exam'));
    toggleDeck('Cell Biology');
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await form.findByRole('alert');
    expect(await screen.findByText(/^Biology midterm$/)).toBeDefined();
    expect(form.getByLabelText<HTMLInputElement>('Name').value).toBe('Biology midterm');
    fireEvent.click(form.getByRole('button', { name: 'Close' }));

    fireEvent.click(await screen.findByRole('button', { name: /Biology midterm/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add a quiz or exam' }));
    const next = within(await screen.findByRole('dialog', { name: 'New quiz or exam' }));
    expect(next.getByLabelText<HTMLInputElement>('Name').value).toBe('');
  });

  it('finishes a save and a removal whose answers were lost', async () => {
    let saved = [midterm];
    const writes = api(
      () => overview(saved),
      async () => {
        saved = writes().at(-1)!.method === 'DELETE' ? [] : [{ ...midterm, name: 'Biology finals' }];
        throw new TypeError('Failed to fetch');
      },
    );
    renderApp('/today');
    const form = await openSavedExam();
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Biology finals' } });
    fireEvent.click(form.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Changes saved.')).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(await screen.findByRole('button', { name: /Biology finals/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Biology finals.*Exam/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Edit exam/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Remove exam?' })).getByRole('button', { name: 'Remove' }),
    );
    expect(await screen.findByText('Exam removed.')).toBeDefined();
    expect(writes().map(({ method }) => method)).toEqual(['PUT', 'DELETE']);
  });

  it('reports a save and a removal made offline, and the sheet can still close', async () => {
    let connected = true;
    api(
      () => {
        if (!connected) throw new TypeError('Failed to fetch');
        return overview([midterm]);
      },
      () => Promise.reject(new TypeError('Failed to fetch')),
    );
    renderApp('/today');
    const form = await openSavedExam();
    connected = false;
    onlineManager.setOnline(false);
    try {
      fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Biology finals' } });
      fireEvent.click(form.getByRole('button', { name: 'Save changes' }));
      expect((await form.findByRole('alert')).textContent).toContain('We couldn’t confirm the save.');
      expect(isUnavailable(form.getByRole('button', { name: 'Save changes' }))).toBe(false);

      fireEvent.click(form.getByRole('button', { name: 'Remove' }));
      const confirmation = within(screen.getByRole('dialog', { name: 'Remove exam?' }));
      fireEvent.click(confirmation.getByRole('button', { name: 'Remove' }));
      expect((await confirmation.findByRole('alert')).textContent).toContain('We couldn’t confirm the removal.');
      fireEvent.click(confirmation.getByRole('button', { name: 'Keep' }));
      const edit = within(screen.getByRole('dialog', { name: 'Edit exam' }));
      fireEvent.click(edit.getByRole('button', { name: 'Close' }));
      expect(screen.getByRole('dialog', { name: 'Biology midterm' })).toBeDefined();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('keeps the form and says why when the only deck is deleted elsewhere, then focuses the page', async () => {
    let choices = [cells];
    api(
      () => overview([], {}, choices),
      async () => {
        choices = [];
        return jsonResponse(409, { reason: 'DECK_UNAVAILABLE' });
      },
    );
    renderApp('/today');
    const form = await openNewExam();
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Biology midterm' } });
    fireEvent.change(form.getByLabelText('Date'), { target: { value: '2026-12-21' } });
    fireEvent.click(form.getByLabelText('Exam'));
    fireEvent.click(form.getByRole('button', { name: 'Save' }));

    expect((await form.findByRole('alert')).textContent).toContain('no longer in your Library');
    expect(await form.findByText('Create a deck or save a reviewer first.')).toBeDefined();
    expect(form.getByLabelText<HTMLInputElement>('Name').value).toBe('Biology midterm');
    fireEvent.click(form.getByRole('button', { name: 'Close' }));
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Your review' }));
  });

  it('saves only what changed here over a date moved on another device', async () => {
    let saved = midterm;
    const writes = api(
      () => overview([saved]),
      async () => jsonResponse(200, overview([saved])),
    );
    const { queryClient } = renderApp('/today');
    const form = await openSavedExam();
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Biology finals ' } });
    saved = { ...midterm, date: '2027-01-08', daysLeft: 23 };
    void queryClient.invalidateQueries();

    await waitFor(() => expect(form.getByLabelText<HTMLInputElement>('Date').value).toBe('2027-01-08'));
    fireEvent.click(form.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].body).toMatchObject({ name: 'Biology finals', date: '2027-01-08' });
  });

  it('waits for a whole year before it refuses a typed date', async () => {
    api(overview([]));
    renderApp('/today');
    const form = await openNewExam();
    const date = form.getByLabelText('Date');
    fireEvent.focus(date);
    fireEvent.change(date, { target: { value: '0202-12-21' } });
    expect(form.queryByText(/^Choose a date from today/)).toBeNull();
    fireEvent.blur(date);
    expect(form.getByText(/^Choose a date from today/)).toBeDefined();
  });

  it('keeps what was typed when the new exam is closed and opened again', async () => {
    api(overview([]));
    renderApp('/today');
    const form = await openNewExam();
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Finals' } });
    fireEvent.click(form.getByRole('button', { name: 'Close' }));

    const reopened = await openNewExam();
    expect(reopened.getByLabelText<HTMLInputElement>('Name').value).toBe('Finals');
  });

  it.each([
    ['DECK_UNAVAILABLE', 409, /no longer in your Library/],
    ['EXAM_LIMIT', 409, /limit of saved quizzes and exams/],
    ['INVALID_DATE', 422, /Choose a date from today/],
    ['something new', 409, /We couldn’t confirm the save/],
  ])('explains a save refused for %s', async (reason, status, message) => {
    api(overview([midterm]), async () => jsonResponse(status, { reason }));
    renderApp('/today');
    const form = await openSavedExam();
    expect(isUnavailable(form.getByRole('button', { name: 'Save changes' }))).toBe(true);

    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Biology finals' } });
    fireEvent.click(form.getByRole('button', { name: 'Save changes' }));
    expect((await form.findByRole('alert')).textContent).toMatch(message);
  });

  it.each([
    [1, 'without a search', 0],
    [6, 'without a search', 0],
    [7, 'with a search', 1],
  ])('lists %i decks in their own step %s', async (count, _, searches) => {
    api(overview([], {}, manyChoices.slice(0, count)));
    renderApp('/today');
    const form = await openNewExam();
    expect(form.queryAllByRole('checkbox')).toHaveLength(0);
    const picker = openDeckChoices();
    expect(picker.getAllByRole('checkbox')).toHaveLength(count);
    expect(picker.queryAllByRole('searchbox')).toHaveLength(searches);
  });

  it('finds decks by name in their own step, then names them in the form and saves them', async () => {
    const writes = api(overview([], {}, manyChoices), async () => jsonResponse(200, overview([midterm])));
    renderApp('/today');
    const form = await openNewExam();
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Biology midterm' } });
    fireEvent.change(form.getByLabelText('Date'), { target: { value: '2026-12-21' } });
    fireEvent.click(form.getByLabelText('Exam'));
    fireEvent.click(form.getByRole('button', { name: 'Choose decks' }));

    const picker = within(screen.getByRole('dialog', { name: 'Choose decks' }));
    expect(document.activeElement).toBe(picker.getByRole('button', { name: 'Back' }));
    const search = picker.getByRole('searchbox', { name: 'Search decks' });
    fireEvent.change(search, { target: { value: ' BIO ' } });
    expect(picker.getAllByRole('checkbox').map((box) => box.closest('label')?.textContent)).toEqual([
      'Biology 1Paused',
      'Cell Biology',
    ]);
    expect(picker.getByText('Found 2 of 7 decks.')).toBeDefined();
    fireEvent.click(picker.getByLabelText('Cell Biology'));
    fireEvent.click(picker.getByLabelText(/^Biology 1/));
    expect(picker.getByText('2 chosen')).toBeDefined();
    fireEvent.change(search, { target: { value: 'calculos' } });
    expect(picker.getByText('No decks match “calculos”.')).toBeDefined();
    fireEvent.click(picker.getByRole('button', { name: 'Clear deck search' }));
    expect(picker.getAllByRole('checkbox')).toHaveLength(manyChoices.length);
    expect(document.activeElement).toBe(search);
    fireEvent.click(picker.getByRole('button', { name: 'Done' }));

    const chosen = screen.getByRole('button', { name: /^2 decks ?Biology 1, Cell Biology$/ });
    expect(document.activeElement).toBe(chosen);
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await screen.findByRole('button', { name: /days left/ });
    expect(writes()[0].body).toMatchObject({ name: 'Biology midterm', covers: ['deck-1', 'deck-3'] });
  });

  it('lists decks and saved reviewers together from A to Z', async () => {
    const libraryOrder = [
      choice('deck-1', 'Zoology'),
      choice('deck-2', 'Biology 10'),
      choice('deck-3', 'biology 2'),
      choice('deck-4', 'Drama'),
      choice('set-1', 'Anatomy', { savedReviewer: true }),
    ];
    api(overview([], {}, libraryOrder));
    renderApp('/today');
    await openNewExam();
    const picker = openDeckChoices();
    const boxes = picker.getAllByRole('checkbox');
    for (const [index, title] of ['Anatomy', 'biology 2', 'Biology 10', 'Drama', 'Zoology'].entries())
      expect(boxes[index]).toBe(picker.getByLabelText(new RegExp(`^${title}`)));
    fireEvent.click(picker.getByLabelText('Zoology'));
    fireEvent.click(picker.getByLabelText('biology 2'));
    fireEvent.click(picker.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: /^2 decks ?biology 2, Zoology$/ })).toBeDefined();
  });

  it('keeps an open search while decks are removed, and returns to the form when none are left', async () => {
    let choices = manyChoices;
    api(() => overview([], {}, choices));
    renderApp('/today');
    const form = await openNewExam();
    const picker = openDeckChoices();
    const search = picker.getByRole<HTMLInputElement>('searchbox', { name: 'Search decks' });
    search.focus();
    fireEvent.change(search, { target: { value: 'o' } });
    expect(picker.getByText('Found 5 of 7 decks.')).toBeDefined();

    choices = manyChoices.slice(0, 6);
    await returnToTheTab();
    expect(await picker.findByText('Found 4 of 6 decks.')).toBeDefined();
    expect(document.activeElement).toBe(search);
    expect(search.value).toBe('o');
    choices = [];
    await returnToTheTab();
    expect(await form.findByText('Create a deck or save a reviewer first.')).toBeDefined();
    choices = manyChoices;
    await returnToTheTab();
    expect(await form.findByRole('button', { name: 'Choose decks' })).toBeDefined();
    expect(screen.queryByRole('dialog', { name: 'Choose decks' })).toBeNull();
  });

  it('names the first three chosen decks and counts the rest', async () => {
    const covers = ['deck-7', 'deck-5', 'deck-4', 'deck-2', 'deck-1'];
    api(overview([{ ...midterm, covers }], {}, manyChoices));
    renderApp('/today');
    const form = await openSavedExam();
    expect(
      form.getByRole('button', {
        name: /^5 decks ?Algebra, Cell Biology, Drama and 2 more$/,
      }),
    ).toBeDefined();
  });

  it('says why an exam whose decks are all gone can’t be saved until another is chosen', async () => {
    api(overview([{ ...midterm, covers: [] }]));
    renderApp('/today');
    const form = await openSavedExam();
    const decks = form.getByRole('group', { name: /^Decks it covers/ });
    const hint = form.getByText('Its decks aren’t in your Library anymore.');
    expect(decks.getAttribute('aria-describedby')?.split(' ')).toContain(hint.id);

    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Biology finals' } });
    expect(isUnavailable(form.getByRole('button', { name: 'Save changes' }))).toBe(true);
    toggleDeck('Genetics');
    expect(form.queryByText('Its decks aren’t in your Library anymore.')).toBeNull();
    expect(isUnavailable(form.getByRole('button', { name: 'Save changes' }))).toBe(false);
  });

  it('leaves out that line while the exam still covers a deck', async () => {
    api(overview([midterm]));
    renderApp('/today');
    const form = await openSavedExam();
    toggleDeck('Cell Biology');
    expect(form.queryByText('Its decks aren’t in your Library anymore.')).toBeNull();
  });

  it('leaves out that line on a new exam', async () => {
    api(overview([]));
    renderApp('/today');
    const form = await openNewExam();
    expect(form.getByRole('button', { name: 'Choose decks' })).toBeDefined();
    expect(form.queryByText('Its decks aren’t in your Library anymore.')).toBeNull();
  });

  it('reads the exams once after a refusal, because nothing was saved', async () => {
    api(overview([midterm]), async () => jsonResponse(409, { reason: 'DECK_UNAVAILABLE' }));
    renderApp('/today');
    const form = await openSavedExam();
    const reads = () => vi.mocked(fetch).mock.calls.filter(([path]) => path === '/api/v1/me/exams').length;
    const before = reads();
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Biology finals' } });
    fireEvent.click(form.getByRole('button', { name: 'Save changes' }));
    await form.findByRole('alert');
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
    expect(reads()).toBe(before + 1);
  });

  it('saves an open exam again after another device removed it', async () => {
    let saved = [midterm];
    const writes = api(
      () => overview(saved),
      async () => jsonResponse(200, overview([midterm])),
    );
    const { queryClient } = renderApp('/today');
    const form = await openSavedExam();
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Biology finals' } });
    saved = [];
    void queryClient.invalidateQueries();
    await screen.findByText('Add a quiz or exam date');

    fireEvent.click(form.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({
      path: `/api/v1/me/exams/${midterm.id}`,
      body: { name: 'Biology finals', date: midterm.date, covers: midterm.covers },
    });
  });

  it('names the type another device gave the exam when it is removed', async () => {
    let saved = [midterm];
    api(
      () => overview(saved),
      async () => jsonResponse(200, overview([])),
    );
    const { queryClient } = renderApp('/today');
    const form = await openSavedExam();
    saved = [{ ...midterm, type: 'QUIZ' }];
    void queryClient.invalidateQueries();
    await screen.findByRole('dialog', { name: 'Edit quiz' });

    fireEvent.click(form.getByRole('button', { name: 'Remove' }));
    const confirmation = within(screen.getByRole('dialog', { name: 'Remove quiz?' }));
    fireEvent.click(confirmation.getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Quiz removed.')).toBeDefined();
  });

  it('changes a past exam without asking for a new date', async () => {
    const writes = api(overview([pastQuiz]), async () => jsonResponse(200, overview([pastQuiz])));
    renderApp('/today');
    fireEvent.click(await screen.findByRole('button', { name: /^Quizzes and exams/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Physics quiz/ }));
    const form = within(await screen.findByRole('dialog', { name: 'Edit quiz' }));

    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Physics quiz 1' } });
    fireEvent.click(form.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].body).toMatchObject({ name: 'Physics quiz 1', date: '2026-11-30' });
  });

  it('asks before removing the saved exam, and keeps unsaved changes when the learner keeps it', async () => {
    const writes = api(overview([midterm]), async () => jsonResponse(200, overview([])));
    renderApp('/today');
    const form = await openSavedExam();
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Unsaved name' } });
    fireEvent.click(form.getByRole('button', { name: 'Remove' }));
    let confirmation = within(screen.getByRole('dialog', { name: 'Remove exam?' }));
    expect(confirmation.getByRole('listitem').textContent).toBe('Biology midtermMon, Dec 21');
    expect(confirmation.queryByLabelText('Name')).toBeNull();
    expect(document.activeElement?.textContent).toBe('Keep');

    fireEvent.click(confirmation.getByRole('button', { name: 'Keep' }));
    const edit = within(screen.getByRole('dialog', { name: 'Edit exam' }));
    expect((edit.getByLabelText('Name') as HTMLInputElement).value).toBe('Unsaved name');
    expect(document.activeElement).toBe(edit.getByRole('button', { name: 'Remove' }));
    expect(writes()).toEqual([]);

    fireEvent.click(edit.getByRole('button', { name: 'Remove' }));
    confirmation = within(screen.getByRole('dialog', { name: 'Remove exam?' }));
    fireEvent.click(confirmation.getByRole('button', { name: 'Remove' }));
    expect(await screen.findByRole('button', { name: /^Add a quiz or exam date/ })).toBeDefined();
    expect(writes()).toEqual([{ path: `/api/v1/me/exams/${midterm.id}`, method: 'DELETE', body: undefined }]);
  });
});
