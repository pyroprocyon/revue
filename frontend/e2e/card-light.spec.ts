import { addDeck, expect, registerLearner, test } from './fixtures';

test('the light after a rating never delays the next card, in a trial and in a saved review', async ({
  page,
  pilot,
}) => {
  const light = page.locator('.review-card-content > .review-card-frame .card-light');
  const showAnswer = page.getByRole('button', { name: 'Show answer' });
  const rateGood = () => page.getByRole('button', { name: /^Good:/ }).click();

  async function rateAndAnswerDuringTheLight(nextCard: string) {
    await showAnswer.click();
    // Held still, so the press below always lands while the light is crossing.
    await page.evaluate(() => {
      const { value } = Object.getOwnPropertyDescriptor(Element.prototype, 'animate')!;
      Element.prototype.animate = new Proxy(value as Element['animate'], {
        apply(animate, element: Element, options: Parameters<Element['animate']>) {
          const animation = Reflect.apply(animate, element, options) as Animation;
          if (element.closest('.card-light')) animation.pause();
          return animation;
        },
      });
    });
    await rateGood();
    await expect(light).toHaveAttribute('data-light', 'good');
    await expect(page.locator('[data-card-frame]').getByText(nextCard)).toBeVisible();
    await showAnswer.click();
    await expect(light).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Good:/ })).toBeVisible();
  }

  await page.goto('/sets/watawat-at-lupang-hinirang/try');
  await rateAndAnswerDuringTheLight('Card 2 of 5');

  const learner = await registerLearner(page, pilot.origin);
  const deckId = await addDeck(page, learner, 'Cell Biology', 5);
  await page.goto(`/review/deck-${deckId}/start`);
  await rateAndAnswerDuringTheLight('Card 2 of 5');
});

test('the light after a rating leaves nothing on the next card', async ({ page }) => {
  await page.goto('/sets/watawat-at-lupang-hinirang/try');
  await page.getByRole('button', { name: 'Show answer' }).click();
  await page.getByRole('button', { name: /^Easy:/ }).click();
  await expect(page.locator('.card-light')).toHaveCount(1);
  await expect(page.locator('[class*="card-light"], [data-crossing]')).toHaveCount(0);
  await expect(page.locator('.review-card-content > .review-card-frame > :first-child')).toHaveCSS('opacity', '1');
});
