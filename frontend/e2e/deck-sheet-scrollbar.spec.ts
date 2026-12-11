import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

async function openDeck(page: Page, cardCount: number) {
  const items = Array.from({ length: cardCount }, (_, index) => ({
    id: String(index + 1),
    question: `Question ${index + 1}`,
    answer: 'A short explanation.',
    explanation: null,
    memoryHook: null,
    source: null,
    contentVersion: 1,
  }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'focus_learner' } }));
  await page.route('**/api/v1/decks/7/cards*', (route) =>
    route.fulfill({
      json: {
        deck: { id: '7', title: 'Geometry practice', archived: false, cardCount: items.length },
        progress: { dueCards: 0, newCards: items.length, newCardsLeftToday: 10, nextReviewDate: null },
        items,
        dueCardIds: [],
        nextCursor: null,
      },
    }),
  );
  await page.goto('/library/decks/7');
}

test('the card sheet stays open at the side-pane breakpoint', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 540 });
  await openDeck(page, 20);
  await page.addStyleTag({ content: 'html::-webkit-scrollbar { width: 16px; }' });

  const cards = page.getByRole('list', { name: 'Cards', exact: true });
  const panesWidth = () => cards.evaluate((list) => list.parentElement!.parentElement!.getBoundingClientRect().width);
  await expect(cards).toBeVisible();
  await expect.poll(() => page.evaluate(() => innerWidth - document.documentElement.clientWidth)).toBeGreaterThan(8);
  const closeToBreakpoint = 601;
  const width = 640 + Math.round(closeToBreakpoint - (await panesWidth()));
  await page.setViewportSize({ width, height: 540 });
  await expect.poll(panesWidth).toBeCloseTo(closeToBreakpoint, 0);
  await expect(cards).not.toHaveAttribute('data-wide');

  await cards.getByRole('button', { name: 'Question 1', exact: true }).click();
  await page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  const sheet = page.getByRole('dialog', { name: 'Question 1', exact: true });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText('A short explanation.', { exact: true })).toBeVisible();
});

test('a growing card field fits long text without a scrollbar', async ({ page }) => {
  await page.setViewportSize({ width: 440, height: 900 });
  await openDeck(page, 1);
  await page.getByRole('list', { name: 'Cards', exact: true }).getByRole('button', { name: 'Question 1' }).click();
  await page.getByRole('button', { name: 'Edit card', exact: true }).click();

  const question = page.getByRole('textbox', { name: 'Question', exact: true });
  await question.fill(`What is a strait?\n${'a'.repeat(250)}`);
  const fit = await question.evaluate((field: HTMLTextAreaElement) => {
    const style = getComputedStyle(field);
    const borders = Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.borderRightWidth);
    return {
      hiddenText: field.scrollHeight - field.clientHeight,
      scrollbar: field.offsetWidth - field.clientWidth - borders,
    };
  });
  expect(fit).toEqual({ hiddenText: 0, scrollbar: 0 });
});

test('an open deck dialog keeps the page behind it still and keeps its scrollbar space', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await openDeck(page, 20);
  await page.addStyleTag({ content: 'html::-webkit-scrollbar { width: 16px; }' });
  await expect(page.getByRole('list', { name: 'Cards', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => innerWidth - document.documentElement.clientWidth)).toBeGreaterThan(8);
  await page.evaluate(() => window.scrollTo(0, 100));
  // With the scrollbar space kept, the root reports no scrollbar, so measure the page's own width.
  const pageBehind = () => page.evaluate(() => [window.scrollY, document.body.getBoundingClientRect().width]);
  const before = await pageBehind();

  await page.getByRole('button', { name: 'Add cards', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const box = (await dialog.boundingBox())!;
  for (const y of [box.y / 2, box.y + 24]) {
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.wheel(0, 300);
  }
  await page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  expect(await pageBehind()).toEqual(before);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.mouse.wheel(0, 300);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
});
