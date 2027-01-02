import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { test, expect, expectSheetToSettle, registrationHeaders, PASSWORD, swipe } from './fixtures';

const cards = Array.from({ length: 8 }, (_, index) => ({
  question: `Practice question ${index + 1}?`,
  answer: `Practice answer ${index + 1}.`,
}));

async function seedRatedDeck(
  page: Page,
  origin: string,
  ratings: readonly (readonly [cardIndex: number, rating: string])[] = [
    [1, 'AGAIN'],
    [4, 'HARD'],
  ],
  deckCards = cards,
) {
  const registration = await registrationHeaders(page.request, origin);
  const learner = `practice_${randomUUID().slice(0, 12)}`;
  const registered = await page.request.post(`${origin}/api/v1/auth/register`, {
    form: { username: learner, password: PASSWORD },
    headers: registration,
  });
  await expect(registered).toBeOK();
  const { headerName, token } = await (await page.request.get('/api/v1/auth/csrf')).json();
  const headers = { [headerName]: token, 'X-Revue-Learner': learner };
  const deck = await page.request.post('/api/v1/decks', { headers, data: { title: 'Membranes' } });
  expect(deck.status()).toBe(201);
  const { id }: { id: string } = await deck.json();
  const imported = await page.request.post(`/api/v1/decks/${id}/import`, {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: { cards: deckCards },
  });
  expect(imported.status()).toBe(201);
  const { items }: { items: { id: string }[] } = await (
    await page.request.get(`/api/v1/decks/${id}/cards`, { headers })
  ).json();
  for (const [cardIndex, rating] of ratings) {
    const rated = await page.request.post(`/api/v1/reviews/${items[cardIndex]!.id}`, {
      headers,
      data: { rating, attemptMode: 'ANSWERED', requestId: randomUUID(), expectedVersion: 0, contentVersion: 1 },
    });
    expect(rated.status()).toBe(200);
  }
  return { deckId: id, learner };
}

/** Practice writes only its own log; any other API write would change stored study data. */
function watchOtherWrites(page: Page) {
  const writes: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    const logsPractice = /^\/api\/v1\/decks\/\d+\/practice\/cards\/\d+\/reveals$/.test(pathname);
    if (request.method() !== 'GET' && pathname.startsWith('/api/v1/') && !logsPractice) {
      writes.push(`${request.method()} ${pathname}`);
    }
  });
  return writes;
}

/** The app ignores a tap in the same place within half a second of the last card, as the second half of a double tap. */
async function readQuestion(page: Page, question: string) {
  await expect(page.getByRole('heading', { name: question })).toBeVisible();
  const shownAt = await page.evaluate(() => performance.now());
  await page.waitForFunction((start) => performance.now() - start > 500, shownAt);
}

test.describe('Focus practice on a touch phone', () => {
  test.use({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });

  test('practices the suggested cards and returns to the same deck view', async ({ page, pilot }) => {
    const { deckId } = await seedRatedDeck(page, pilot.origin);
    await page.goto(`/library/decks/${deckId}?q=Practice`);
    const row = page.getByRole('region', { name: 'Suggested practice' });
    await expect(row).toContainText(/2\scards to practice/);
    const otherWrites = watchOtherWrites(page);

    await row.getByRole('button', { name: 'Practice' }).tap();
    const sheet = page.getByRole('dialog', { name: 'Focus practice' });
    await expect(sheet.getByRole('checkbox', { name: /^Practice question 2\?\s*Missed$/ })).toBeChecked();
    await sheet.getByRole('button', { name: 'Choose other cards' }).tap();
    await sheet
      .getByRole('group', { name: 'Cards in this deck' })
      .getByRole('checkbox', { name: 'Practice question 1?' })
      .tap();
    await sheet.getByRole('button', { name: /^Practice 3\scards$/ }).tap();

    await expect(page).toHaveURL(new RegExp(`/library/decks/${deckId}/practice$`));
    await expect(page.getByRole('heading', { name: 'Practice question 1?' })).toBeVisible();
    // Practice's controls after reveal are shorter than this row plus Skip, so the card must leave room for the row.
    const writeRow = await page.locator('summary', { hasText: 'Write an answer' }).boundingBox();
    const skip = await page.getByRole('button', { name: 'Skip' }).boundingBox();
    expect(writeRow!.y + writeRow!.height).toBeLessThanOrEqual(skip!.y);
    await page.getByRole('button', { name: 'Skip' }).tap();
    await expect(page.getByRole('heading', { name: 'Practice question 2?' })).toBeVisible();
    await page.locator('summary', { hasText: 'Write an answer' }).tap();
    await page.getByLabel('Your answer (optional)').fill('A typed answer');
    await page.getByRole('button', { name: 'Show answer' }).tap();
    await page.getByRole('button', { name: 'Repeat later' }).tap();
    await expect(page.locator('[data-card-frame]').getByText('Practice 3 of 4')).toBeVisible();
    await readQuestion(page, 'Practice question 5?');
    await page.getByRole('button', { name: 'Show answer' }).tap();
    await page.getByRole('button', { name: 'Next card' }).tap();
    await readQuestion(page, 'Practice question 2?');
    await page.getByRole('button', { name: 'Show answer' }).tap();
    await page.getByRole('button', { name: 'Finish' }).tap();

    await expect(page.getByRole('heading', { name: 'Practice done' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^2\scards practiced$/ })).toBeVisible();
    await page.getByRole('link', { name: 'Back to Membranes' }).tap();
    await expect(page).toHaveURL(new RegExp(`/library/decks/${deckId}\\?q=Practice$`));
    await expect(row).toContainText(/2\scards to practice/);
    expect(otherWrites).toEqual([]);
    await expect
      .poll(() => pilot.practiceLog(deckId), { timeout: 20_000 })
      .toEqual([
        'Practice question 1? SKIPPED v1',
        'Practice question 2? REVEALED v1 timed typed',
        'Practice question 5? REVEALED v1 timed',
        'Practice question 2? REVEALED v1 timed',
      ]);
  });

  test('a swipe scrolls the suggested cards as soon as the sheet opens', async ({ page, pilot }) => {
    const longQuestion =
      `Practice question 5: ${'why does the membrane let some molecules through? '.repeat(4)}`.trim();
    const { deckId } = await seedRatedDeck(
      page,
      pilot.origin,
      [0, 1, 2, 3, 4].map((card) => [card, 'AGAIN'] as const),
      cards.with(4, { question: longQuestion, answer: 'It is selectively permeable.' }),
    );
    await page.goto(`/library/decks/${deckId}`);
    await page.getByRole('region', { name: 'Suggested practice' }).getByRole('button', { name: 'Practice' }).tap();
    const sheet = page.getByRole('dialog', { name: 'Focus practice' });
    const lastCard = sheet.getByText(longQuestion);
    await expect(lastCard).toBeAttached();
    await expectSheetToSettle(sheet);
    await expect(lastCard).not.toBeInViewport({ ratio: 1 });
    await swipe(page, sheet.getByText('Practice question 3?'), -200);
    await expect(lastCard).toBeInViewport({ ratio: 1 });
    await expect(sheet.getByRole('button', { name: 'Close focus practice' })).toBeInViewport({ ratio: 1 });
  });
});

test('Focus practice works by keyboard on a desktop', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { deckId } = await seedRatedDeck(page, pilot.origin);
  await page.goto(`/library/decks/${deckId}`);
  const practice = page.getByRole('region', { name: 'Suggested practice' }).getByRole('button', { name: 'Practice' });
  await practice.focus();
  await page.keyboard.press('Enter');

  const sheet = page.getByRole('dialog', { name: 'Focus practice' });
  await expect(sheet.getByRole('button', { name: 'Close focus practice' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(sheet.getByRole('checkbox').first()).toBeFocused();
  await page.keyboard.press('Space');
  await expect(sheet.getByText('1 selected')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(sheet.getByText('2 selected')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(practice).toBeFocused();

  await page.keyboard.press('Enter');
  await sheet.getByRole('button', { name: /^Practice 2\scards$/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Practice question 2?' })).toBeFocused();
  await page.getByRole('button', { name: 'Show answer' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Practice answer 2.' })).toBeFocused();
  await page.getByRole('button', { name: 'Next card' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Practice question 5?' })).toBeFocused();
  await page.getByRole('link', { name: 'Stop practice' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/library/decks/${deckId}$`));

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/library/decks/${deckId}$`));
  await expect(page.getByRole('region', { name: 'Suggested practice' })).toBeVisible();
});

test('Start stays at the right edge of the deck panel, after Practice', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 1376, height: 988 });
  const { deckId } = await seedRatedDeck(page, pilot.origin, [[0, 'GOOD']]);
  await page.goto(`/library/decks/${deckId}`);
  const practice = page.getByRole('button', { name: 'Focus practice', exact: true });
  const start = page.getByRole('link', { name: /^Start/ });
  const practiceBox = (await practice.boundingBox())!;
  const startBox = (await start.boundingBox())!;
  const lastTool = (await page.getByRole('link', { name: 'Paste cards', exact: true }).boundingBox())!;
  expect(startBox.x).toBeGreaterThan(practiceBox.x + practiceBox.width);
  expect(startBox.y).toBeCloseTo(practiceBox.y, 0);
  expect(startBox.x + startBox.width).toBeCloseTo(lastTool.x + lastTool.width, 0);
  await practice.focus();
  await page.keyboard.press('Tab');
  await expect(start).toBeFocused();

  await page.route('**/api/v1/decks/*/cards*', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, progress: { ...body.progress, dueCards: 0, newCards: 0 } } });
  });
  await page.reload();
  await expect(start).toHaveCount(0);
  const alone = (await practice.boundingBox())!;
  expect(alone.x + alone.width).toBeCloseTo(lastTool.x + lastTool.width, 0);
});

test('at 320 px and 200% text, deck actions keep whole words and fit the screen', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const { deckId } = await seedRatedDeck(page, pilot.origin);
  await page.route('**/api/v1/decks/*/cards*', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, progress: { ...body.progress, dueCards: 0, newCards: 0 } } });
  });
  await page.goto(`/library/decks/${deckId}`);
  await expect(page.getByRole('region', { name: 'Suggested practice' })).toBeVisible();
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  const brokenWords = (area: Locator) =>
    area.evaluate((element) => {
      const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const broken: string[] = [];
      while (texts.nextNode()) {
        const text = texts.currentNode as Text;
        for (const { 0: word, index } of text.data.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(text, index);
          range.setEnd(text, index + word.length);
          if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1) broken.push(word);
        }
      }
      return broken;
    });
  const addCards = page.getByRole('button', { name: 'Add cards', exact: true });
  expect(await brokenWords(addCards)).toEqual([]);
  expect(await brokenWords(page.getByRole('region', { name: 'Suggested practice' }))).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  await addCards.click();
  expect(await brokenWords(page.getByRole('dialog', { name: 'Add cards' }))).toEqual([]);
});

test('Focus practice reads the suggestions once, while sign-in to a deck confirms the learner', async ({
  page,
  pilot,
  browser,
}) => {
  const { deckId, learner } = await seedRatedDeck(page, pilot.origin);
  const context = await browser.newContext({ baseURL: pilot.origin });
  try {
    const visitor = await context.newPage();
    await visitor.goto(`/sign-in?returnTo=${encodeURIComponent(`/library/decks/${deckId}`)}`);
    const isSuggestionRead = (url: string) => url.endsWith(`/api/v1/decks/${deckId}/practice/suggestions`);
    const suggestionReads: string[] = [];
    visitor.on('request', (request) => {
      if (isSuggestionRead(request.url())) suggestionReads.push(request.url());
    });
    let confirmLearner!: () => void;
    const learnerConfirmed = new Promise<void>((resolve) => {
      confirmLearner = resolve;
    });
    await visitor.route('**/api/v1/me', async (route) => {
      await learnerConfirmed;
      await route.continue();
    });
    const readDuringSignIn = visitor.waitForRequest((request) => isSuggestionRead(request.url()));

    await visitor.getByRole('textbox', { name: 'Username' }).fill(learner);
    await visitor.getByLabel(/^Password/).fill(PASSWORD);
    await visitor.getByRole('button', { name: 'Sign in', exact: true }).click();
    await readDuringSignIn;
    confirmLearner();
    await expect(visitor.getByRole('region', { name: 'Suggested practice' })).toBeVisible();
    expect(suggestionReads).toHaveLength(1);
  } finally {
    await context.close();
  }
});

test.describe('Focus practice beside the card form on a landscape tablet', () => {
  test.use({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 1024, height: 768 },
    screen: { width: 1024, height: 768 },
  });

  test('hides the suggestion row while the side pane holds the card form', async ({ page, pilot }) => {
    const { deckId } = await seedRatedDeck(page, pilot.origin);
    await page.goto(`/library/decks/${deckId}`);
    const row = page.getByRole('region', { name: 'Suggested practice' });
    await expect(row).toBeVisible();

    await page.getByRole('button', { name: 'Add card', exact: true }).tap();
    await page.getByText('Optional details', { exact: true }).tap();
    await expect(page.getByLabel('Tip to remember', { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(row).toBeHidden();

    await page.getByRole('button', { name: 'Close new card editor', exact: true }).tap();
    await expect(row).toBeVisible();
  });
});
