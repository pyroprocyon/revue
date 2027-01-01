import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import {
  addDeck,
  daysAfter,
  doubleTap,
  expect,
  expectUnderFinger,
  PASSWORD,
  PILOT_INVITE_CODE,
  registerLearner,
  skipRecoveryEmail,
  test,
  waitForCardTurn,
  type Learner,
} from './fixtures';

/** Where the app sends the emails that ask for a check. */
const MAINTAINER = 'revuetayo@gmail.com';

/** Headless Chromium on Linux has no share sheet, so this one records what the page sends to it. */
async function recordShares(page: Page) {
  await page.addInitScript(() => {
    const shared: ShareData[] = [];
    Object.defineProperty(window, 'sharedLinks', { value: shared });
    Object.defineProperty(navigator, 'share', { value: async (data: ShareData) => void shared.push(data) });
  });
  return () => page.evaluate(() => (window as unknown as { sharedLinks: ShareData[] }).sharedLinks);
}

async function planExam(page: Page, { headers, today }: Learner, deckId: string) {
  const exam = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
    headers,
    data: { name: 'Private exam name', date: daysAfter(today, 14), type: 'EXAM', covers: [`deck-${deckId}`] },
  });
  await expect(exam).toBeOK();
}

async function turnOnLink(page: Page, { headers }: Learner, deckId: string) {
  const saved = await page.request.put(`/api/v1/decks/${deckId}/link`, {
    headers,
    data: { on: true, showsTest: true },
  });
  await expect(saved).toBeOK();
  const { code } = (await saved.json()) as { code: string };
  return code;
}

test('a student sends a deck to the class, classmates try it, and turning the link off stops new visits @student-journey', async ({
  page,
  browser,
  pilot,
}) => {
  const learner = await registerLearner(page, pilot.origin);
  const deckId = await addDeck(page, learner, 'Cell Biology', 25);
  await planExam(page, learner, deckId);
  const sharedLinks = await recordShares(page);
  await page.goto(`/library/decks/${deckId}`);

  await page.getByRole('button', { name: 'Share deck' }).click();
  const sheet = page.getByRole('dialog', { name: 'Send to your class' });
  await expect(sheet.getByRole('switch', { name: 'Show the exam date' })).toBeChecked();
  await sheet.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(sheet.getByText('Your link is on', { exact: true })).toBeVisible();
  await expect.poll(sharedLinks).toHaveLength(1);
  const [{ url }] = (await sharedLinks()) as { url: string }[];
  expect(url).toMatch(/\/s\/[a-z0-9]{8}$/);

  // The server doesn't count a browser that says it is headless.
  const userAgent = (await page.evaluate(() => navigator.userAgent)).replace('Headless', '');
  const classmate = await browser.newContext({ baseURL: pilot.origin, userAgent });
  const visitor = await classmate.newPage();
  const answer = await visitor.goto(url);
  expect(answer!.headers()['x-robots-tag']).toBe('noindex');
  expect(await answer!.text()).toContain('25 cards from ');
  expect(await answer!.text()).not.toContain('Private exam name');
  await expect(visitor.getByText('Exam in 14 days', { exact: true })).toBeVisible();
  await visitor.getByRole('button', { name: 'Try 5 cards' }).click();
  await visitor.getByRole('button', { name: 'Show answer' }).waitFor();
  await visitor.goBack();
  await visitor.getByRole('button', { name: 'Try 5 cards' }).click();
  for (let card = 0; card < 5; card++) {
    await visitor.getByRole('button', { name: 'Show answer' }).click();
    await visitor.getByRole('button', { name: /^Good:/ }).click();
  }
  await expect(visitor.getByRole('heading', { name: 'You practiced 5 cards.' })).toBeVisible();
  await expect.poll(() => pilot.funnelTotals('deck')).toEqual(['open  1', 'trial_finish  1', 'trial_start  1']);

  const turnedOff = page.getByText('Link turned off.', { exact: true });
  const turnOff = async () => {
    await sheet.getByRole('button', { name: 'Turn off link' }).click();
    await page.getByRole('dialog', { name: 'Turn off link?' }).getByRole('button', { name: 'Turn off' }).click();
    await expect(turnedOff).toBeVisible();
  };
  await turnOff();
  await page.getByRole('button', { name: 'Dismiss notification' }).click();
  await page.getByRole('button', { name: 'Share deck' }).click();
  await sheet.getByRole('button', { name: 'Share', exact: true }).click();
  await expect.poll(async () => (await sharedLinks()).map((link) => link.url)).toEqual([url, url]);
  await turnOff();
  await visitor.reload();
  await expect(visitor.getByRole('heading', { name: 'This link is off' })).toBeVisible();
  await classmate.close();
});

test('a classmate without an account saves the deck, and its exam counts down on Today @student-journey', async ({
  page,
  browser,
  pilot,
}) => {
  const learner = await registerLearner(page, pilot.origin);
  const deckId = await addDeck(page, learner, 'Cell Biology', 25);
  await planExam(page, learner, deckId);
  const code = await turnOnLink(page, learner, deckId);

  const classmate = await browser.newContext({ baseURL: pilot.origin });
  const visitor = await classmate.newPage();
  await visitor.goto(`/s/${code}`);
  await visitor.getByRole('link', { name: 'Save a copy' }).click();
  await visitor.waitForURL(/returnTo=%2Fs%2F/);
  await visitor.getByLabel('Invite code').fill(PILOT_INVITE_CODE);
  await visitor.getByRole('button', { name: 'Continue' }).click();
  await visitor.getByLabel('Username', { exact: true }).fill(`learner_${randomUUID().slice(0, 16)}`);
  await visitor.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await visitor.getByRole('button', { name: 'Create account' }).click();
  await skipRecoveryEmail(visitor);

  const sheet = visitor.getByRole('dialog', { name: '25 cards saved' });
  await expect(sheet.getByText('Is this your exam too?')).toBeVisible();
  await expect(visitor).toHaveURL(/\/library\/decks\/\d+$/);
  await sheet.getByRole('button', { name: 'Add exam' }).click();
  await expect(sheet).toBeHidden();
  await visitor.reload();
  await expect(visitor.getByRole('heading', { level: 1, name: 'Cell Biology' })).toBeVisible();
  await expect(sheet).toBeHidden();

  await visitor.goto(`/s/${code}`);
  await visitor.getByRole('link', { name: 'Open in Library' }).click();
  await expect(visitor).toHaveURL(/\/library\/decks\/\d+$/);
  await visitor.goto('/today');
  await expect(visitor.getByText('14 days', { exact: false }).first()).toBeVisible();
  await classmate.close();
});

test('a classmate who signs in from Save a copy comes back to their saved deck @student-journey', async ({
  page,
  browser,
  pilot,
}) => {
  const learner = await registerLearner(page, pilot.origin);
  const deckId = await addDeck(page, learner, 'Cell Biology', 6);
  const code = await turnOnLink(page, learner, deckId);

  const classmate = await browser.newContext({ baseURL: pilot.origin });
  const visitor = await classmate.newPage();
  const { headers } = await registerLearner(visitor, pilot.origin);
  await classmate.clearCookies();
  await visitor.goto(`/s/${code}`);
  await visitor.getByRole('link', { name: 'Save a copy' }).click();
  await visitor.getByRole('link', { name: 'Sign in', exact: true }).click();
  await visitor.getByLabel('Username or email', { exact: true }).fill(headers['X-Revue-Learner']);
  await visitor.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await visitor.getByRole('button', { name: 'Sign in' }).click();

  await expect(visitor).toHaveURL(/\/library\/decks\/\d+$/);
  await expect(visitor.getByText('6 cards saved.')).toBeVisible();
  await classmate.close();
});

test('three serious reports pause a link, and the maintainer turns it back on from the email @student-journey', async ({
  page,
  browser,
  pilot,
}) => {
  const learner = await registerLearner(page, pilot.origin);
  const deckId = await addDeck(page, learner, 'Cell Biology', 6);
  const code = await turnOnLink(page, learner, deckId);

  const classmate = await browser.newContext({ baseURL: pilot.origin });
  const visitor = await classmate.newPage();
  for (const reason of ['INSULTS', 'FAKE']) {
    await classmate.clearCookies();
    const { headers } = await registerLearner(visitor, pilot.origin);
    const report = await visitor.request.post(`/api/v1/deck-links/${code}/reports`, { headers, data: { reason } });
    expect(report.status()).toBe(204);
  }
  await classmate.clearCookies();
  await visitor.goto(`/s/${code}`);
  await visitor.getByRole('button', { name: 'Report deck' }).click();
  await visitor.getByText('Insults or exposes someone').click();
  await visitor.getByRole('button', { name: 'Send report' }).click();
  await expect(visitor.getByText('Thanks. Your report was sent.')).toBeVisible();
  await visitor.reload();
  await expect(visitor.getByRole('heading', { name: 'This link is off for now' })).toBeVisible();

  await page.goto(`/library/decks/${deckId}`);
  await page.getByRole('button', { name: 'Share deck. There is news about the link.' }).click();
  await expect(page.getByRole('heading', { name: 'Revue is checking this deck' })).toBeVisible();

  await expect.poll(() => pilot.emailsTo(MAINTAINER).length).toBe(1);
  const secret = /\/check-deck#(\S+)/.exec(pilot.emailsTo(MAINTAINER)[0]!.text)?.[1];
  await visitor.goto(`/check-deck#${secret}`);
  await expect(visitor.getByText('Link is off · 3 people reported it')).toBeVisible();
  await expect(visitor).toHaveURL(/\/check-deck$/);
  await visitor.getByRole('button', { name: 'Turn it back on' }).click();
  await expect(visitor.getByRole('heading', { name: 'The link is on again' })).toBeVisible();

  await visitor.goto(`/s/${code}`);
  await expect(visitor.getByRole('button', { name: 'Try 5 cards' })).toBeVisible();
  await classmate.close();
});

test('what comes later in a trial is drawn once each, unseen, while the student reads', async ({ page, pilot }) => {
  const learner = await registerLearner(page, pilot.origin);
  const deckId = await addDeck(page, learner, 'Cell Biology', 25);
  const code = await turnOnLink(page, learner, deckId);
  await page.addInitScript(() => {
    const drawn: string[] = [];
    Object.defineProperty(window, 'drawnAhead', { value: drawn });
    new MutationObserver((changes) => {
      for (const node of changes.flatMap(({ addedNodes }) => [...addedNodes]))
        if (node instanceof HTMLElement && node.matches('.drawn-ahead')) drawn.push(node.dataset.drawing!);
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto(`/s/${code}`);
  await page.getByRole('button', { name: 'Try 5 cards' }).click();

  const drawn = () => page.evaluate(() => (window as unknown as { drawnAhead: string[] }).drawnAhead);
  await expect.poll(drawn).toContain('result light');
  await expect(page.locator('.drawn-ahead')).toHaveCount(0);
  expect(await drawn()).toEqual(['crossing', 'light', 'result', 'result light']);
});

test('a report that could not open on a weak connection opens with Try again', async ({ page, pilot }) => {
  const learner = await registerLearner(page, pilot.origin);
  const deckId = await addDeck(page, learner, 'Cell Biology', 5);
  const code = await turnOnLink(page, learner, deckId);
  await page.context().clearCookies();
  const sheetFiles = '**/assets/ReportDeckSheet-*.js';
  await page.route(sheetFiles, (route) => route.abort());
  await page.goto(`/s/${code}`);

  await page.getByRole('button', { name: 'Report deck' }).click();
  await expect(page.getByRole('alert')).toHaveText('The report couldn’t open. Check your connection.');
  await page.unroute(sheetFiles);
  await page.getByRole('button', { name: 'Try again' }).click();

  await expect(page.getByRole('dialog', { name: 'Report this deck' })).toBeVisible();
});

test('on a small phone Share, Try 5 cards, Show answer and the ratings stay on the first screen', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const learner = await registerLearner(page, pilot.origin);
  const deckId = await addDeck(page, learner, 'Pathophysiology and Clinical Correlation, 3rd year', 25);
  await planExam(page, learner, deckId);
  await recordShares(page);

  await page.goto(`/library/decks/${deckId}`);
  await page.getByRole('button', { name: 'Share deck' }).click();
  const sheet = page.getByRole('dialog', { name: 'Send to your class' });
  // What the student agrees to must be on screen with the button that does it.
  for (const height of [568, 640]) {
    await page.setViewportSize({ width: height === 568 ? 320 : 360, height });
    await expect(sheet.getByRole('switch', { name: 'Show the exam date' })).toBeInViewport({ ratio: 1 });
    await expect(sheet.getByText(/confirm that the cards are yours to share/)).toBeInViewport({ ratio: 1 });
    await expect(sheet.getByRole('button', { name: 'Share', exact: true })).toBeInViewport({ ratio: 1 });
  }

  await page.setViewportSize({ width: 320, height: 568 });
  const code = await turnOnLink(page, learner, deckId);
  await page.goto(`/s/${code}`);
  await expect(page.getByRole('button', { name: 'Try 5 cards' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('link', { name: 'Open deck' })).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'Try 5 cards' }).click();
  await expect(page.getByRole('button', { name: 'Show answer' })).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(page.getByRole('button', { name: /^Easy:/ })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('at 200% text, a date that could not be hidden says so on screen', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  const learner = await registerLearner(page, pilot.origin);
  const deckId = await addDeck(page, learner, 'Cell Biology', 5);
  await planExam(page, learner, deckId);
  const link = `/api/v1/decks/${deckId}/link`;
  await expect(
    await page.request.put(link, { headers: learner.headers, data: { on: true, showsTest: true } }),
  ).toBeOK();
  await page.goto(`/library/decks/${deckId}`);
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await page.route(`**${link}`, (route) => (route.request().method() === 'PUT' ? route.abort() : route.continue()));

  await page.getByRole('button', { name: 'Share deck' }).click();
  await page.getByRole('switch', { name: 'Show the exam date' }).click();

  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('switch', { name: 'Show the exam date' })).toBeChecked();
});

test('at 200% text, the card count and Student deck on the cover don’t cover each other', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  const learner = await registerLearner(page, pilot.origin);
  const deckId = await addDeck(page, learner, 'Cell Biology', 5);
  await page.goto(`/s/${await turnOnLink(page, learner, deckId)}`);
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });

  const count = (await page.getByText('5 cards', { exact: true }).boundingBox())!;
  const studentDeck = (await page.getByText('Student deck', { exact: true }).boundingBox())!;
  const sideBySide = count.x + count.width <= studentDeck.x;
  const stacked = count.y + count.height <= studentDeck.y;
  expect(sideBySide || stacked).toBe(true);
});

test('a link copied with the end of its sentence opens the deck', async ({ page, pilot }) => {
  const learner = await registerLearner(page, pilot.origin);
  const code = await turnOnLink(page, learner, await addDeck(page, learner, 'Cell Biology', 5));

  for (const copied of [`${code}.`, `${code}),`, code.toUpperCase()]) {
    await page.goto(`/s/${copied}`);
    await expect(page.getByRole('heading', { name: 'Cell Biology' })).toBeVisible();
    await expect(page).toHaveURL(`/s/${code}`);
  }
});

test.describe('on a touch screen', () => {
  test.use({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });

  test('a double tap on Try 5 cards or on a rating leaves the next answer hidden', async ({ page, pilot }) => {
    const learner = await registerLearner(page, pilot.origin);
    const code = await turnOnLink(page, learner, await addDeck(page, learner, 'Cell Biology', 5));
    await page.goto(`/s/${code}`);
    const showAnswer = page.getByRole('button', { name: 'Show answer' });
    const doubleTapOn = async (name: string | RegExp) => {
      const box = (await page.getByRole('button', { name }).boundingBox())!;
      const finger = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await doubleTap(page, finger, () => expectUnderFinger(showAnswer, finger));
    };

    await doubleTapOn('Try 5 cards');
    await expect(page.getByRole('heading', { name: 'Cell Biology 1?' })).toBeVisible();
    await expect(showAnswer).toBeVisible();

    await showAnswer.click();
    await waitForCardTurn(page);
    await doubleTapOn(/^Good:/);
    await expect(page.getByRole('heading', { name: 'Cell Biology 2?' })).toBeVisible();
    await expect(showAnswer).toBeVisible();
  });
});
