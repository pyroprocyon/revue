import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import {
  addDeck,
  daysAfter,
  expect,
  expectSheetToSettle,
  registerLearner,
  swipe,
  test,
  waitForCardTurn,
} from './fixtures';

async function chooseDeck(page: Page, title: string) {
  await page.getByRole('button', { name: 'Choose decks' }).click();
  const picker = page.getByRole('dialog', { name: 'Choose decks' });
  await picker.getByLabel(title).check();
  await picker.getByRole('button', { name: 'Done' }).click();
}

async function expectLastDeckAboveDone(page: Page, title: string) {
  const picker = page.getByRole('dialog', { name: 'Choose decks' });
  await picker
    .locator('label')
    .first()
    .hover({ position: { x: 8, y: 8 } });
  await expect(async () => {
    await page.mouse.wheel(0, 2000);
    const deck = (await picker.locator('label', { hasText: title }).boundingBox())!;
    const actions = (await picker.locator('.pinned-sheet-actions').boundingBox())!;
    expect(deck.y + deck.height).toBeLessThanOrEqual(actions.y);
  }).toPass();
}

async function expectToFit(sheet: Locator) {
  for (const part of [sheet, sheet.locator('.dialog-scroll')])
    expect(await part.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
}

function examOnPath(page: Page) {
  return page.getByRole('region', { name: 'Study days and next exam' }).getByRole('button');
}

test('a learner saves, changes and removes an exam, and focus follows on Today @student-journey', async ({
  page,
  pilot,
}) => {
  const learner = await registerLearner(page, pilot.origin);
  await addDeck(page, learner, 'Cell Biology', 25);
  const nextExam = examOnPath(page);
  await page.goto('/today');

  await page.getByRole('button', { name: /^Add a quiz or exam date/ }).click();
  const form = page.getByRole('dialog', { name: 'New quiz or exam' });
  await expect(form.getByRole('button', { name: '1 deck Cell Biology' })).toBeVisible();
  const save = form.getByRole('button', { name: 'Save' });
  await expect(save).toHaveAttribute('aria-disabled', 'true');
  await form.getByLabel('Name').fill('Biology midterm');
  await form.getByLabel('Date').fill(daysAfter(learner.today, 2));
  await form.getByText('Exam', { exact: true }).click();
  await save.click();
  await expect(form).toBeHidden();
  await expect(nextExam).toContainText('2 days left');
  await expect(page.getByRole('region', { name: 'Next exam', exact: true })).toContainText(
    '5 cards won’t start in time',
  );
  await expect(nextExam).toBeFocused();

  await page.reload();
  await nextExam.click();
  await page
    .getByRole('dialog', { name: 'Quizzes and exams' })
    .getByRole('button', { name: /^Biology midterm/ })
    .click();
  await page.getByRole('button', { name: /^Edit exam/ }).click();
  const edit = page.getByRole('dialog', { name: 'Edit exam' });
  await edit.getByLabel('Name').fill('Biology finals');
  await edit.getByLabel('Date').fill(learner.today);
  await edit.getByRole('button', { name: 'Save changes' }).click();
  const list = page.getByRole('dialog', { name: 'Quizzes and exams' });
  await expect(page.getByText('Changes saved.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(nextExam).toBeFocused();
  await nextExam.click();
  await list.getByRole('button', { name: /^Biology finals/ }).click();
  await page.getByRole('button', { name: /^Edit exam/ }).click();
  await edit.getByRole('button', { name: 'Remove' }).click();
  const confirmation = page.getByRole('dialog', { name: 'Remove exam?' });
  await expect(confirmation.getByRole('button', { name: 'Keep' })).toBeFocused();
  await confirmation.getByRole('button', { name: 'Keep' }).click();
  await expect(edit.getByRole('button', { name: 'Remove' })).toBeFocused();
  await edit.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('button', { name: /^Edit exam/ })).toBeFocused();
  await page.getByRole('dialog', { name: 'Biology finals' }).getByRole('button', { name: 'Close' }).click();
  await list.getByRole('button', { name: 'Close' }).click();
  await expect(nextExam).toContainText('Today');
  await expect(page.getByText(/won’t start in time/)).toHaveCount(0);
  await expect(nextExam).toBeFocused();

  await nextExam.click();
  await list.getByRole('button', { name: /^Biology finals/ }).click();
  await page.getByRole('button', { name: /^Edit exam/ }).click();
  await edit.getByRole('button', { name: 'Remove' }).click();
  await confirmation.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Add a quiz or exam date/ })).toBeFocused();
});

test('saving an exam puts its unstarted deck first on Today, ready to start @student-journey', async ({
  page,
  pilot,
}) => {
  const learner = await registerLearner(page, pilot.origin);
  await addDeck(page, learner, 'History', 2);
  await addDeck(page, learner, 'Cell Biology', 3);
  await page.goto('/today');
  await expect(page.getByRole('heading', { name: 'No cards due today' })).toBeVisible();

  await page.getByRole('button', { name: /^Add a quiz or exam date/ }).click();
  const form = page.getByRole('dialog', { name: 'New quiz or exam' });
  await form.getByLabel('Name').fill('Biology midterm');
  await form.getByLabel('Date').fill(daysAfter(learner.today, 14));
  await form.getByText('Exam', { exact: true }).click();
  await chooseDeck(page, 'Cell Biology');
  await form.getByRole('button', { name: 'Save' }).click();
  const upNext = page.getByRole('region', { name: 'Up next' });
  await expect(upNext).toContainText('Cell Biology3 new cards · For Biology midterm');
  await expect(examOnPath(page)).toBeFocused();

  await upNext.getByRole('link', { name: 'Start 3 new cards' }).click();
  for (const number of [1, 2, 3]) {
    await expect(page.getByText(`Cell Biology ${number}?`)).toBeVisible();
    await page.getByRole('button', { name: 'Show answer' }).click();
    await waitForCardTurn(page);
    await page.getByRole('button', { name: /^Good:/ }).click();
  }
  await expect(page.getByText('Review complete for Cell Biology')).toBeVisible();
  await page.getByRole('link', { name: 'Back to Today' }).click();
  const celebration = page.getByRole('region', { name: 'Nice work today!' });
  await expect(celebration.getByRole('link', { name: 'Open Library' })).toBeVisible();
});

test('a learner answers how an exam went, then adds, changes and removes its score @student-journey', async ({
  page,
  pilot,
}) => {
  const learner = await registerLearner(page, pilot.origin);
  const deck = await addDeck(page, learner, 'Cell Biology', 1);
  const saved = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
    headers: learner.headers,
    data: { name: 'Biology midterm', date: learner.today, type: 'EXAM', covers: [`deck-${deck}`] },
  });
  await expect(saved).toBeOK();
  pilot.moveExamBack(learner.headers['X-Revue-Learner'], 1);
  await page.goto('/today');

  await expect(page.getByRole('heading', { name: 'Did you take Biology midterm?' })).toBeVisible();
  await page.getByRole('button', { name: 'Yes' }).click();
  const answers = page.getByRole('group', { name: 'How did Biology midterm go?' });
  await expect(page.getByRole('heading', { name: 'How did Biology midterm go?' })).toBeFocused();
  await answers.getByRole('button', { name: 'Not well' }).click();
  await expect(page.getByText('We’re with you for the next one.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Thank you for telling us.' })).toBeFocused();
  await expect(answers).toHaveCount(0);

  await page.getByRole('button', { name: 'Add your score' }).click();
  const score = page.getByRole('dialog', { name: 'Biology midterm score' });
  await score.getByLabel('Your score').fill('42.5');
  await score.getByLabel('Total').fill('50');
  await score.getByRole('button', { name: 'Save score' }).click();
  await expect(page.getByText('Score saved.')).toBeVisible();
  const entry = page.getByRole('button', { name: /^Quizzes and exams/ });
  await expect(entry).toBeVisible();
  await expect(page.getByText(/Not well|42\.5/)).toHaveCount(0);

  await page.reload();
  await entry.click();
  const list = page.getByRole('dialog', { name: 'Quizzes and exams' });
  await list.getByRole('button', { name: /Not well · 42.5 of 50/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Biology midterm', exact: true });
  await sheet.getByRole('button', { name: /^Your score/ }).click();
  await score.getByText('Percent', { exact: true }).click();
  await score.getByRole('textbox', { name: 'Percent' }).fill('84');
  await score.getByRole('button', { name: 'Save score' }).click();
  await expect(page.getByText('Score saved.')).toBeVisible();

  await entry.click();
  await list.getByRole('button', { name: /Not well · 84%/ }).click();
  await sheet.getByRole('button', { name: 'Remove result' }).click();
  await page.getByRole('dialog', { name: 'Remove result?' }).getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('Result removed.')).toBeVisible();
  await expect(page.getByText('Did you take')).toHaveCount(0);
  await entry.click();
  await expect(list.getByRole('button', { name: /^Biology midterm/ })).toContainText('Add your result');
});

test('a learner pauses two decks after an exam, and Today keeps the one a later test covers @student-journey', async ({
  page,
  pilot,
}) => {
  const learner = await registerLearner(page, pilot.origin);
  const biology = await addDeck(page, learner, 'Cell Biology', 1);
  const genetics = await addDeck(page, learner, 'Genetics', 1);
  const chemistry = await addDeck(page, learner, 'Chemistry', 1);
  const covers = [biology, genetics, chemistry].map((deck) => `deck-${deck}`);
  const saveExam = async (name: string, decks: string[]) => {
    const saved = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
      headers: learner.headers,
      data: { name, date: learner.today, type: 'EXAM', covers: decks },
    });
    await expect(saved).toBeOK();
  };
  await saveExam('Midterm', covers);
  pilot.moveExamBack(learner.headers['X-Revue-Learner'], 1);
  await saveExam('Finals', [`deck-${chemistry}`]);
  await page.goto('/today');

  await page.getByRole('button', { name: 'Yes' }).click();
  await page.getByRole('button', { name: 'Not well' }).click();
  await expect(page.getByRole('heading', { name: 'Pause decks from Midterm?' })).toBeVisible();
  await page.getByRole('button', { name: 'Choose decks' }).click();
  const sheet = page.getByRole('dialog', { name: 'Pause decks' });
  await expect(sheet.getByText('Chemistry stays in Today for Finals.')).toBeVisible();
  await sheet.getByText('Select all 2 decks').click();
  await sheet.getByRole('button', { name: 'Pause 2 decks' }).click();
  await expect(page.getByText('2 decks paused.')).toBeVisible();
  await expect(sheet).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Chemistry' })).toBeVisible();
  await expect(page.getByText('Cell Biology')).toHaveCount(0);
  await expect(page.getByText(/^Pause decks/)).toHaveCount(0);

  await page.goto('/library');
  await page.getByRole('button', { name: 'Review status: Active' }).click();
  await page.getByRole('button', { name: 'Paused 2' }).click();
  await expect(page.getByRole('link', { name: /Cell Biology/ })).toBeVisible();
});

test.describe('phone exam result', () => {
  test.use({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 763 },
    screen: { width: 390, height: 844 },
  });

  test('a double tap on Yes answers nothing, and one on an answer keeps it when the answers move', async ({
    page,
    pilot,
  }) => {
    const learner = await registerLearner(page, pilot.origin);
    const deck = await addDeck(page, learner, 'Cell Biology', 1);
    const saved = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
      headers: learner.headers,
      data: { name: 'Biology midterm', date: learner.today, type: 'EXAM', covers: [`deck-${deck}`] },
    });
    await expect(saved).toBeOK();
    pilot.moveExamBack(learner.headers['X-Revue-Learner'], 1);
    const answers: unknown[] = [];
    const overview = await (await page.request.get('/api/v1/me/exams')).json();
    // A real save can take longer than a double tap on a busy computer.
    await page.route('**/api/v1/me/exams/*/result', async (route) => {
      const { feel } = route.request().postDataJSON();
      answers.push({ feel });
      const result = { feel, score: null, total: null, scoreKind: null, savedOn: overview.today, studyDays: 1 };
      await route.fulfill({ json: { ...overview, exams: [{ ...overview.exams[0], result }] } });
    });
    await page.goto('/today');

    const doubleTap = async (name: string, heightShare: number, then: string) => {
      const button = page.getByRole('button', { name, exact: true });
      await button.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const box = (await button.boundingBox())!;
      const finger = { x: box.x + box.width / 2, y: box.y + box.height * heightShare };
      await page.touchscreen.tap(finger.x, finger.y);
      await page.waitForFunction(
        ({ x, y, text }) => document.elementFromPoint(x, y)?.closest('button')?.textContent === text,
        { ...finger, text: then },
      );
      await page.touchscreen.tap(finger.x, finger.y);
    };
    await expect(page.getByRole('button', { name: 'Yes' })).toBeVisible();
    await doubleTap('Yes', 0.9, 'Not well');
    await expect(page.getByRole('heading', { name: 'How did Biology midterm go?' })).toBeFocused();
    expect(answers).toEqual([]);

    await page.getByRole('button', { name: 'Badly', exact: true }).scrollIntoViewIfNeeded();
    const badly = (await page.getByRole('button', { name: 'Badly', exact: true }).boundingBox())!;
    const finger = { x: badly.x + badly.width / 2, y: badly.y + badly.height / 2 };
    await page.touchscreen.tap(finger.x, finger.y);
    await expect(page.getByRole('heading', { name: 'Thank you for telling us.' })).toBeVisible();
    await page.touchscreen.tap(finger.x, finger.y);
    await expect(page.getByRole('heading', { name: 'Thank you for telling us.' })).toBeVisible();
    expect(answers).toEqual([{ feel: 'BADLY' }]);
  });

  test('a swipe moves only the decks to pause, and a drag on the title or in a short menu closes the sheet', async ({
    page,
    pilot,
  }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    const learner = await registerLearner(page, pilot.origin);
    const covers: string[] = [];
    for (const title of ['Algebra', 'Biology', 'Chemistry', 'Drama', 'Economics', 'Geometry'])
      covers.push(`deck-${await addDeck(page, learner, title, 1)}`);
    const saved = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
      headers: learner.headers,
      data: { name: 'Midterm', date: learner.today, type: 'EXAM', covers },
    });
    await expect(saved).toBeOK();
    pilot.moveExamBack(learner.headers['X-Revue-Learner'], 1);
    await page.goto('/today');
    for (const name of ['Yes', 'Not well', 'Choose decks']) await page.getByRole('button', { name }).press('Enter');

    const sheet = page.getByRole('dialog', { name: 'Pause decks' });
    const title = sheet.getByRole('heading', { name: 'Pause decks' });
    await expect(sheet.getByText('Select all 6 decks')).toBeVisible();
    await expectSheetToSettle(sheet);
    const titleTop = (await title.boundingBox())!.y;
    await swipe(page, sheet.getByText('Drama'), -200);
    await expect(sheet.getByText('Geometry')).toBeInViewport({ ratio: 1 });
    expect((await title.boundingBox())!.y).toBe(titleTop);
    expect(await sheet.evaluate((dialog) => dialog.scrollHeight - dialog.clientHeight)).toBe(0);
    await swipe(page, title, 400);
    await expect(sheet).toHaveCount(0);

    await page.goto('/library');
    await page.getByRole('button', { name: 'Library actions' }).tap();
    const menu = page.getByRole('dialog', { name: 'Library' });
    await expectSheetToSettle(menu);
    await swipe(page, menu.getByRole('link', { name: 'Recently deleted' }), 200);
    await expect(menu).toHaveCount(0);
  });
});

test('on a phone, a learner with dozens of tests finds an old one by name and keeps Add in reach', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 390, height: 763 });
  const learner = await registerLearner(page, pilot.origin);
  const deck = await addDeck(page, learner, 'Cell Biology', 1);
  const subjects = ['Chemistry', 'Physics', 'Biology', 'History'];
  for (let index = 0; index < 24; index++) {
    const saved = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
      headers: learner.headers,
      data: {
        name: `${subjects[index % 4]} quiz ${index + 1}`,
        date: daysAfter(learner.today, index * 12),
        type: 'QUIZ',
        covers: [`deck-${deck}`],
      },
    });
    await expect(saved).toBeOK();
  }
  pilot.moveExamBack(learner.headers['X-Revue-Learner'], 300);
  const ahead = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
    headers: learner.headers,
    data: { name: 'Biology finals', date: daysAfter(learner.today, 3), type: 'EXAM', covers: [`deck-${deck}`] },
  });
  await expect(ahead).toBeOK();
  await page.goto('/today');

  await examOnPath(page).click();
  const list = page.getByRole('dialog', { name: 'Quizzes and exams' });
  const add = list.getByRole('button', { name: 'Add a quiz or exam' });
  await expect(list.getByRole('button', { name: 'Upcoming 1' })).toHaveAttribute('aria-pressed', 'true');
  await expect(add).toBeInViewport({ ratio: 1 });

  await list.getByRole('button', { name: 'Past 24' }).click();
  await expect(add).toBeInViewport({ ratio: 1 });
  const close = list.getByRole('button', { name: 'Close' });
  await list.getByRole('button', { name: /^Chemistry quiz 21\b/ }).scrollIntoViewIfNeeded();
  await expect(close).toBeInViewport({ ratio: 1 });
  await expect(add).toBeInViewport({ ratio: 1 });
  await list.getByRole('button', { name: /^Biology quiz 3\b/ }).click();
  await page
    .getByRole('dialog', { name: 'Biology quiz 3', exact: true })
    .getByRole('button', { name: 'Close' })
    .click();
  await expect(list.getByRole('button', { name: /^Biology quiz 3\b/ })).toBeFocused();
  await expect(list.getByRole('button', { name: /^Biology quiz 3\b/ })).toBeInViewport();

  const top = (name: RegExp) =>
    list.getByRole('button', { name }).evaluate((row) => Math.round(row.getBoundingClientRect().top));
  await list.getByRole('button', { name: /^Biology quiz 11\b/ }).scrollIntoViewIfNeeded();
  const topBeforeSearch = await top(/^Biology quiz 11\b/);
  const openSearch = list.getByRole('button', { name: 'Search quizzes and exams' });
  await openSearch.click();
  const search = list.getByRole('searchbox', { name: 'Search quizzes and exams' });
  await expect(search).toBeFocused();
  await expect(search).toBeInViewport({ ratio: 1 });
  await search.fill('no such test');
  await expect(list.getByRole('status')).toHaveText('No quizzes or exams match “no such test”.');
  const sheetHeight = await list.evaluate((sheet: HTMLElement) => sheet.offsetHeight);
  await search.fill('biology');
  await expect(list.getByRole('status')).toHaveText('7 tests match');
  await expect(list.getByRole('listitem').first()).toContainText('Biology finals');
  await search.fill('chemistry');
  await expect(list.getByRole('status')).toHaveText('6 tests match');
  expect(await list.evaluate((sheet: HTMLElement) => sheet.offsetHeight)).toBe(sheetHeight);
  await list.getByRole('button', { name: /^Chemistry quiz 1\b/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Chemistry quiz 1', exact: true });
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(list.getByRole('searchbox', { name: 'Search quizzes and exams' })).toHaveValue('chemistry');
  await expect(list.getByRole('listitem')).toHaveCount(6);
  await expect(add).toBeInViewport({ ratio: 1 });

  await list.getByRole('button', { name: 'Cancel' }).click();
  await expect(openSearch).toBeFocused();
  await expect(list.getByRole('listitem')).toHaveCount(24);
  expect(await top(/^Biology quiz 11\b/)).toBe(topBeforeSearch);
});

test('a learner with only past tests sees the whole first test under its month, also while searching', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 390, height: 763 });
  const learner = await registerLearner(page, pilot.origin);
  const deck = await addDeck(page, learner, 'Cell Biology', 1);
  const addPastQuiz = async (name: string) => {
    const saved = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
      headers: learner.headers,
      data: { name, date: learner.today, type: 'QUIZ', covers: [`deck-${deck}`] },
    });
    await expect(saved).toBeOK();
  };
  const list = page.getByRole('dialog', { name: 'Quizzes and exams' });
  const openList = async () => {
    await page.goto('/today');
    await page.getByRole('button', { name: /^Quizzes and exams/ }).click();
    await expectSheetToSettle(list);
  };
  const expectFirstTestBelowMonth = async () => {
    const month = (await list.getByRole('heading', { level: 3 }).first().boundingBox())!;
    const tests = (await list.getByRole('list').first().boundingBox())!;
    expect(tests.y).toBeGreaterThanOrEqual(month.y + month.height);
  };

  await addPastQuiz('Biology quiz');
  pilot.moveExamBack(learner.headers['X-Revue-Learner'], 10);
  await openList();
  await expectFirstTestBelowMonth();

  for (let quiz = 1; quiz <= 6; quiz++) await addPastQuiz(`Chemistry quiz ${quiz}`);
  pilot.moveExamBack(learner.headers['X-Revue-Learner'], 10);
  await openList();
  await expectFirstTestBelowMonth();
  await list.getByRole('button', { name: 'Search quizzes and exams' }).click();
  await expect(list.getByRole('searchbox')).toBeFocused();
  await expectFirstTestBelowMonth();
});

const withVisibleScrollbars = test.extend({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

withVisibleScrollbars(
  'on a desktop, a long exam list stays shorter than the screen and in line beside its scrollbar',
  async ({ page, pilot }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const learner = await registerLearner(page, pilot.origin);
    const deck = await addDeck(page, learner, 'Cell Biology', 1);
    for (let index = 0; index < 12; index++) {
      const saved = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
        headers: learner.headers,
        data: {
          name: `Pathophysiology and Clinical Correlation quiz ${index + 1}`,
          date: daysAfter(learner.today, index),
          type: 'QUIZ',
          covers: [`deck-${deck}`],
        },
      });
      await expect(saved).toBeOK();
    }
    await page.goto('/today');
    await examOnPath(page).click();
    // Classic Windows scrollbars are 17 px wide, and Linux's are 2 px narrower.
    await page.addStyleTag({ content: '.exam-list-scroll::-webkit-scrollbar { width: 17px; }' });
    const list = page.getByRole('dialog', { name: 'Quizzes and exams' });
    const box = async (part: Locator) => (await part.boundingBox())!;
    const right = async (part: Locator) => {
      const { x, width } = await box(part);
      return Math.round(x + width);
    };
    const rows = list.getByRole('list').first();
    const add = list.getByRole('button', { name: 'Add a quiz or exam' });

    const area = list.locator('.exam-list-scroll');
    expect(await area.evaluate((element: HTMLElement) => element.offsetWidth - element.clientWidth)).toBe(17);
    const { width, height } = await box(list);
    expect([width, height]).toEqual([672, 704]);
    const closeRight = await right(list.getByRole('button', { name: 'Close' }));
    expect([await right(rows), await right(add)]).toEqual([closeRight, closeRight]);

    await list.getByRole('button', { name: 'Search quizzes and exams' }).click();
    const search = list.getByRole('searchbox');
    await search.fill('quiz');
    await expect(list.getByRole('status')).toHaveText('12 tests match');
    expect(await area.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
    expect([await right(rows), await right(add)]).toEqual([closeRight, closeRight]);

    await search.fill('quiz 1');
    await expect(list.getByRole('status')).toHaveText('4 tests match');
    expect((await box(list)).height).toBe(height);
    expect([await right(rows), await right(add)]).toEqual([closeRight, closeRight]);
  },
);

test('the four answers stay whole at 200% text on the smallest phone', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const learner = await registerLearner(page, pilot.origin);
  const deck = await addDeck(page, learner, 'Cell Biology', 1);
  const saved = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
    headers: learner.headers,
    data: { name: 'Biology midterm', date: learner.today, type: 'EXAM', covers: [`deck-${deck}`] },
  });
  await expect(saved).toBeOK();
  pilot.moveExamBack(learner.headers['X-Revue-Learner'], 1);
  await page.goto('/today');
  await page.getByRole('button', { name: 'Yes' }).click();
  const answers = page.getByRole('group', { name: 'How did Biology midterm go?' });
  const columns = () =>
    answers
      .getByRole('button')
      .evaluateAll((buttons) => new Set(buttons.map((button) => Math.round(button.getBoundingClientRect().left))).size);
  expect(await columns()).toBe(2);

  await page.evaluate(() => void (document.documentElement.style.fontSize = '200%'));
  expect(await columns()).toBe(1);
  const brokenWords = await answers.locator('button > span').evaluateAll((labels) =>
    labels
      .filter((label) => {
        const text = document.createRange();
        text.selectNodeContents(label);
        const lines = new Set([...text.getClientRects()].map(({ top }) => Math.round(top)));
        return lines.size > label.textContent.split(' ').length;
      })
      .map((label) => label.textContent),
  );
  expect(brokenWords).toEqual([]);
});

function wordsOnTwoLines(texts: Locator) {
  return texts.evaluateAll((elements) =>
    elements.flatMap((element) =>
      [...element.textContent.matchAll(/\S+/g)]
        .filter(({ 0: word, index }) => {
          const letters = document.createRange();
          letters.setStart(element.firstChild!, index);
          letters.setEnd(element.firstChild!, index + word.length);
          return letters.getClientRects().length > 1;
        })
        .map(([word]) => word),
    ),
  );
}

async function serveKeepersOfSevenDecks(page: Page, decks: readonly string[]) {
  const keepers = [1200, 1150, 700, 400, 200, 10, 0];
  const aces = [1200, 900, 450, 100, 0, 0, 0];
  await page.route('**/api/v1/me/exams/*/aces', (route) =>
    route.fulfill({
      json: {
        decks: decks.map((id, index) => ({ id, cards: 1200, keepers: keepers[index], aces: aces[index] })),
        dueBeforeExam: true,
        studyDone: null,
      },
    }),
  );
}

test.describe('Keepers by deck', () => {
  test.use({ hasTouch: true });

  test('a phone swipes the decks and opens them all without moving the sheet sideways', async ({ page, pilot }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const learner = await registerLearner(page, pilot.origin);
    const covers: string[] = [];
    const longest = 'Cellular respiration, photosynthesis and energy';
    for (const title of ['Biology', longest, 'Chemistry', 'Drama', 'Economics', 'Geometry', 'Health'])
      covers.push(`deck-${await addDeck(page, learner, title, 1)}`);
    await serveKeepersOfSevenDecks(page, covers);
    const saved = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
      headers: learner.headers,
      data: { name: 'Biology midterm', date: daysAfter(learner.today, 1), type: 'EXAM', covers },
    });
    await expect(saved).toBeOK();
    await page.goto('/today');
    await examOnPath(page).tap();
    await page
      .getByRole('dialog', { name: 'Quizzes and exams' })
      .getByRole('button', { name: /^Biology midterm/ })
      .tap();

    const sheet = page.getByRole('dialog', { name: 'Biology midterm' });
    const decks = sheet.getByRole('region', { name: 'Keepers by deck' });
    const cards = decks.getByRole('listitem');
    await expect(decks).toContainText('3,660 Keepers · 2,650 Aces');
    await expect(cards).toHaveCount(6);
    await expectSheetToSettle(sheet);
    await expect(cards.first()).toBeInViewport({ ratio: 1 });
    await expect(cards.last()).not.toBeInViewport();
    const row = decks.getByRole('list');
    await row.evaluate((list) => list.scrollTo({ left: list.scrollWidth, behavior: 'instant' }));
    await expect(cards.last()).toBeInViewport({ ratio: 0.9 });
    const cutOff = (await cards.evaluateAll(
      (items) =>
        items.map((item) => item.firstElementChild!).filter((card) => card.scrollHeight > card.clientHeight).length,
    )) as number;
    expect(cutOff, 'cards with text past their edge').toBe(0);
    const sideways = () => sheet.evaluate((dialog) => dialog.scrollWidth - dialog.clientWidth);
    expect(await sideways()).toBe(0);

    await decks.getByRole('button', { name: 'See all 7 decks' }).tap();
    await expect(cards).toHaveCount(7);
    const rims = await cards
      .locator('.ace-tag')
      .evaluateAll((tags) => tags.map((tag) => Number.parseFloat(getComputedStyle(tag).borderTopWidth)));
    expect(rims, 'the rim from every card an Ace to under a third').toEqual([3, 3, 2, 1]);
    await expect(decks.getByRole('heading', { name: 'Keepers by deck' })).toBeFocused();
    expect(await sideways()).toBe(0);
    await expect(decks).toContainText('Some Keepers still need a review before tomorrow.');

    for (const viewport of [
      { width: 390, height: 763 },
      { width: 1032, height: 1332 },
    ]) {
      await page.setViewportSize(viewport);
      await expectSheetToSettle(sheet);
      expect(await wordsOnTwoLines(cards.locator('.font-medium')), `deck names at ${viewport.width} px`).toEqual([]);
    }

    await page.setViewportSize({ width: 390, height: 763 });
    await page.evaluate(() => void (document.documentElement.style.fontSize = '150%'));
    await expectSheetToSettle(sheet);
    const pastTheirEdge = await cards.evaluateAll(
      (rows) => rows.filter((row) => row.scrollWidth > row.clientWidth).length,
    );
    expect(pastTheirEdge, 'rows of the full list with counts past their edge').toBe(0);
    await page.evaluate(() => void (document.documentElement.style.fontSize = ''));

    await decks.getByRole('button', { name: 'Show fewer' }).tap();
    await page.setViewportSize({ width: 744, height: 1089 });
    await expectSheetToSettle(sheet);
    const tagHeights = await cards
      .locator('.ace-tag')
      .evaluateAll((tags) => tags.map((tag) => tag.clientHeight + 2 * tag.clientTop));
    expect(new Set(tagHeights).size, 'heights of the Ace tags in one row').toBe(1);
    await page.evaluate(() => void (document.documentElement.style.fontSize = '200%'));
    await expectSheetToSettle(sheet);
    expect(await wordsOnTwoLines(cards.locator('.ace-tag > *')), 'Ace tags with large text').toEqual([]);
  });
});

/** Opens yesterday's exam with made-up counts, because real Aces take weeks of reviews. */
async function openPastExamWithHand(
  page: Page,
  pilot: { origin: string; moveExamBack: (username: string, days: number) => void },
  name: string,
) {
  const learner = await registerLearner(page, pilot.origin);
  const deck = await addDeck(page, learner, 'Cell Biology', 1);
  const saved = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
    headers: learner.headers,
    data: { name, date: learner.today, type: 'EXAM', covers: [`deck-${deck}`] },
  });
  await expect(saved).toBeOK();
  pilot.moveExamBack(learner.headers['X-Revue-Learner'], 1);
  await page.route('**/api/v1/me/exams/*/aces', (route) =>
    route.fulfill({
      json: {
        decks: [{ id: `deck-${deck}`, cards: 5000, keepers: 4900, aces: 4210 }],
        dueBeforeExam: false,
        studyDone: null,
      },
    }),
  );
  await page.goto('/today');
  await page.getByRole('button', { name: /^Quizzes and exams/ }).click();
  await page
    .getByRole('dialog', { name: 'Quizzes and exams' })
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();
  const sheet = page.getByRole('dialog', { name });
  await expect(sheet.getByRole('region', { name: 'Your hand on exam day' })).toBeVisible();
  await expectSheetToSettle(sheet);
  return sheet;
}

test('answering on a phone held sideways leaves the answers above the hand, whose cards are dealt only once', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  const sheet = await openPastExamWithHand(page, pilot, 'Pharmacology midterm');
  const hand = sheet.getByRole('region', { name: 'Your hand on exam day' });
  const lastAnswer = sheet.getByRole('button', { name: 'Very well' });
  await expect(hand, 'a sheet the session check reopens has no deal left to play').not.toHaveAttribute('data-dealing');
  const spaceBelowAnswers = async () => (await hand.boundingBox())!.y - (await lastAnswer.boundingBox())!.y;
  expect(await spaceBelowAnswers()).toBeGreaterThan(0);

  await lastAnswer.click();
  await expect(sheet.getByText('Nice work.')).toBeVisible();
  await expect(sheet.getByText('Good or bad, your answer helps us.')).toBeHidden();
  await expectSheetToSettle(sheet);
  expect(
    await spaceBelowAnswers(),
    'without the line above them, the answers would now fit under the hand',
  ).toBeGreaterThan(0);
});

test('on the smallest phone, a past exam shows its answers and its hand, and only one part of the sheet scrolls', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const name = 'Pharmacology and therapeutics comprehensive midterm part two';
  const sheet = await openPastExamWithHand(page, pilot, name);
  const hand = sheet.getByRole('region', { name: 'Your hand on exam day' });
  const answers = sheet.getByRole('group').getByRole('button');
  const lastRow = sheet.getByRole('button', { name: 'Edit exam' });
  const close = sheet.getByRole('button', { name: 'Close' });
  const scrolls = (part: Locator) => part.evaluate((element) => element.scrollHeight > element.clientHeight + 1);
  await expect(hand).toContainText('4,900 Keepers');
  await expect(hand).toContainText('4,210 Aces');
  await expectSheetToSettle(sheet);
  await expect(hand).toBeInViewport({ ratio: 1 });
  await expect(answers.last()).toBeInViewport({ ratio: 1 });
  expect(await scrolls(sheet), 'the title stays').toBe(false);

  await page.evaluate(() => void (document.documentElement.style.fontSize = '200%'));
  for (const viewport of [
    { width: 320, height: 567 },
    { width: 568, height: 320 },
  ]) {
    await page.setViewportSize(viewport);
    await expectSheetToSettle(sheet);
    expect(await scrolls(sheet), 'the whole sheet scrolls').toBe(true);
    expect(await sheet.locator('.dialog-scroll').evaluate((part) => getComputedStyle(part).overflowY)).toBe('visible');
    expect(await sheet.evaluate((dialog) => dialog.scrollWidth - dialog.clientWidth)).toBe(0);
    await expect(async () => {
      await close.focus();
      await lastRow.focus();
      await expect(lastRow).toBeInViewport({ ratio: 1, timeout: 200 });
    }, 'a focused row shows whole').toPass({ timeout: 5000 });
    await expect(close).toBeInViewport({ ratio: 1 });
  }

  await page.evaluate(() => void (document.documentElement.style.fontSize = ''));
  await page.setViewportSize({ width: 568, height: 320 });
  await page.setViewportSize({ width: 763, height: 370 });
  await expectSheetToSettle(sheet);
  await sheet.locator('.dialog-scroll').evaluate((part) => part.scrollTo({ top: 0, behavior: 'instant' }));
  await expect(answers.last(), 'the answers come before the hand on a phone held sideways').toBeInViewport({
    ratio: 1,
  });
  expect((await hand.boundingBox())!.y).toBeGreaterThan((await answers.last().boundingBox())!.y);
});

test.describe('a phone turned sideways with a form open', () => {
  test.use({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });

  test('still scrolls the form with a finger', async ({ page, pilot }) => {
    const learner = await registerLearner(page, pilot.origin);
    await addDeck(page, learner, 'Cell Biology', 2);
    await page.goto('/today');
    await page.getByRole('button', { name: /^Add a quiz or exam date/ }).tap();
    const form = page.getByRole('dialog', { name: 'New quiz or exam' });
    await expectSheetToSettle(form);
    await page.setViewportSize({ width: 750, height: 340 });
    await expectSheetToSettle(form);
    const fields = form.locator('.dialog-scroll');
    await swipe(page, fields, -80);
    await expect.poll(() => fields.evaluate((part) => part.scrollTop)).toBeGreaterThan(0);
  });
});

test('a learner saves an exam with the keyboard alone', async ({ page, pilot }) => {
  const learner = await registerLearner(page, pilot.origin);
  await addDeck(page, learner, 'Cell Biology', 2);
  await page.goto('/today');
  const add = page.getByRole('button', { name: /^Add a quiz or exam date/ });
  await add.focus();
  await page.keyboard.press('Enter');
  const form = page.getByRole('dialog', { name: 'New quiz or exam' });
  await expect(form.getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  await expect(add).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(form.getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.type('Biology quiz');
  await form.getByLabel('Date').focus();
  const [year, month, day] = learner.today.split('-');
  await page.keyboard.type(`${month}${day}${year}`);
  await expect(form.getByLabel('Date')).toHaveValue(learner.today);
  await form.getByLabel('Quiz').focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  const decks = form.getByRole('button', { name: '1 deck Cell Biology' });
  await expect(decks).toBeFocused();
  await page.keyboard.press('Enter');
  const picker = page.getByRole('dialog', { name: 'Choose decks' });
  await expect(picker.getByRole('button', { name: 'Back' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(picker.getByLabel('Cell Biology')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(decks).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(form.getByRole('button', { name: 'Save' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Quiz saved.')).toBeVisible();
  await expect(examOnPath(page)).toContainText('Biology quiz');
  await expect(examOnPath(page)).toBeFocused();

  await page.keyboard.press('Enter');
  await page
    .getByRole('dialog', { name: 'Quizzes and exams' })
    .getByRole('button', { name: /^Biology quiz/ })
    .press('Enter');
  await page.getByRole('button', { name: /^Edit quiz/ }).press('Enter');
  const edit = page.getByRole('dialog', { name: 'Edit quiz' });
  await edit.getByRole('button', { name: 'Remove' }).press('Enter');
  const confirmation = page.getByRole('dialog', { name: 'Remove quiz?' });
  await expect(confirmation.getByText('This removes the quiz and its countdown.')).toBeVisible();
  await confirmation.getByRole('button', { name: 'Remove' }).press('Enter');
  await expect(page.getByText('Quiz removed.')).toBeVisible();
});

test('Change to 20 a day shows the daily limit, and the count follows the new limit', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const learner = await registerLearner(page, pilot.origin);
  const deck = await addDeck(page, learner, 'Cell Biology', 45);
  const saved = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
    headers: learner.headers,
    data: { name: 'Biology midterm', date: daysAfter(learner.today, 2), type: 'EXAM', covers: [`deck-${deck}`] },
  });
  await expect(saved).toBeOK();
  await page.goto('/today');
  const nextExam = page.getByRole('region', { name: 'Next exam', exact: true });
  await expect(nextExam).toContainText('25 cards won’t start in time');

  await nextExam.getByRole('link', { name: 'Change to 20 a day' }).click();
  const limit = page.getByRole('region', { name: 'Daily new cards' });
  const twenty = limit.getByText('20 per day');
  await expect(twenty).toBeInViewport({ ratio: 1 });
  await twenty.click();
  await expect(page.getByText('Daily limit saved.')).toBeVisible();
  await page.goBack();
  await expect(nextExam).toContainText('For Biology midterm5 cards won’t start in time at 20 a day');
  await expect(nextExam.getByRole('link')).toHaveCount(0);
});

test('Today names two exams on the same day and counts their cards together', async ({ page, pilot }) => {
  const learner = await registerLearner(page, pilot.origin);
  const cells = await addDeck(page, learner, 'Cell Biology', 8);
  const genetics = await addDeck(page, learner, 'Genetics and Heredity', 7);
  const save = async (name: string, type: 'EXAM' | 'QUIZ', deck: string) =>
    expect(
      await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
        headers: learner.headers,
        data: { name, date: daysAfter(learner.today, 1), type, covers: [`deck-${deck}`] },
      }),
    ).toBeOK();
  await save('Genetics quiz', 'QUIZ', genetics);
  await save('Biology midterm', 'EXAM', cells);
  await page.goto('/today');

  const nextExam = page.getByRole('region', { name: 'Next exam', exact: true });
  await expect(examOnPath(page)).toContainText('Biology midterm and Genetics quiz');
  await expect(nextExam).toContainText('5 cards won’t start in time at 10 a day');
});

test('the import preview counts new cards that fit before tomorrow’s quiz, and the cards just imported', async ({
  page,
  pilot,
}) => {
  const learner = await registerLearner(page, pilot.origin);
  const deck = await addDeck(page, learner, 'Cell Biology', 25);
  const quiz = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
    headers: learner.headers,
    data: { name: 'Cell quiz', date: daysAfter(learner.today, 1), type: 'QUIZ', covers: [`deck-${deck}`] },
  });
  await expect(quiz).toBeOK();
  const note = page.getByText(/fit before tomorrow’s quiz/).locator('xpath=ancestor::p');
  const preview = async () => {
    await page.goto(`/library/decks/${deck}/paste`);
    await page.getByLabel('Questions and answers').fill('What is a cell?\nThe unit of life.\n\nWhat is DNA?\nGenes.');
    await page.getByRole('button', { name: 'Preview 2 cards' }).click();
  };

  await preview();
  await expect(note).toHaveText('10 new cards fit before tomorrow’s quiz.Only 1–2 reviews each · 25 waiting');
  await page.getByRole('button', { name: 'Import 2 cards', exact: true }).click();
  await expect(page.getByText('2 cards imported.', { exact: true })).toBeVisible();

  await preview();
  await expect(note).toHaveText('10 new cards fit before tomorrow’s quiz.Only 1–2 reviews each · 27 waiting');
});

test('an exam covering one of three decks is edited on an iPhone 12 without scrolling, and large text hides no deck', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 390, height: 763 });
  const learner = await registerLearner(page, pilot.origin);
  const deck = await addDeck(page, learner, 'Cell Biology', 1);
  await addDeck(page, learner, 'Genetics and Heredity', 1);
  await addDeck(page, learner, 'Anatomy: Organ Systems', 1);
  const saved = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
    headers: learner.headers,
    data: { name: 'Biology midterm', date: learner.today, type: 'EXAM', covers: [`deck-${deck}`] },
  });
  await expect(saved).toBeOK();
  await page.goto('/today');
  await examOnPath(page).click();
  await page
    .getByRole('dialog', { name: 'Quizzes and exams' })
    .getByRole('button', { name: /^Biology midterm/ })
    .click();
  await page.getByRole('button', { name: /^Edit exam/ }).click();
  const edit = page.getByRole('dialog', { name: 'Edit exam' });
  await expect(edit.getByRole('button', { name: 'Save changes' })).toBeVisible();
  await expectToFit(edit);
  await edit.getByRole('button', { name: '1 deck Cell Biology' }).click();
  const picker = page.getByRole('dialog', { name: 'Choose decks' });
  const list = picker.locator('.deck-choices');
  await expect(picker.getByRole('button', { name: 'Done' })).toBeInViewport({ ratio: 1 });
  expect(await list.evaluate((decks) => decks.scrollHeight - decks.clientHeight)).toBe(0);
  expect((await picker.boundingBox())!.height).toBeLessThan(763 / 2);

  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => void (document.documentElement.style.fontSize = '200%'));
  await expectLastDeckAboveDone(page, 'Genetics and Heredity');
});

test('a learner with many decks chooses them in their own step, where only the list scrolls', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 390, height: 763 });
  const learner = await registerLearner(page, pilot.origin);
  for (const title of ['Algebra', 'Biology 1', 'Chemistry', 'Drama', 'Economics', 'Geometry', 'Health', 'Music'])
    await addDeck(page, learner, title, 1);
  for (const title of ['Nutrition', 'Philosophy', 'Statistics', 'Zoology and Cell Biology'])
    await addDeck(page, learner, title, 1);
  await page.goto('/today');
  await page.getByRole('button', { name: /^Add a quiz or exam date/ }).click();
  const form = page.getByRole('dialog', { name: 'New quiz or exam' });
  await form.getByLabel('Name').fill('Biology midterm');
  await form.getByLabel('Date').fill(daysAfter(learner.today, 9));
  await form.getByText('Exam', { exact: true }).click();
  await expect(form.getByRole('button', { name: 'Save' })).toBeInViewport({ ratio: 1 });
  await expectToFit(form);

  await form.getByRole('button', { name: 'Choose decks' }).press('Enter');
  const picker = page.getByRole('dialog', { name: 'Choose decks' });
  await expect(picker.getByRole('button', { name: 'Back' })).toBeFocused();
  const last = picker.getByLabel('Zoology and Cell Biology');
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  const search = picker.getByRole('searchbox', { name: 'Search decks' });
  await expect(search).toBeInViewport({ ratio: 1 });
  await expect(picker.getByRole('button', { name: 'Done' })).toBeInViewport({ ratio: 1 });

  await search.fill('bio');
  await expect(picker.getByRole('checkbox')).toHaveCount(2);
  await picker.getByLabel('Biology 1').check();
  await last.check();
  await search.press('Escape');
  await expect(picker.getByRole('checkbox')).toHaveCount(12);

  const setTextSize = (size: string) =>
    page.evaluate((fontSize) => void (document.documentElement.style.fontSize = fontSize), size);
  await page.setViewportSize({ width: 320, height: 568 });
  await setTextSize('200%');
  expect(await picker.locator('.deck-choices').evaluate((list) => list.clientHeight)).toBeGreaterThan(200);
  expect(await picker.evaluate((sheet) => sheet.scrollWidth - sheet.clientWidth)).toBe(0);
  await expectLastDeckAboveDone(page, 'Zoology and Cell Biology');
  await setTextSize('');
  await page.setViewportSize({ width: 390, height: 763 });
  await search.focus();
  await page.keyboard.press('Escape');
  const chosen = form.getByRole('button', { name: '2 decks Biology 1, Zoology and Cell Biology' });
  await expect(chosen).toBeFocused();
  await expect(chosen).toHaveCSS('outline-style', 'solid');
  await expect(chosen).toHaveCSS('outline-offset', '2px');

  await page.setViewportSize({ width: 320, height: 568 });
  await form.getByLabel('Name').focus();
  await page.route('**/api/v1/me/exams/*', (route) => route.abort());
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByText('What you entered is still here.')).toBeInViewport({ ratio: 1 });
  await page.unroute('**/api/v1/me/exams/*');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('region', { name: 'Up next' })).toContainText('For Biology midterm');
});

test('the form shows the number of chosen decks and their long names in full at 200% text', async ({ page, pilot }) => {
  const learner = await registerLearner(page, pilot.origin);
  const long = ['Cardiovascular', 'Gastrointestinal', 'Musculoskeletal'].map(
    (part) => `${part} physiology and anatomy review`,
  );
  const covers: string[] = [];
  for (const title of long) covers.push(`deck-${await addDeck(page, learner, title, 1)}`);
  for (const title of ['Algebra', 'Biology', 'Chemistry', 'Drama']) await addDeck(page, learner, title, 1);
  const saved = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
    headers: learner.headers,
    data: { name: 'Anatomy final', date: learner.today, type: 'EXAM', covers },
  });
  await expect(saved).toBeOK();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/today');
  await page.evaluate(() => void (document.documentElement.style.fontSize = '200%'));
  await page.getByRole('region', { name: 'Next exam', exact: true }).getByRole('button').click();
  await page
    .getByRole('dialog', { name: 'Quizzes and exams' })
    .getByRole('button', { name: /^Anatomy final/ })
    .click();
  await page.getByRole('button', { name: /^Edit exam/ }).click();
  const row = page.getByRole('dialog', { name: 'Edit exam' }).getByRole('button', { name: /^3 decks/ });
  await expect(row).toContainText(long.join(', '));
  expect(await row.evaluate((button) => button.scrollHeight - button.clientHeight)).toBe(0);
});

test.describe('in a browser set to Filipino', () => {
  test.use({ locale: 'fil-PH' });

  test('the exam still lists decks A to Z in English', async ({ page, pilot }) => {
    const learner = await registerLearner(page, pilot.origin);
    const titles = ['Engineering Drawing', 'English Grammar', 'Environmental Science', 'Enzymes'];
    for (const title of titles.toReversed()) await addDeck(page, learner, title, 1);
    await page.goto('/today');
    await page.getByRole('button', { name: /^Add a quiz or exam date/ }).click();
    await page.getByRole('button', { name: 'Choose decks' }).click();
    const decks = page.getByRole('dialog', { name: 'Choose decks' });
    await expect(decks.locator('label')).toHaveText(titles);
  });
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('a changed exam survives a tap above its sheet, and large text never hides its fields', async ({
    page,
    pilot,
  }) => {
    await page.setViewportSize({ width: 390, height: 763 });
    const learner = await registerLearner(page, pilot.origin);
    const covered = await addDeck(page, learner, 'Algebra', 1);
    for (const title of ['Biology', 'Chemistry', 'Drama', 'Economics', 'Geometry', 'Health'])
      await addDeck(page, learner, title, 1);
    const saved = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
      headers: learner.headers,
      data: { name: 'Biology midterm', date: learner.today, type: 'EXAM', covers: [`deck-${covered}`] },
    });
    await expect(saved).toBeOK();
    await page.goto('/today');
    await examOnPath(page).tap();
    await page
      .getByRole('dialog', { name: 'Quizzes and exams' })
      .getByRole('button', { name: /^Biology midterm/ })
      .tap();
    await page.getByRole('button', { name: /^Edit exam/ }).press('Enter');
    const edit = page.getByRole('dialog', { name: 'Edit exam' });
    const name = edit.getByLabel('Name');
    await name.fill('Biology finals');
    await page.setViewportSize({ width: 568, height: 320 });
    await edit.getByRole('button', { name: '1 deck Algebra' }).tap();
    const picker = page.getByRole('dialog', { name: 'Choose decks' });
    await expect(picker.getByRole('button', { name: 'Back' })).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 390, height: 763 });
    await picker.getByRole('button', { name: 'Done' }).tap();
    await expect(edit.getByRole('button', { name: '1 deck Algebra' })).toBeFocused();
    await expect.poll(() => edit.evaluate((sheet) => sheet.getAnimations({ subtree: true }).length)).toBe(0);
    await page.touchscreen.tap(195, 12);
    await expect(name).toHaveValue('Biology finals');

    await page.route('**/api/v1/me/exams/*', (route) => route.abort());
    await edit.getByRole('button', { name: 'Save changes' }).tap();
    await expect(edit.getByRole('alert')).toBeVisible();
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => void (document.documentElement.style.fontSize = '200%'));
    const uncovered = () =>
      name.evaluate((field) => {
        const { left, top, width, height } = field.getBoundingClientRect();
        return document.elementFromPoint(left + width / 2, top + height / 2) === field;
      });
    await edit.getByRole('button', { name: 'Close' }).focus();
    await name.focus();
    await expect.poll(uncovered).toBe(true);
    await page.setViewportSize({ width: 320, height: 308 });
    await expect(edit).toHaveAttribute('data-keyboard-open', '');
    await name.press('End');
    await page.keyboard.type('s');
    await expect(name).toHaveValue('Biology finalss');
    await expect.poll(uncovered).toBe(true);
    const roomAboveName = async () => (await name.boundingBox())!.y - (await edit.boundingBox())!.y;
    await expect.poll(roomAboveName).toBeGreaterThanOrEqual(0);
  });

  test('a double tap changes the step once, without saving the exam or unticking a deck', async ({ page, pilot }) => {
    await page.setViewportSize({ width: 390, height: 763 });
    const learner = await registerLearner(page, pilot.origin);
    const covers: string[] = [];
    for (const title of ['Algebra', 'Biology', 'Chemistry'])
      covers.push(`deck-${await addDeck(page, learner, title, 1)}`);
    const saved = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
      headers: learner.headers,
      data: { name: 'Biology midterm', date: learner.today, type: 'EXAM', covers },
    });
    await expect(saved).toBeOK();
    await page.goto('/today');
    await examOnPath(page).tap();
    await page
      .getByRole('dialog', { name: 'Quizzes and exams' })
      .getByRole('button', { name: /^Biology midterm/ })
      .tap();
    await page.getByRole('button', { name: /^Edit exam/ }).press('Enter');
    const edit = page.getByRole('dialog', { name: 'Edit exam' });
    await edit.getByLabel('Name').fill('Biology finals');
    const doubleTapRightSide = async (button: Locator, nextControl: string) => {
      const box = (await button.boundingBox())!;
      const finger = { x: box.x + box.width * 0.88, y: box.y + box.height / 2 };
      await page.touchscreen.tap(finger.x, finger.y);
      await page.waitForFunction(({ x, y, control }) => document.elementFromPoint(x, y)?.closest(control), {
        ...finger,
        control: nextControl,
      });
      await page.touchscreen.tap(finger.x, finger.y);
    };

    await expectSheetToSettle(edit);
    await doubleTapRightSide(edit.getByRole('button', { name: /^3 decks/ }), 'label');
    const picker = page.getByRole('dialog', { name: 'Choose decks' });
    await expectSheetToSettle(picker);
    await expect(picker.getByRole('checkbox', { checked: true })).toHaveCount(3);

    await doubleTapRightSide(picker.getByRole('button', { name: 'Done' }), '[type=submit]');
    await expectSheetToSettle(edit);
    const save = edit.getByRole('button', { name: 'Save changes' });
    await expect(save).toBeVisible();
    await expect(save).not.toHaveAttribute('aria-disabled', 'true');
    await save.press('Enter');
    await expect(page.getByText('Changes saved.')).toBeVisible();
  });

  test('the date shows once after a tap, and typing shows the part being typed', async ({ page, pilot }) => {
    const learner = await registerLearner(page, pilot.origin);
    await addDeck(page, learner, 'Cell Biology', 1);
    await page.goto('/today');
    await page.getByRole('button', { name: /^Add a quiz or exam date/ }).tap();
    const form = page.getByRole('dialog', { name: 'New quiz or exam' });
    const date = form.getByLabel('Date');
    await date.fill(learner.today);
    const field = form.locator('.exam-date-field');
    const formatted = field.locator('.exam-date-text');
    await date.evaluate((input: HTMLInputElement) => (input.showPicker = () => {}));

    await date.tap();
    await expect(date).toBeFocused();
    await expect(formatted).toBeVisible();

    // With the formatted date out of the way, the browser's own text must not change a single pixel.
    await formatted.evaluate((text) => (text.style.opacity = '0'));
    const withDate = await field.screenshot();
    await date.evaluate((input: HTMLInputElement) => (input.value = ''));
    expect(withDate.equals(await field.screenshot())).toBe(true);

    await page.keyboard.type('1');
    await expect(formatted).toBeHidden();
  });
});
