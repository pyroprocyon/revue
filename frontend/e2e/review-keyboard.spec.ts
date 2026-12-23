import { test, expect } from './fixtures';

for (const [dockMove, textSize] of [
  ['slides up', '100%'],
  ['grows', '200%'],
] as const) {
  test(`keyboard focus while the rating dock ${dockMove} keeps the first rating fully in view`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.route('**/*.woff2', (route) => route.abort());
    await page.goto('/sets/watawat-at-lupang-hinirang/try');
    const show = page.getByRole('button', { name: 'Show answer', exact: true });
    await expect(show).toBeVisible();
    await page.evaluate(async (fontSize) => {
      document.documentElement.style.fontSize = fontSize;
      await document.fonts.ready;
    }, textSize);
    const dock = page.locator('.review-dock');
    await dock.evaluate((element) => {
      const observer = new MutationObserver(() => {
        const moves = element.getAnimations();
        if (moves.length === 0) return;
        // Keep the transition active across Playwright's separate keyboard calls.
        for (const move of moves) move.playbackRate = 0.01;
        observer.disconnect();
      });
      observer.observe(element, { attributeFilter: ['class'] });
    });
    await show.focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('heading', { name: 'July 4. Naging Republic Day na lang yun noong 1964' }),
    ).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Card details' })).toBeFocused();
    expect(await dock.evaluate((element) => element.getAnimations()[0]?.playbackRate)).toBe(0.01);
    await page.keyboard.press('Tab');
    const missed = page.getByRole('button', { name: /^Missed:/ });
    await expect(missed).toBeFocused();
    await expect(missed).toBeInViewport({ ratio: 0.995 });
  });
}
