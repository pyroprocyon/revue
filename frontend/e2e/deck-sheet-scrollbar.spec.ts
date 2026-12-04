import { test, expect } from './fixtures';

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test('the card sheet stays open at the side-pane breakpoint', async ({ page }) => {
  const items = Array.from({ length: 20 }, (_, index) => ({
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
  await page.setViewportSize({ width: 640, height: 540 });
  await page.goto('/library/decks/7');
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
