import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { test, expect, registrationHeaders } from './fixtures';

const cards = Array.from({ length: 8 }, (_, index) => ({
  question: `Practice question ${index + 1}?`,
  answer: `Practice answer ${index + 1}.`,
}));
const PASSWORD = 'kanjii';

async function seedRatedDeck(page: Page, origin: string) {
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
    data: { cards },
  });
  expect(imported.status()).toBe(201);
  const { items }: { items: { id: string }[] } = await (
    await page.request.get(`/api/v1/decks/${id}/cards`, { headers })
  ).json();
  for (const [card, rating] of [
    [items[1], 'AGAIN'],
    [items[4], 'HARD'],
  ] as const) {
    const rated = await page.request.post(`/api/v1/reviews/${card.id}`, {
      headers,
      data: { rating, attemptMode: 'ANSWERED', requestId: randomUUID(), expectedVersion: 0, contentVersion: 1 },
    });
    expect(rated.status()).toBe(200);
  }
  return { deckId: id, learner };
}

/** Practice reads cards and suggestions only; any other API write would change stored study data. */
function watchWrites(page: Page) {
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' && new URL(request.url()).pathname.startsWith('/api/v1/')) {
      writes.push(`${request.method()} ${new URL(request.url()).pathname}`);
    }
  });
  return writes;
}

test.describe('Focus practice on a touch phone', () => {
  test.use({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });

  test('practices the suggested cards and returns to the same deck view', async ({ page, pilot }) => {
    const { deckId } = await seedRatedDeck(page, pilot.origin);
    await page.goto(`/library/decks/${deckId}?q=Practice`);
    const row = page.getByRole('region', { name: 'Suggested practice' });
    await expect(row).toContainText(/2\scards to practice/);
    const writes = watchWrites(page);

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
    await page.getByRole('button', { name: 'Show answer' }).tap();
    await page.getByRole('button', { name: 'Repeat later' }).tap();
    await expect(page.getByText('Practice 3 of 4')).toBeVisible();
    await page.getByRole('button', { name: 'Show answer' }).tap();
    await page.getByRole('button', { name: 'Next card' }).tap();
    await page.getByRole('button', { name: 'Show answer' }).tap();
    await page.getByRole('button', { name: 'Finish' }).tap();

    await expect(page.getByRole('heading', { name: 'Practice done' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^2\scards practiced$/ })).toBeVisible();
    await page.getByRole('link', { name: 'Back to Membranes' }).tap();
    await expect(page).toHaveURL(new RegExp(`/library/decks/${deckId}\\?q=Practice$`));
    await expect(row).toContainText(/2\scards to practice/);
    expect(writes).toEqual([]);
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
