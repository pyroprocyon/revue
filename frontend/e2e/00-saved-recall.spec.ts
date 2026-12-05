import { test, expect } from './fixtures';
import { signup } from './review-fixtures';

// Playwright discovers specs by filename, so the 00 prefix schedules this worker early.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

// The page can still scroll after typing or flipping, so separate boundingBox calls can measure each element in a
// different frame.
async function boundsInOneFrame(...locators: import('@playwright/test').Locator[]) {
  await Promise.all(locators.map((locator) => expect(locator).toBeVisible()));
  const elements = await Promise.all(locators.map((locator) => locator.elementHandle()));
  return locators[0].page().evaluate(
    (nodes) =>
      nodes.map((node) => {
        const { y, width, height } = node!.getBoundingClientRect();
        return { y, width, height };
      }),
    elements,
  );
}

async function observeReviewFrame(page: import('@playwright/test').Page, trackHeight: boolean) {
  return page.locator('.review-card-content > .review-card-frame').evaluateHandle((frame, trackHeight) => {
    const draft = frame.parentElement?.querySelector<HTMLDetailsElement>('.review-card-controls > details');
    const bounds = () => {
      const { x, y, width, height } = frame.getBoundingClientRect();
      const positionAndWidth = [x + scrollX, y + scrollY + (frame.parentElement?.scrollTop ?? 0), width];
      return trackHeight ? [...positionAndWidth, height] : positionAndWidth;
    };
    const initial = bounds();
    let changed: number[] | undefined;
    let animation = 0;
    function sample() {
      const current = bounds();
      const writing = draft?.isConnected && draft.open;
      if (!writing && !changed && current.some((value, index) => Math.abs(value - initial[index]) > 0.01)) {
        changed = current;
      }
      animation = requestAnimationFrame(sample);
    }
    sample();
    return () => {
      cancelAnimationFrame(animation);
      return { initial, final: changed ?? bounds() };
    };
  }, trackHeight);
}

async function settledCardHeight(card: import('@playwright/test').Locator) {
  await card.evaluate((element) => Promise.allSettled(element.getAnimations().map((animation) => animation.finished)));
  await expect(card).not.toHaveAttribute('style', /height:/);
  return card.evaluate((element) => element.clientHeight);
}

test('Saved recall stays usable across widths and text sizes', async ({ page, pilot }) => {
  test.setTimeout(60_000);
  let ratings = 0;
  let started = false;
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/reviews/')) ratings += 1;
  });
  pilot.addSaveableSet();
  await signup(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await expect(page.getByText('Saved to your Library')).toBeVisible();
  for (const [width, height, textSize] of [
    [375, 667, '100%'],
    [320, 568, '100%'],
    [390, 664, '100%'],
    [600, 535, '100%'],
    [690, 532, '100%'],
    [640, 900, '100%'],
    [768, 900, '100%'],
    [1024, 768, '100%'],
    [1366, 900, '100%'],
    [1920, 1080, '100%'],
    [844, 390, '100%'],
    [320, 568, '200%'],
    [375, 667, '200%'],
  ] as const) {
    await page.emulateMedia({ reducedMotion: width === 320 ? 'reduce' : 'no-preference' });
    await page.setViewportSize({ width, height });
    await page.goto('/today');
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = size;
    }, textSize);
    await expect(page.getByRole('heading', { name: started ? 'Continue review' : 'No cards due today' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your review', exact: true })).toBeVisible();
    await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
    await expect(page.getByRole('link', { name: 'Revue', exact: true })).toHaveCount(width >= 640 ? 1 : 0);
    if (started) {
      await page.getByRole('link', { name: 'Continue', exact: true }).click();
    } else {
      await page.getByRole('link', { name: 'Open Library' }).click();
      await page.getByRole('link', { name: 'Open Published test set' }).click();
      await page.getByRole('link', { name: 'Start review: Published test set' }).click();
      started = true;
    }
    await expect(page.getByRole('link', { name: 'Help', exact: true })).toHaveCount(0);
    await expect(page.getByRole('progressbar', { name: 'Batch progress' })).toHaveAttribute('value', '0');
    await expect(page.getByRole('heading', { name: 'Test question', exact: true })).toBeFocused();
    await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
    await expect(page.getByRole('link', { name: 'Revue', exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Published test set', exact: true })).toBeVisible();
    const frame = await observeReviewFrame(page, textSize === '100%');
    await page.getByText('Write an answer', { exact: false }).click();
    const draft = page.getByLabel('Your answer (optional)');
    const reveal = page.getByRole('button', { name: 'Show answer' });
    const missed = page.getByRole('button', { name: 'I don’t know', exact: true });
    if (width === 390 && height === 664) {
      const fullDraft =
        'A strait is water joining two larger bodies of water. An isthmus is land joining two larger areas of land. The San Juanico Strait separates Samar and Leyte in the Philippines.';
      await draft.fill(fullDraft);
      await draft.blur();
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(draft).toHaveValue(fullDraft);
      const counter = page.getByText('175 / 175', { exact: true });
      await expect(counter).toBeInViewport({ ratio: 1 });
      const [countBounds, dockBounds] = await Promise.all([
        counter.boundingBox(),
        page.locator('.review-dock').boundingBox(),
      ]);
      expect(countBounds!.y + countBounds!.height).toBeLessThanOrEqual(dockBounds!.y);
    }
    await draft.fill('A draft kept when the viewport changes');
    if ((height >= 768 || width === 375) && textSize === '100%') await expect(reveal).toBeInViewport({ ratio: 1 });
    if (width <= 390) {
      await page.evaluate(() => document.fonts.ready);
      const [revealBounds, missedBounds] = await boundsInOneFrame(reveal, missed);
      if (textSize === '100%') {
        expect(revealBounds.height).toBe(48);
        expect(missedBounds.height).toBe(48);
        expect(missedBounds.y).toBe(revealBounds.y);
        if (width === 375) await expect(missed).toBeInViewport({ ratio: 1 });
      } else {
        expect(missedBounds.y).toBeGreaterThanOrEqual(revealBounds.y + revealBounds.height);
      }
    }
    await page.getByRole('button', { name: 'Show answer' }).focus();
    await page.keyboard.press('Enter');
    const rotatingCard = page.locator('[data-card-frame]');
    await expect(rotatingCard).toHaveCSS('transition-duration', width === 320 ? '0s' : '0.36s');
    await expect(page.locator('.animate-review-actions-in')).toHaveCSS(
      'animation-duration',
      width === 320 ? '0s' : '0.18s',
    );
    const revealedHeight = await settledCardHeight(rotatingCard);
    await expect(page.getByRole('heading', { name: 'Test answer', exact: true })).toBeFocused();
    if (textSize === '100%') {
      await expect.poll(() => page.locator('.review-card-content').evaluate((content) => content.scrollTop)).toBe(0);
    }
    await expect(page.getByRole('heading', { name: 'Test question', exact: true })).toHaveCount(0);
    await expect(
      page.getByRole('paragraph').filter({ hasText: 'A draft kept when the viewport changes' }),
    ).toBeVisible();
    const recapLabel = page.getByRole('region', { name: 'Answer' }).getByText('Your response', { exact: true });
    const recapBeforeFlip = await recapLabel.elementHandle();
    await expect(page.getByRole('button', { name: /^Good:/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const ratings = page.getByRole('group', { name: 'Rate your answer' });
    const ratingsBeforeFlip = await ratings.elementHandle();
    const ratingButtons = ratings.locator('button');
    if ([768, 1024, 1366].includes(width)) {
      const [bounds, first, last] = await boundsInOneFrame(ratings, ratingButtons.first(), ratingButtons.last());
      if (bounds.width >= 38 * 16) {
        expect(last.y).toBe(first.y);
      } else {
        expect(last.y).toBeGreaterThan(first.y);
      }
    }
    for (const name of [/^Good:/, /^Missed:/, /^Hard:/, /^Easy:/]) {
      const box = await page.getByRole('button', { name }).boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(48);
      expect(box!.height).toBeGreaterThanOrEqual(48);
    }
    const backToQuestion = page.getByRole('button', { name: 'Back to question' });
    await backToQuestion.focus();
    await expect(backToQuestion).toHaveCSS('outline-style', 'solid');
    await expect(backToQuestion).toHaveCSS('outline-color', 'rgb(255, 255, 255)');
    await backToQuestion.press('Enter');
    await expect(page.getByRole('heading', { name: 'Test question', exact: true })).toBeFocused();
    expect(await recapBeforeFlip.evaluate((label) => label.isConnected)).toBe(true);
    await expect(page.getByRole('region', { name: 'Answer' })).toHaveCount(0);
    expect(await ratingsBeforeFlip.evaluate((group) => group.isConnected)).toBe(true);
    await expect(ratings).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);
    expect(await settledCardHeight(rotatingCard)).toBe(revealedHeight);
    const backToAnswer = page.getByRole('button', { name: 'Back to answer' });
    await backToAnswer.focus();
    await expect(backToAnswer).toHaveCSS('outline-style', 'solid');
    await expect(backToAnswer).toHaveCSS('outline-color', 'rgb(55, 48, 163)');
    await backToAnswer.press('Space');
    await expect(page.getByRole('heading', { name: 'Test answer', exact: true })).toBeFocused();
    expect(await recapBeforeFlip.evaluate((label) => label.isConnected)).toBe(true);
    await expect(recapLabel).toBeVisible();
    await recapBeforeFlip.dispose();
    expect(await ratingsBeforeFlip.evaluate((group) => group.isConnected)).toBe(true);
    await expect(ratings).toBeVisible();
    await ratingsBeforeFlip.dispose();
    expect(await settledCardHeight(rotatingCard)).toBe(revealedHeight);
    if (width === 768 || width === 1366) {
      const reversedDuringFlip = await backToQuestion.evaluate(async (button: HTMLButtonElement) => {
        const card = button.closest('[data-card-frame]')!;
        await Promise.all(card.getAnimations().map((animation) => animation.finished));
        button.click();
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        const flipping = card.getAnimations().some((animation) => animation.playState === 'running');
        card.querySelector<HTMLButtonElement>('.review-front button')!.click();
        return flipping;
      });
      expect(reversedDuringFlip).toBe(true);
      await expect(page.getByRole('heading', { name: 'Test answer', exact: true })).toBeFocused();
      await expect(ratings).toBeVisible();
    }
    const measured = await frame.evaluate((stop) => stop());
    expect(measured.final, `card frame at ${width} × ${height} / ${textSize}`).toEqual(measured.initial);
    await frame.dispose();
    await expect(page.getByRole('progressbar', { name: 'Batch progress' })).toHaveAttribute('value', '0');
  }
  expect(ratings).toBe(0);
  await page.getByRole('link', { name: 'Finish for now' }).click();
  await expect(page.getByRole('link', { name: 'Continue', exact: true })).toBeVisible();
});
