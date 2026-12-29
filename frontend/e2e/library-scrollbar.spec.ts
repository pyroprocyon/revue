import type { Locator } from '@playwright/test';
import { test, expect } from './fixtures';

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test('Active and Paused stay right of Search while a window with a scrollbar widens', async ({ page }) => {
  const decks = Array.from({ length: 30 }, (_, index) => ({
    id: String(index + 1),
    title: `Deck ${index + 1}`,
    cardCount: 20,
    archived: index > 27,
  }));
  const reviewers = Array.from({ length: 30 }, (_, index) => ({
    id: String(index + 101),
    setKey: `reviewer-${index + 1}`,
    title: `Reviewer ${index + 1}`,
    description: '',
    publisherName: 'Revue',
    cardCount: 5,
    retired: false,
    saveAllowed: true,
    reviewsPaused: false,
    savedAt: '2026-12-01T00:00:00Z',
  }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'scrollbar_learner' } }));
  await page.route('**/api/v1/decks', (route) =>
    route.fulfill({ json: { items: decks, undoableDeletions: [], serverTime: new Date().toISOString() } }),
  );
  await page.route('**/api/v1/me/saved-sets?**', (route) =>
    route.fulfill({ json: { items: reviewers, nextCursor: 'next-page', counts: { active: 52, paused: 1 } } }),
  );
  const left = async (locator: Locator) => (await locator.boundingBox())!.x;
  const filter = page.getByRole('group', { name: 'Review status' });
  const search = page.getByRole('searchbox');
  const pagesAboveList = page.getByRole('navigation', { name: 'Library pages' });
  const tabs = page.getByRole('navigation', { name: 'Your workspace' });

  for (const [shelf, wideHint] of [
    ['mine', 'Search decks'],
    ['saved', 'Search reviewers on this page'],
  ]) {
    await page.setViewportSize({ width: 744, height: 800 });
    await page.goto(`/library?shelf=${shelf}`);
    await expect(filter).toBeVisible();
    await page.addStyleTag({ content: 'html::-webkit-scrollbar { width: 16px; }' });
    await expect.poll(() => page.evaluate(() => innerWidth - document.documentElement.clientWidth)).toBe(16);
    await search.focus();
    const firstWideWindow = 1024 + 16;
    for (const width of [744, 1023, 1024, firstWideWindow - 1, firstWideWindow, 1100, 1024]) {
      await test.step(`${shelf} at ${width} px`, async () => {
        const wide = width >= firstWideWindow;
        await page.setViewportSize({ width, height: 800 });
        await expect(search).toHaveAttribute('placeholder', wide ? wideHint : 'Search');
        await expect(pagesAboveList).toHaveCount(shelf === 'saved' && !wide ? 1 : 0);
        const tabsBesideList = (await tabs.boundingBox())!.height > (await tabs.boundingBox())!.width;
        expect(tabsBesideList).toBe(wide);
        expect(await left(filter)).toBeGreaterThan(await left(search));
        await expect(search).toBeFocused();
      });
    }
  }
});
