import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, renderApp } from '../../../test/renderApp';
import type { DeckAces, ExamAces } from '../application/examAces';
import type { Exam, ExamOverview } from '../application/exams';

const midterm: Exam = {
  id: '6f1d2c3b-0000-4000-8000-000000000001',
  name: 'Pharmacology midterm',
  date: '2026-12-24',
  type: 'EXAM',
  daysLeft: 8,
  covers: [],
};
const titles = ['Heart', 'Diabetes', 'Antibiotics', 'Pain', 'Asthma', 'Calculations', 'Dengue'];
const counted = (...aces: number[]): DeckAces[] =>
  aces.map((count, index) => ({ id: `deck-${index}`, cards: 12, aces: count }));
const withAces = (...aces: number[]): ExamAces => ({ decks: counted(...aces), dueBeforeExam: true, studyDone: null });
const studied = (cards: number, days: number, decks = 2): ExamAces => ({
  decks: counted(...Array<number>(decks).fill(0)),
  dueBeforeExam: false,
  studyDone: { cards, days },
});

function overview(exam: Partial<Exam>, decks: number): ExamOverview {
  const choices = titles
    .slice(0, decks)
    .map((title, index) => ({ id: `deck-${index}`, title, savedReviewer: false, paused: false, hasCards: true }));
  const covering = { ...midterm, ...exam, covers: choices.map(({ id }) => id) };
  return {
    today: '2026-12-16',
    latestDate: '2027-12-16',
    exams: [covering],
    choices,
    nearest: { date: covering.date, newCards: null, studyDone: null },
    nextStartDay: null,
  };
}

const queue = { totalCards: 8, availableCards: 8, dueCards: 8, newCards: 0, nextReviewDate: null, cards: [] };

async function openList(readAces: () => Response | Promise<Response>, shown: ExamOverview) {
  let exams = shown;
  const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
    if (path === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
    if (path === '/api/v1/auth/csrf')
      return jsonResponse(200, { token: 'form-token', headerName: 'X-XSRF-TOKEN', username: 'learner' });
    if (path === '/api/v1/me/exams') return jsonResponse(200, exams);
    if (init?.method === 'PUT') {
      exams = { ...exams, exams: [{ ...exams.exams[0], ...(JSON.parse(init.body as string) as Partial<Exam>) }] };
      return jsonResponse(200, exams);
    }
    if (path === `/api/v1/me/exams/${midterm.id}/aces`) return readAces();
    if (path.startsWith('/api/v1/cards/due'))
      return jsonResponse(200, { ...queue, topics: [{ id: 'deck-0', title: 'Heart', dueCards: 8 }] });
    return jsonResponse(404);
  });
  vi.stubGlobal('fetch', fetcher);
  renderApp('/today');
  const acesReads = () => fetcher.mock.calls.filter(([path]) => path.endsWith('/aces')).length;
  return { list: await openListFromToday(), acesReads };
}

async function openListFromToday() {
  fireEvent.click(await screen.findByRole('button', { name: /Pharmacology/ }));
  return within(await screen.findByRole('dialog', { name: 'Quizzes and exams' }));
}

async function openRow(list: Awaited<ReturnType<typeof openListFromToday>>) {
  fireEvent.click(list.getByRole('button', { name: /^Pharmacology/ }));
  return within(await screen.findByRole('dialog', { name: /^Pharmacology/ }));
}

async function openSheet(readAces: () => Response | Promise<Response>, exam: Partial<Exam> = {}, decks = 2) {
  return openRow((await openList(readAces, overview(exam, decks))).list);
}

const openWith = (aces: ExamAces, exam?: Partial<Exam>) =>
  openSheet(() => jsonResponse(200, aces), exam, aces.decks.length);

describe('the sheet of an upcoming exam', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-16T01:00:00Z') });
  });
  afterEach(() => vi.useRealTimers());

  it('shows the Aces of each deck, the largest share first', async () => {
    const sheet = await openWith(withAces(3, 12, 0));
    const decks = await sheet.findByRole('region', { name: 'Aces by deck' });
    expect(decks.textContent).toContain('15 Aces');
    const cards = within(decks).getAllByRole('listitem');
    expect(cards.map((card) => card.textContent)).toEqual([
      'Diabetes12 of 12',
      'Heart3 of 12',
      'AntibioticsNo Aces yet',
    ]);
    expect(cards.map((card) => card.querySelector('[data-metal]')?.getAttribute('data-metal'))).toEqual([
      'black-steel',
      'copper',
      undefined,
    ]);
    expect(sheet.getByText('Thu, Dec 24', { selector: '.exam-facts > span' })).toBeDefined();
    expect(sheet.getByText('8 days left')).toBeDefined();
    expect(sheet.getByRole('button', { name: 'Edit exam' })).toBeDefined();
  });

  it.each([
    [{ daysLeft: 8, date: '2026-12-24' }, true, 'Some still need a review before Thu, Dec 24.'],
    [{ daysLeft: 1, date: '2026-12-17' }, true, 'Some still need a review before tomorrow.'],
    [{ daysLeft: 0, date: '2026-12-16' }, true, ''],
    [{ daysLeft: 8, date: '2026-12-24' }, false, ''],
  ])('with %o and an Ace due before the exam: %s, it adds "%s"', async (exam, dueBeforeExam, sentence) => {
    const sheet = await openWith({ ...withAces(4), dueBeforeExam }, exam);
    const explanation = await sheet.findByText(/^An Ace is a card Revue can wait a month or more to ask again\./);
    expect(explanation.textContent).toBe(
      `An Ace is a card Revue can wait a month or more to ask again.${sentence && ` ${sentence}`}`,
    );
  });

  it('holds six cards, and opens the full list and closes it again', async () => {
    const sheet = await openWith(withAces(1, 2, 3, 4, 5, 6, 0));
    const all = await sheet.findByRole('button', { name: 'See all 7 decks' });
    expect(sheet.getAllByRole('listitem')).toHaveLength(6);
    expect(sheet.queryByText('Dengue')).toBeNull();

    fireEvent.click(all);
    expect(sheet.getAllByRole('listitem')).toHaveLength(7);
    expect(sheet.getByText('Dengue')).toBeDefined();
    expect(document.activeElement).toBe(sheet.getByRole('heading', { name: 'Aces by deck' }));

    fireEvent.click(sheet.getByRole('button', { name: 'Show fewer' }));
    expect(sheet.getAllByRole('listitem')).toHaveLength(6);
  });

  it.each([
    [studied(52, 6), '52 cards reviewed over 6 days', '2 decks · Diabetes and Heart'],
    [studied(1, 1, 1), '1 card reviewed over 1 day', '1 deck · Heart'],
    [studied(0, 0, 5), 'You haven’t reviewed these cards yet.', '5 decks · Antibiotics, Asthma, Diabetes and 2 more'],
  ])('hides the row before the first Ace and names the decks', async (aces, text, decks) => {
    const sheet = await openWith(aces, { type: 'QUIZ', name: 'Pharmacology quiz 3' });
    expect(await sheet.findByText(decks)).toBe(
      sheet.getByRole('button', { name: /^Edit quiz/ }).querySelector('.text-muted'),
    );
    expect(sheet.getAllByRole('paragraph').map((line) => line.textContent)).toContain(text);
    expect(sheet.queryByText('Aces by deck')).toBeNull();
  });

  it('reads the Aces again after a failure, and Edit works meanwhile', async () => {
    let fails = true;
    const sheet = await openSheet(() => (fails ? jsonResponse(503) : jsonResponse(200, withAces(4, 0))));
    expect((await sheet.findByRole('alert')).textContent).toContain('Your Aces couldn’t load.');
    expect(sheet.getByRole('button', { name: 'Edit exam' })).toBeDefined();
    fails = false;
    const retry = sheet.getByRole('button', { name: 'Try again' });
    retry.focus();
    fireEvent.click(retry);
    expect(await sheet.findByText('4 Aces')).toBeDefined();
    expect(sheet.queryByRole('alert')).toBeNull();
    expect(sheet.getByText('4 Aces').closest('[tabindex]')).toBe(document.activeElement);
  });

  it('reads the Aces of the nearest exam while the list is open, and only once', async () => {
    const { list, acesReads } = await openList(() => jsonResponse(200, withAces(4, 0)), overview({}, 2));
    await waitFor(() => expect(acesReads()).toBe(1));
    await act(async () => {});
    const sheet = await openRow(list);
    expect(sheet.getByText('4 Aces')).toBeDefined();
    expect(acesReads()).toBe(1);
  });

  it('shows no count from before the decks changed', async () => {
    let answer: Response | Promise<Response> = jsonResponse(200, withAces(4, 0));
    const { list } = await openList(() => answer, overview({}, 2));
    const sheet = await openRow(list);
    await sheet.findByText('4 Aces');
    answer = new Promise<Response>(() => {});
    fireEvent.click(sheet.getByRole('button', { name: 'Edit exam' }));
    const form = within(await screen.findByRole('dialog', { name: 'Edit exam' }));
    fireEvent.click(form.getByRole('button', { name: /^2 decks/ }));
    const picker = within(await screen.findByRole('dialog', { name: 'Choose decks' }));
    fireEvent.click(picker.getByRole('checkbox', { name: 'Heart' }));
    fireEvent.click(picker.getByRole('button', { name: 'Done' }));
    const saving = within(await screen.findByRole('dialog', { name: 'Edit exam' }));
    fireEvent.click(saving.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Changes saved.');

    const reopened = await openRow(await openListFromToday());
    expect(reopened.getByRole('button', { name: 'Edit exam' })).toBeDefined();
    expect(reopened.queryByText('Aces by deck')).toBeNull();
  });

  it('closes when the exam was removed on another device', async () => {
    const { list } = await openList(() => jsonResponse(409, { reason: 'EXAM_CHANGED' }), overview({}, 2));
    fireEvent.click(list.getByRole('button', { name: /^Pharmacology/ }));
    expect(await screen.findByText('This quiz or exam changed on another device.')).toBeDefined();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('says when none of its decks are left', async () => {
    const shown = { ...overview({}, 2), choices: [] };
    const { list } = await openList(() => jsonResponse(200, studied(0, 0, 0)), shown);
    const sheet = await openRow(list);
    expect(sheet.getByText('Its decks aren’t in your Library anymore.')).toBeDefined();
    expect(sheet.queryByText('You haven’t reviewed these cards yet.')).toBeNull();
    expect(sheet.getByRole('button', { name: 'Edit exam' })).toBeDefined();
  });

  it('returns to the sheet and its Edit button when the form closes', async () => {
    const sheet = await openWith(withAces(4, 0));
    await sheet.findByText('4 Aces');
    fireEvent.click(sheet.getByRole('button', { name: 'Edit exam' }));
    const form = within(await screen.findByRole('dialog', { name: 'Edit exam' }));
    await act(async () => fireEvent.click(form.getByRole('button', { name: 'Close' })));
    const reopened = within(await screen.findByRole('dialog', { name: 'Pharmacology midterm' }));
    await waitFor(() => expect(document.activeElement).toBe(reopened.getByRole('button', { name: 'Edit exam' })));
    fireEvent.click(reopened.getByRole('button', { name: 'Close' }));
    expect(await screen.findByRole('dialog', { name: 'Quizzes and exams' })).toBeDefined();
  });
});
