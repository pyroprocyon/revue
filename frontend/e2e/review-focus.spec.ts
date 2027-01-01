import { test, expect, moveClockPastSessionReuse, openAnswerField, waitForCardTurn } from './fixtures';
import type { Locator } from '@playwright/test';
import type { StudyCard } from '../src/features/study/application/reviews';

const maxGeographyAnswer =
  'A strait is a narrow waterway connecting two larger bodies of water. An isthmus is a narrow strip of land connecting two larger land areas. The San Juanico Strait is between Samar and Leyte.';
const maxGeographyResponse =
  'A strait is water joining two larger bodies of water. An isthmus is land joining two larger areas of land. The San Juanico Strait separates Samar and Leyte in the Philippines.';

async function expectCenteredOnAnswerFace(face: Locator, answer: Locator) {
  const [faceBounds, answerBounds] = await Promise.all([face.boundingBox(), answer.boundingBox()]);
  const faceCenter = faceBounds!.y + faceBounds!.height / 2;
  const answerCenter = answerBounds!.y + answerBounds!.height / 2;
  expect(Math.abs(answerCenter - faceCenter)).toBeLessThan(1);
}

async function expectStudyPillAligned(pill: Locator) {
  await expect
    .poll(() =>
      pill.evaluate((element) => {
        const face = element.closest('.review-face')!.getBoundingClientRect();
        const badge = element.getBoundingClientRect();
        return Math.abs(badge.top - face.top - (badge.left - face.left));
      }),
    )
    .toBeLessThan(1);
}

test('an empty saved review centers its message in the study layout', async ({ page }) => {
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'focus_learner' } }));
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      json: { totalCards: 1, availableCards: 0, dueCards: 0, newCards: 0, nextReviewDate: null, cards: [] },
    }),
  );
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/review/deck-1/start');
    await expect(page.getByRole('heading', { name: 'No cards ready right now', exact: true })).toBeVisible();
    await expect(page.locator('.study-layout > header')).toBeHidden();
    const message = (await page.locator('.review-pause').boundingBox())!;
    expect(message.y).toBeGreaterThan(viewport.height / 4);
    await expect(page.getByRole('link', { name: 'Back to Today' })).toBeInViewport({ ratio: 1 });
  }
});

test('the optional answer clears a fixed phone dock with mouse and keyboard input', async ({ page }) => {
  const card = {
    id: '23',
    question: 'Question 1 about Human physiology',
    answer: 'Answer 1 for Human physiology.',
    explanation: null,
    memoryHook: null,
    source: 'Study notes',
    setTitle: 'Human physiology',
    publisherName: 'Revue',
    contentVersion: 1,
    version: 0,
  };
  await page.setViewportSize({ width: 390, height: 763 });
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'focus_learner' } }));
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      json: { totalCards: 1, availableCards: 1, dueCards: 1, newCards: 0, nextReviewDate: null, cards: [card] },
    }),
  );
  await page.goto('/review/set-1');
  const toggle = page.locator('.review-draft-toggle');
  const dock = page.locator('.review-dock');
  const input = page.getByRole('textbox', { name: 'Your answer (optional)' });
  await expect(dock).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const closed = (await dock.boundingBox())!;
  const expectPanelClear = () =>
    expect
      .poll(() =>
        input.evaluate((field) => {
          const panel = field.closest('details')!.getBoundingClientRect();
          const content = field.closest('.review-card-content')!.getBoundingClientRect();
          const dock = document.querySelector('.review-dock')!.getBoundingClientRect();
          return panel.top >= content.top && panel.bottom <= Math.min(content.bottom, dock.top);
        }),
      )
      .toBe(true);
  await toggle.click();
  await expectPanelClear();
  const open = (await dock.boundingBox())!;
  expect(Math.abs(open.x - closed.x)).toBeLessThan(1);
  expect(Math.abs(open.y - closed.y)).toBeLessThan(1);
  await toggle.press('Enter');
  await expect(input).toBeHidden();
  expect(Math.abs((await dock.boundingBox())!.y - closed.y)).toBeLessThan(1);
  await toggle.press('Enter');
  await expectPanelClear();
  await page.setViewportSize({ width: 390, height: 710 });
  await expectPanelClear();
});

test.describe('phone answer keyboard', () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 763 },
    screen: { width: 390, height: 844 },
  });

  test('the whole optional answer clears the dock on expansion and while typing', async ({ page }) => {
    const card = {
      id: '23',
      question: 'How is a strait different from an isthmus?',
      answer: 'A strait connects bodies of water. An isthmus connects land areas.',
      source: 'Study notes',
      explanation: null,
      memoryHook: null,
      setTitle: 'Philippine geography',
      publisherName: 'Revue',
      contentVersion: 1,
      version: 0,
    };
    await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'focus_learner' } }));
    await page.route('**/api/v1/cards/due?*', (route) =>
      route.fulfill({
        json: { totalCards: 1, availableCards: 1, dueCards: 0, newCards: 1, nextReviewDate: null, cards: [card] },
      }),
    );
    await page.goto('/review/set-1');
    await page.locator('.review-draft-toggle').tap();
    const draft = page.getByRole('textbox', { name: 'Your answer (optional)' });
    const expectQuestionClear = () =>
      expect
        .poll(() =>
          page.locator('.review-card-content > .review-card-frame').evaluate((frame) => {
            const content = frame.closest('.review-card-content')!.getBoundingClientRect();
            const card = frame.getBoundingClientRect();
            return card.top >= content.top && card.bottom <= content.bottom;
          }),
        )
        .toBe(true);
    const expectDraftClear = () =>
      expect
        .poll(() =>
          draft.evaluate((field) => {
            const { offsetTop, height } = window.visualViewport!;
            const panel = field.closest('details')!.getBoundingClientRect();
            const content = field.closest('.review-card-content')!.getBoundingClientRect();
            const dock = document.querySelector('.review-dock')!.getBoundingClientRect();
            const visibleTop = Math.max(content.top, offsetTop);
            const visibleBottom = Math.min(content.bottom, dock.top, offsetTop + height);
            const gap = visibleBottom - panel.bottom;
            return panel.top >= visibleTop && gap >= 0 && gap <= 10;
          }),
        )
        .toBe(true);
    const expectDockAboveKeyboard = () =>
      expect
        .poll(() =>
          page.locator('.review-dock').evaluate((dock) => {
            const { offsetTop, height } = window.visualViewport!;
            const bounds = dock.getBoundingClientRect();
            const gap = offsetTop + height - bounds.bottom;
            return bounds.top >= offsetTop && gap >= 0 && gap <= 10;
          }),
        )
        .toBe(true);
    await expectDraftClear();
    await expectQuestionClear();
    await expect(draft).not.toBeFocused();
    await draft.tap();
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperties(viewport, {
        offsetTop: { configurable: true, value: 150 },
        height: { configurable: true, value: 380 },
      });
      viewport.dispatchEvent(new Event('resize'));
    });
    await expectDraftClear();
    await expectDockAboveKeyboard();
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperties(viewport, {
        offsetTop: { configurable: true, value: 430 },
        height: { configurable: true, value: 328 },
      });
      viewport.dispatchEvent(new Event('scroll'));
    });
    await expectDraftClear();
    await expectDockAboveKeyboard();
    await draft.pressSequentially('the quic');
    await expectDraftClear();

    const response =
      'A strait connects two larger bodies of water.\nAn isthmus connects larger land areas.\nThe San Juanico Strait is between Samar and Leyte in the Philippines.';
    await draft.fill(response);
    await expect(draft).toBeFocused();
    await expect(page.locator('.review-draft-mobile-count')).toBeVisible();
    await expectDraftClear();

    // iOS 26 can keep reporting the shrunken viewport after its keyboard closes.
    await draft.blur();
    await expect
      .poll(() =>
        page.locator('.study-layout').evaluate((layout) => {
          const content = layout.querySelector<HTMLElement>('.review-card-content')!;
          const scrollRoom = Number.parseFloat(content.style.getPropertyValue('--review-draft-scroll-room') || '0');
          return !layout.hasAttribute('data-keyboard-open') && scrollRoom <= 8;
        }),
      )
      .toBe(true);

    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Reflect.deleteProperty(viewport, 'height');
      Reflect.deleteProperty(viewport, 'offsetTop');
      viewport.dispatchEvent(new Event('resize'));
    });
    await expectDraftClear();
    await expectQuestionClear();
    await page.getByRole('button', { name: 'Show answer', exact: true }).tap();
    await expect(page.getByText('Your response', { exact: true })).toBeVisible();
    await expect(page.getByText(response.split('\n')[0], { exact: false })).toBeVisible();
  });

  test('long questions scroll inside the card while the whole optional answer stays above the dock', async ({
    page,
  }) => {
    const question = 'Water moves across the membrane toward the side with more dissolved particles. '.repeat(6).trim();
    const answer = 'A membrane allows some particles to pass through.';
    const response = 'The membrane lets water through.\n'.repeat(5).trim();
    await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'focus_learner' } }));
    await page.route('**/api/v1/cards/due?*', (route) =>
      route.fulfill({
        json: {
          totalCards: 1,
          availableCards: 1,
          dueCards: 1,
          newCards: 0,
          nextReviewDate: null,
          cards: [
            {
              id: '23',
              question,
              answer,
              source: null,
              contentVersion: 1,
              version: 0,
              setTitle: 'Biology review',
              publisherName: null,
            },
          ],
        },
      }),
    );

    for (const [width, height] of [
      [320, 568],
      [390, 763],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('/review/deck-1/start');
      const toggle = page.locator('.review-draft-toggle');
      await toggle.tap();
      const draft = page.getByRole('textbox', { name: 'Your answer (optional)' });
      await draft.fill(response);

      const reading = page.getByRole('region', { name: 'Question', exact: true });
      const expectLayoutToFit = () =>
        expect
          .poll(() =>
            draft.evaluate((field) => {
              const content = field.closest('.review-card-content')!.getBoundingClientRect();
              const card = document.querySelector('.review-card-frame')!.getBoundingClientRect();
              const panel = field.closest('details')!.getBoundingClientRect();
              const dock = document.querySelector('.review-dock')!.getBoundingClientRect();
              return (
                card.top >= content.top &&
                card.bottom <= panel.top &&
                panel.bottom <= Math.min(content.bottom, dock.top)
              );
            }),
          )
          .toBe(true);
      await expectLayoutToFit();
      await expect(reading).toHaveAttribute('tabindex', '0');
      await toggle.focus();
      await page.keyboard.press('Shift+Tab');
      await expect(reading).toBeFocused();
      await page.keyboard.press('End');
      await expect.poll(() => reading.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
      await expectLayoutToFit();
      await page.getByRole('button', { name: 'Show answer', exact: true }).tap();
      await expect(page.getByText('Your response', { exact: true })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Answer', exact: true }).getByText(answer)).toBeVisible();
    }
  });
});

test.describe('tablet answer keyboard', () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 768, height: 1024 },
    screen: { width: 768, height: 1024 },
  });

  test('the whole optional answer clears the keyboard in tablet deck and saved reviewer sessions', async ({ page }) => {
    const card = {
      id: '23',
      question: 'How is a strait different from an isthmus?',
      answer: 'A strait connects bodies of water. An isthmus connects land areas.',
      source: 'Study notes',
      explanation: null,
      memoryHook: null,
      setTitle: 'Philippine geography',
      publisherName: 'Revue',
      contentVersion: 1,
      version: 0,
    };
    await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'focus_learner' } }));
    await page.route('**/api/v1/cards/due?*', (route) =>
      route.fulfill({
        json: { totalCards: 1, availableCards: 1, dueCards: 0, newCards: 1, nextReviewDate: null, cards: [card] },
      }),
    );
    for (const topic of ['deck-1', 'set-1']) {
      await page.goto(`/review/${topic}`);
      await openAnswerField(page, (toggle) => toggle.tap());
      const draft = page.getByRole('textbox', { name: 'Your answer (optional)' });
      await expect(draft).toBeInViewport({ ratio: 1 });
      await expect(draft).not.toBeFocused();
      await draft.tap();
      await page.evaluate(() => {
        const viewport = window.visualViewport!;
        Object.defineProperties(viewport, {
          offsetTop: { configurable: true, value: 55 },
          height: { configurable: true, value: 600 },
        });
        viewport.dispatchEvent(new Event('resize'));
      });
      await expect
        .poll(() =>
          draft.evaluate((field) => {
            const { offsetTop, height } = window.visualViewport!;
            const panel = field.closest('details')!.getBoundingClientRect();
            return panel.top >= offsetTop && panel.bottom <= offsetTop + height;
          }),
        )
        .toBe(true);
      await expect(draft).toBeFocused();
    }
  });
});

test('phone comparison flips do not create a temporary scroll range', async ({ page }) => {
  const card: StudyCard = {
    id: '23',
    question: 'How do you calculate the mean?',
    answer: 'Add the values and divide by how many values there are.',
    explanation: null,
    memoryHook: null,
    source: null,
    setTitle: 'Statistics basics',
    publisherName: null,
    contentVersion: 1,
    version: 0,
  };
  await page.setViewportSize({ width: 390, height: 763 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'focus_learner' } }));
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      json: { totalCards: 1, availableCards: 1, dueCards: 1, newCards: 0, nextReviewDate: null, cards: [card] },
    }),
  );
  await page.goto('/review/set-1');
  await page.locator('.review-draft-toggle').click();
  await page.getByRole('textbox', { name: 'Your answer (optional)' }).fill('Add the numbers and divide by the count.');
  await page.getByRole('button', { name: 'Show answer', exact: true }).click();
  await waitForCardTurn(page);
  await page.evaluate(() => document.fonts.ready);

  for (const [label, reverseWith] of [
    ['Back to question', null],
    ['Back to answer', null],
    ['Back to question', 'Back to answer'],
  ] as const) {
    const scrollRanges = await page
      .getByRole('button', { name: label, exact: true })
      .evaluate(async (button, reverseWith) => {
        const cardFrame = button.closest('[data-card-frame]')!;
        const largestScrollRange = () => {
          const scroller = document.scrollingElement!;
          let range = scroller.scrollHeight - scroller.clientHeight;
          for (let box = cardFrame.parentElement; box && box !== scroller; box = box.parentElement) {
            if (/auto|scroll/.test(getComputedStyle(box).overflowY)) {
              range = Math.max(range, box.scrollHeight - box.clientHeight);
            }
          }
          return range;
        };
        const turn = () =>
          cardFrame
            .getAnimations()
            .find((animation) => animation instanceof CSSTransition && animation.transitionProperty === 'transform')!;
        (button as HTMLButtonElement).click();
        await new Promise(requestAnimationFrame);
        let flip = turn();
        flip.pause();
        if (reverseWith) {
          flip.currentTime = Number(flip.effect!.getComputedTiming().activeDuration) * 0.15;
          [...cardFrame.querySelectorAll('button')].find((other) => other.textContent?.includes(reverseWith))!.click();
          await new Promise(requestAnimationFrame);
          flip = turn();
          flip.pause();
        }
        const duration = Number(flip.effect!.getComputedTiming().activeDuration);
        const ranges = [0, 0.1, 0.2, 0.3, 0.4, 0.6, 0.7, 1].map((progress) => {
          flip.currentTime = duration * progress;
          return largestScrollRange();
        });
        flip.finish();
        return ranges;
      }, reverseWith);
    expect(scrollRanges).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  }
});

test('a saved review revealed on a wide screen fits the page after narrowing', async ({ page }) => {
  const card: StudyCard = {
    id: '24',
    question: 'What is the median?',
    answer: 'The middle value of the sorted data.',
    explanation: null,
    memoryHook: null,
    source: null,
    setTitle: 'Statistics basics',
    publisherName: null,
    contentVersion: 1,
    version: 0,
  };
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'focus_learner' } }));
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      json: { totalCards: 1, availableCards: 1, dueCards: 1, newCards: 0, nextReviewDate: null, cards: [card] },
    }),
  );
  await page.goto('/review/set-1');
  await page.getByRole('button', { name: 'Show answer', exact: true }).click();
  await page
    .locator('.review-dock [inert]')
    .evaluate((layer) => Promise.all(layer.getAnimations().map((animation) => animation.finished)));

  await page.setViewportSize({ width: 390, height: 763 });
  await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 390);
});

test('phone answer comparisons fit their text and keep the rating controls in place', async ({ page }) => {
  const examples = [
    {
      answer: 'The Sulu Sea',
      response: 'Sulu Sea',
      referenceSize: '28px',
      responseSize: '20px',
    },
    {
      answer: 'A peninsula is land with water on most sides and a land connection to the mainland.',
      response: 'It’s land that sticks out into the water but stays connected to a larger land area.',
      referenceSize: '24px',
      responseSize: '18px',
    },
    {
      answer: maxGeographyAnswer,
      response: maxGeographyResponse,
      referenceSize: '20px',
      responseSize: '18px',
    },
  ];
  let example = examples[0]!;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 763 });
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'focus_learner' } }));
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      json: {
        totalCards: 1,
        availableCards: 1,
        dueCards: 1,
        newCards: 0,
        nextReviewDate: null,
        cards: [
          {
            id: '23',
            question: 'Which landform or waterway does this describe?',
            answer: example.answer,
            explanation: null,
            source: 'Geography notes',
            setTitle: 'Philippine geography',
            publisherName: null,
            contentVersion: 1,
            version: 0,
          },
        ],
      },
    }),
  );

  const frame = page.locator('.review-card-content > .review-card-frame');
  const answerFace = page.getByRole('region', { name: 'Answer', exact: true });
  const dock = page.locator('.review-dock');
  let dockBounds: Awaited<ReturnType<Locator['boundingBox']>> = null;
  for (example of examples) {
    await page.goto('/review/set-1');
    await expect(page.getByRole('button', { name: 'Show answer', exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const questionHeight = (await frame.boundingBox())!.height;
    await page.getByText('Write an answer', { exact: false }).click();
    await page.getByRole('textbox', { name: 'Your answer (optional)' }).fill(example.response);
    await page.getByRole('button', { name: 'Show answer', exact: true }).click();
    const reference = answerFace.getByRole('heading', { name: example.answer });
    await expect(reference).toHaveCSS('font-size', example.referenceSize);
    await expect(reference).toHaveCSS('font-weight', '700');
    await expect(reference).toHaveCSS('text-align', 'center');
    await expect(answerFace.getByText(example.response, { exact: true })).toHaveCSS('font-size', example.responseSize);
    await expect(frame.locator('.review-back .review-strip')).toHaveCSS('border-block-end-width', '0px');
    await expect(dock.getByRole('button', { name: /^Good:/ })).toBeInViewport({ ratio: 1 });
    const bounds = await dock.boundingBox();
    dockBounds ??= bounds;
    expect(bounds).toEqual(dockBounds);
    expect((await page.locator('.review-rating-measure').boundingBox())!.height).toBe(bounds!.height);
    const card = (await frame.boundingBox())!;
    expect(card.height).toBe(questionHeight);
    await waitForCardTurn(page);
    await page.getByRole('button', { name: 'Back to question' }).click();
    expect(await frame.boundingBox()).toEqual(card);
    await waitForCardTurn(page);
    await page.getByRole('button', { name: 'Back to answer' }).click();
    await expect(reference).toHaveCSS('font-size', example.referenceSize);
    expect(await frame.boundingBox()).toEqual(card);
  }
});

test('tablet and laptop cards share a height and center the answer pair on the card', async ({ page }) => {
  test.setTimeout(60_000);
  const examples = [
    { answer: 'The Sulu Sea', response: 'Sulu Sea', referenceSize: '28px', responseSize: '24px', source: null },
    {
      answer: 'The Sulu Sea',
      response: 'Sulu Sea',
      referenceSize: '28px',
      responseSize: '24px',
      source: 'Geography notes',
    },
    {
      answer: maxGeographyAnswer,
      response: maxGeographyResponse,
      referenceSize: '28px',
      responseSize: /^(20|22)px$/,
      source: 'Geography notes',
    },
    {
      answer: 'A group of islands.',
      response: 'Several islands\nClose to one another\nPart of the same group',
      referenceSize: '28px',
      responseSize: '22px',
      source: null,
    },
    {
      answer: 'A group of islands.',
      response:
        'Several islands\nClose to one another\nPart of the same group\nOften in the same sea\nSuch as the Philippines',
      referenceSize: '28px',
      responseSize: /^(20|22)px$/,
      source: null,
    },
  ];
  let example = examples[0]!;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'focus_learner' } }));
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      json: {
        totalCards: 1,
        availableCards: 1,
        dueCards: 1,
        newCards: 0,
        nextReviewDate: null,
        cards: [
          {
            id: '23',
            question: 'Which landform or waterway does this describe?',
            answer: example.answer,
            explanation: null,
            source: example.source,
            setTitle: 'Philippine geography',
            publisherName: 'Revue',
            contentVersion: 1,
            version: 0,
          },
        ],
      },
    }),
  );

  const frame = page.locator('.review-card-content > .review-card-frame');
  const face = frame.locator('.review-back');
  const reading = face.getByRole('region', { name: 'Answer', exact: true });
  const comparison = reading.locator('.review-answer-comparison');
  for (const { cardWidth, ...viewport } of [
    { width: 768, height: 1024, cardWidth: 640 },
    { width: 1440, height: 900, cardWidth: 704 },
  ]) {
    await page.setViewportSize(viewport);
    const expectedSize = { width: cardWidth, height: 480 };
    for (example of examples) {
      await page.goto('/review/set-1');
      const reveal = page.getByRole('button', { name: 'Show answer', exact: true });
      await expect(reveal).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      expect(await frame.boundingBox()).toMatchObject(expectedSize);
      await openAnswerField(page);
      await page.getByRole('textbox', { name: 'Your answer (optional)' }).fill(example.response);
      await reveal.click();
      await expectCenteredOnAnswerFace(face, comparison);
      const reference = reading.getByRole('heading', { name: example.answer, exact: true });
      await expect(reference).toHaveCSS('font-size', example.referenceSize);
      await expect(reference).toHaveCSS('font-weight', '700');
      await expect(reference).toHaveCSS('text-align', 'center');
      const response = reading.getByText(example.response, { exact: false }).last();
      await expect(response).toHaveCSS('font-size', example.responseSize);
      await expect(response).toHaveCSS('text-align', 'center');
      await expect(reading.getByText('Reference', { exact: true })).toHaveCSS('color', 'rgb(231, 245, 255)');
      await expect(face.locator('.review-strip')).toHaveCSS('border-block-end-width', '0px');
      const sections = comparison.locator(':scope > div');
      await expect(sections.last()).toHaveCSS('border-block-start-width', '1px');
      const upper = (await sections.first().boundingBox())!;
      const lower = (await sections.last().boundingBox())!;
      const area = (await reading.boundingBox())!;
      const above = upper.y - area.y;
      const below = area.y + area.height - lower.y - lower.height;
      expect(Math.abs(above - below)).toBeLessThan(1);
      expect(await frame.boundingBox()).toMatchObject(expectedSize);
      await expect(page.getByRole('button', { name: /^Good:/ })).toBeInViewport({ ratio: 1 });
      await waitForCardTurn(page);
      await page.getByRole('button', { name: 'Back to question' }).click();
      expect(await frame.boundingBox()).toMatchObject(expectedSize);
    }
  }
});

test('both reveal actions fit reference-only answers and keep the card stable when rereading', async ({ page }) => {
  const answers = [
    { text: 'Land surrounded by water on most sides.', fontSize: '28px' },
    {
      text: maxGeographyAnswer,
      fontSize: '24px',
    },
  ];
  let answer = answers[0]!.text;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 763 });
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'focus_learner' } }));
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      json: {
        totalCards: 1,
        availableCards: 1,
        dueCards: 1,
        newCards: 0,
        nextReviewDate: null,
        cards: [
          {
            id: '23',
            question: 'How would you describe this landform or waterway?',
            answer,
            explanation: null,
            source: 'Geography notes',
            setTitle: 'Philippine geography',
            publisherName: null,
            contentVersion: 1,
            version: 0,
          },
        ],
      },
    }),
  );

  const frame = page.locator('.review-card-content > .review-card-frame');
  const dock = page.locator('.review-dock');
  for (const { text, fontSize } of answers) {
    answer = text;
    for (const [action, nextControl] of [
      ['Show answer', /^Good:/],
      ['I don’t know', 'Finish batch'],
    ] as const) {
      await page.goto('/review/set-1');
      const reveal = page.getByRole('button', { name: action, exact: true });
      await expect(reveal).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const questionHeight = (await frame.boundingBox())!.height;
      await reveal.click();
      const reference = page.getByRole('heading', { name: answer, exact: true });
      await expect(reference).toHaveCSS('font-size', fontSize);
      await expectCenteredOnAnswerFace(frame.locator('.review-back'), reference);
      const card = (await frame.boundingBox())!;
      expect(card.height).toBe(questionHeight);
      await expect(dock.getByRole('button', { name: nextControl })).toBeInViewport({ ratio: 1 });
      await waitForCardTurn(page);
      await page.getByRole('button', { name: 'Back to question' }).click();
      expect(await frame.boundingBox()).toEqual(card);
      await waitForCardTurn(page);
      await page.getByRole('button', { name: 'Back to answer' }).click();
      await expect(reference).toHaveCSS('font-size', fontSize);
      expect(await frame.boundingBox()).toEqual(card);
    }
  }
});

for (const [revealAction, total, nextAction] of [
  ['I don’t know', 1, 'Finish batch'],
  ['I don’t know', 2, 'Next card'],
  ['Show answer', 2, 'Good'],
] as const) {
  test(`${revealAction} fades into ${nextAction} in the same panel`, async ({ page }) => {
    const card: StudyCard = {
      id: '23',
      question: 'What is a set?',
      answer: 'A collection with no duplicate elements.',
      explanation: null,
      memoryHook: null,
      source: null,
      setTitle: 'Collections',
      publisherName: null,
      contentVersion: 1,
      version: 0,
    };
    const cards = total === 1 ? [card] : [card, { ...card, id: '24' }];
    await page.setViewportSize({ width: 375, height: 667 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'focus_learner' } }));
    await page.route('**/api/v1/cards/due?*', (route) =>
      route.fulfill({
        json: { totalCards: total, availableCards: total, dueCards: total, newCards: 0, nextReviewDate: null, cards },
      }),
    );
    await page.goto('/review/set-1');
    const reveal = page.getByRole('button', { name: revealAction, exact: true });
    await expect(reveal).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    const handoff = await reveal.evaluate(async (button: HTMLButtonElement) => {
      const dock = button.closest<HTMLElement>('.review-dock')!;
      const before = dock.getBoundingClientRect();
      const label = button.textContent?.trim();
      const actionsSwapped = new Promise<void>((resolve) => {
        const observer = new MutationObserver(() => {
          if (!dock.classList.contains('review-dock-after-reveal')) return;
          observer.disconnect();
          resolve();
        });
        observer.observe(dock, { attributeFilter: ['class'] });
      });
      button.click();
      await actionsSwapped;
      const animations = dock.getAnimations({ subtree: true });
      for (const animation of animations) {
        animation.pause();
        animation.currentTime = 40;
      }
      const outgoing = [...dock.querySelectorAll('button')]
        .find((item) => item.textContent?.trim() === label)
        ?.closest<HTMLElement>('[inert][aria-hidden="true"]');
      const after = dock.getBoundingClientRect();
      const opacity = outgoing ? Number(getComputedStyle(outgoing).opacity) : 0;
      for (const animation of animations) animation.finish();
      return { opacity, bottomShift: Math.abs(after.bottom - before.bottom) };
    });

    expect(handoff.opacity).toBeGreaterThan(0);
    expect(handoff.opacity).toBeLessThan(1);
    expect(handoff.bottomShift).toBeLessThan(1);
    await expect(reveal).toHaveCount(0);
    await expect(page.getByRole('button', { name: nextAction, exact: false })).toBeVisible();
  });
}

test('Card details stays on the answer face and opens the combined details modal', async ({ page }, info) => {
  test.setTimeout(60_000);
  const memoryTipText = 'Picture an arrow through a membrane.';
  const explanation = 'Water moves across the membrane.\n\n'.repeat(45).trim();
  const card = {
    id: '23',
    question: 'What is osmosis?',
    answer: 'Water crosses a selectively permeable membrane.',
    explanation,
    memoryHook: memoryTipText,
    source: 'Biology notes: https://example.org/biology',
    setTitle: 'Biology review',
    publisherName: 'Revue',
    contentVersion: 1,
    version: 0,
  };
  let pauseSession = false;
  let resumeSession!: () => void;
  const sessionWait = new Promise<void>((resolve) => {
    resumeSession = resolve;
  });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/me') {
      if (pauseSession) await sessionWait;
      return route.fulfill({ json: { username: 'focus_learner' } });
    }
    if (path.split('?')[0] === '/api/v1/cards/due')
      return route.fulfill({
        json: { totalCards: 1, availableCards: 1, dueCards: 1, newCards: 0, nextReviewDate: null, cards: [card] },
      });
    return route.fulfill({ status: 404 });
  });
  const cardFrame = page.locator('[data-card-frame]');
  const questionLabel = cardFrame.locator('.review-front .review-strip p');
  const details = cardFrame.getByRole('button', { name: 'Card details', exact: true });
  const detailsDialog = page.getByRole('dialog', { name: 'Card details' });
  const source = cardFrame.getByRole('button', { name: 'Source', exact: true });
  try {
    for (const [width, height, enlarged] of [
      [375, 667, false],
      [390, 763, false],
      [768, 900, false],
      [1366, 900, false],
      [844, 390, false],
      [320, 568, true],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ reducedMotion: enlarged ? 'reduce' : 'no-preference' });
      await page.goto('/review/set-1');
      if (enlarged) await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await expect(questionLabel).toHaveText('Card 1 of 1');
      await expectStudyPillAligned(questionLabel);
      await expect(questionLabel).toHaveCSS('color', 'rgb(55, 48, 163)');
      await expect(cardFrame.locator('.review-front')).toHaveCSS('background-image', /^radial-gradient\(/);
      await expect(details).toHaveCount(0);
      await expect(source).toHaveCount(0);
      await expect(cardFrame.getByText('Published by Revue', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Show answer' }).press('Enter');
      await expect(page.getByRole('heading', { name: card.answer, exact: true })).toBeFocused();
      await expect(details).toBeVisible();
      await expect(detailsDialog).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Biology notes' })).toHaveCount(0);
      await waitForCardTurn(page);
      const answerFace = cardFrame.locator('.review-back');
      const answer = page.getByRole('heading', { name: card.answer, exact: true });
      const answerLabel = answerFace.locator('.review-strip p');
      await expect(answerLabel).toHaveText('Answer');
      await expectStudyPillAligned(answerLabel);
      await expect(answerFace).toHaveCSS('background-color', 'rgb(33, 27, 71)');
      await expect(answerFace).toHaveCSS('background-image', /^radial-gradient\(/);
      await expect(answerFace.locator('.review-strip')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await expect(answer).toHaveCSS('color', 'rgb(255, 255, 255)');
      await expect(details).toHaveCSS('color', 'rgb(255, 255, 255)');
      await expect(answerFace.getByRole('button', { name: 'Back to question' })).toHaveCSS(
        'color',
        'rgb(255, 255, 255)',
      );
      await expectCenteredOnAnswerFace(answerFace, answer);
      const frame = (await cardFrame.boundingBox())!;
      await details.press('Enter');
      await expect(detailsDialog).toHaveCSS('transition-duration', enlarged ? '0.16s' : '0s');
      await expect(detailsDialog.getByRole('button', { name: 'Close card details', exact: true })).toHaveCSS(
        'background-image',
        /^radial-gradient\(/,
      );
      await expect(detailsDialog.getByRole('link', { name: 'Biology notes' })).toBeVisible();
      await expect(detailsDialog.getByText(memoryTipText, { exact: true })).toBeVisible();
      await expect(detailsDialog.getByText(explanation, { exact: true })).toBeVisible();
      await expect(detailsDialog.getByRole('heading', { name: 'Tip to remember' })).toHaveCSS(
        'color',
        'rgb(24, 100, 171)',
      );
      await page.keyboard.press('Tab');
      await page.keyboard.press('End');
      await expect(detailsDialog.getByRole('link', { name: 'Biology notes' })).toBeInViewport({ ratio: 1 });
      expect(await detailsDialog.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
      await expect(detailsDialog.getByRole('button', { name: 'Close card details' })).toBeInViewport({ ratio: 1 });
      expect(await cardFrame.evaluate((element) => element.clientHeight)).toBe(Math.round(frame.height));
      await detailsDialog.getByRole('button', { name: 'Close card details' }).press('Enter');
      await expect(details).toBeFocused();
      await expect(detailsDialog).toHaveCount(0);

      await page.getByRole('button', { name: 'Back to question' }).press('Enter');
      await expect(questionLabel).toBeVisible();
      await expect(questionLabel).toHaveText('Card 1 of 1');
      await expectStudyPillAligned(questionLabel);
      await expect(source).toHaveCount(0);
      await expect(details).toHaveCount(0);
      await page.getByRole('button', { name: 'Back to answer' }).press('Enter');
      await expect(answer).toBeFocused();
      await expect(details).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: info.outputPath(`compact-review-${width}.png`), fullPage: true });
    }

    await details.press('Enter');
    await expect(detailsDialog).toBeVisible();
    pauseSession = true;
    await moveClockPastSessionReuse(page);
    const sessionRequest = page.waitForRequest('**/api/v1/me');
    await page.evaluate(() => {
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
    });
    await sessionRequest;
    await expect(detailsDialog).toHaveCount(0);
    resumeSession();
    await expect(details).toBeFocused();
  } finally {
    resumeSession();
  }
});

test('phones fit reference-only answers above the ratings and tablets keep the full size', async ({ page }, info) => {
  const shared = {
    id: '23',
    memoryHook: 'A short tip.',
    explanation: 'A short explanation.',
    source: null,
    setTitle: 'Science quick review',
    publisherName: null,
    contentVersion: 1,
    version: 0,
  };
  const cards = {
    short: {
      ...shared,
      question: 'What does a plant need for photosynthesis?',
      answer: 'Light energy, water and carbon dioxide.',
    },
    long: {
      ...shared,
      question: 'What is osmosis?',
      answer: 'Water moving across a selectively permeable membrane from lower to higher solute concentration.',
    },
    maximum: {
      ...shared,
      setTitle: 'Philippine geography',
      question: 'How is a strait different from an isthmus?',
      answer: maxGeographyAnswer,
    },
  };
  let card = cards.short;
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/me') return route.fulfill({ json: { username: 'phone_learner' } });
    if (path.split('?')[0] === '/api/v1/cards/due')
      return route.fulfill({
        json: { totalCards: 1, availableCards: 1, dueCards: 1, newCards: 0, nextReviewDate: null, cards: [card] },
      });
    return route.fulfill({ status: 404 });
  });
  for (const { width, height, answer, fontSize } of [
    { width: 375, height: 667, answer: 'short', fontSize: '28px' },
    { width: 360, height: 744, answer: 'long', fontSize: '24px' },
    { width: 390, height: 763, answer: 'long', fontSize: '24px' },
    { width: 768, height: 1024, answer: 'short', fontSize: '28px' },
    { width: 768, height: 1024, answer: 'maximum', fontSize: '28px' },
    { width: 1440, height: 900, answer: 'short', fontSize: '28px' },
    { width: 1440, height: 900, answer: 'maximum', fontSize: '28px' },
  ] as const) {
    card = cards[answer];
    await page.setViewportSize({ width, height });
    await page.goto('/review/set-1');
    const frame = page.locator('.review-card-content > .review-card-frame');
    await expect(frame).toBeVisible();
    const questionFrame = await frame.boundingBox();
    await page.getByRole('button', { name: 'Show answer' }).click();
    const heading = page.getByRole('heading', { name: card.answer, exact: true });
    await expect(heading).toBeFocused();
    await expect(heading).toHaveCSS('font-size', fontSize);
    const cardFrame = page.locator('[data-card-frame]');
    await waitForCardTurn(page);
    await expectCenteredOnAnswerFace(cardFrame.locator('.review-back'), heading);
    if (width === 768) {
      expect(questionFrame!.height).toBeGreaterThan(380);
      expect(await frame.boundingBox()).toEqual(questionFrame);
      const dock = (await page.locator('.review-dock').boundingBox())!;
      expect(dock.y).toBeGreaterThanOrEqual(questionFrame!.y + questionFrame!.height);
    }
    await expect(page.getByRole('button', { name: 'Card details' })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    for (const rating of [/^Missed:/, /^Hard:/, /^Good:/, /^Easy:/]) {
      await expect(page.getByRole('button', { name: rating })).toBeInViewport({ ratio: 1 });
    }
    await page.screenshot({ path: info.outputPath(`review-${width}x${height}-${answer}.png`) });
  }
});

test('long saved cards shrink their text on a small phone to stay above the ratings', async ({ page }) => {
  const shared = {
    id: '23',
    explanation: 'A short explanation.',
    memoryHook: null,
    source: null,
    setTitle: 'Commute',
    publisherName: null,
    contentVersion: 1,
    version: 0,
  };
  const longQuestion = {
    ...shared,
    question:
      'You leave home at 7:15 AM, the bus ride takes 45 minutes, and the walk from the corner takes 10 more. When do you arrive if traffic adds 15?',
    answer: '8:25 AM',
  };
  const longestAnswer = {
    ...shared,
    question: 'How is a strait different from an isthmus?',
    answer: maxGeographyAnswer,
  };
  let card = longQuestion;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'phone_learner' } }));
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      json: { totalCards: 1, availableCards: 1, dueCards: 1, newCards: 0, nextReviewDate: null, cards: [card] },
    }),
  );
  for (const example of [
    { card: longQuestion, width: 320, height: 568, questionSize: '20px', answerSize: '28px' },
    { card: longestAnswer, width: 320, height: 568, questionSize: '28px', answerSize: '18px' },
    { card: longQuestion, width: 390, height: 763, questionSize: '28px', answerSize: '28px' },
  ]) {
    card = example.card;
    await page.setViewportSize({ width: example.width, height: example.height });
    await page.goto('/review/set-1');
    const question = page.getByRole('heading', { name: card.question, exact: true });
    await expect(question).toHaveCSS('font-size', example.questionSize);
    await page.getByRole('button', { name: 'Show answer' }).click();
    await expect(page.getByRole('heading', { name: card.answer, exact: true })).toHaveCSS(
      'font-size',
      example.answerSize,
    );
    await expect(page.getByRole('button', { name: 'Card details' })).toBeInViewport({ ratio: 1 });
    const frame = (await page.locator('.review-card-content > .review-card-frame').boundingBox())!;
    const ratings = (await page.locator('.review-dock').boundingBox())!;
    expect(frame.y + frame.height).toBeLessThan(ratings.y);
  }

  await page.setViewportSize({ width: 320, height: 568 });
  await expect(page.locator('.review-front h2')).toHaveCSS('font-size', '20px');
  // WebKit can report the new size before the phone layout is back. This suite runs in Chromium, so the test does it.
  const hiddenRatings = page.locator('.review-rating-measure');
  await hiddenRatings.evaluate((element) => (element.style.display = 'none'));
  await page.setViewportSize({ width: 320, height: 564 });
  await expect(page.locator('.review-front h2')).toHaveCSS('font-size', '28px');
  await hiddenRatings.evaluate((element) => (element.style.display = ''));
  await expect(page.locator('.review-front h2')).toHaveCSS('font-size', '20px');
});

test('worst-case cards keep ratings reachable, read as paragraphs and open at their start', async ({ page }, info) => {
  const sentence = 'Water moves across the membrane toward the side with more dissolved particles. ';
  const shared = {
    id: '23',
    explanation: null,
    memoryHook: null,
    source: null,
    setTitle: 'Biology review',
    publisherName: null,
    contentVersion: 1,
    version: 0,
  };
  const longQuestion = sentence.repeat(6).trim();
  let card: StudyCard = {
    ...shared,
    question: longQuestion,
    answer: 'It swells and bursts.',
    explanation: sentence.repeat(12).trim(),
  };
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/me') return route.fulfill({ json: { username: 'worst_case_learner' } });
    if (path.split('?')[0] === '/api/v1/cards/due')
      return route.fulfill({
        json: { totalCards: 1, availableCards: 1, dueCards: 1, newCards: 0, nextReviewDate: null, cards: [card] },
      });
    return route.fulfill({ status: 404 });
  });
  const answerHeading = page.locator('[data-card-frame] > section').nth(1).locator('h2[tabindex="-1"]');

  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/review/set-1');
  await page.getByRole('button', { name: 'Show answer' }).click();
  const ratings = page.getByRole('group', { name: 'Rate your answer' });
  const details = page.getByRole('button', { name: 'Card details' });
  const reading = page.locator('.review-card-content');
  await expect(reading).toHaveCSS('overflow-y', 'auto');
  await reading.evaluate((element) => (element.scrollTop = element.scrollHeight));
  await waitForCardTurn(page);
  await details.click();
  const dialog = page.getByRole('dialog', { name: 'Card details' });
  await expect(dialog.getByText(card.explanation!.trim(), { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close card details' }).click();
  await expect(details).toBeFocused();
  expect(await reading.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(ratings).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('link', { name: 'Finish for now' })).toBeInViewport({ ratio: 1 });
  for (const rating of [/^Missed:/, /^Hard:/, /^Good:/, /^Easy:/]) {
    const button = page.getByRole('button', { name: rating });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport({ ratio: 1 });
  }

  card = { ...shared, question: longQuestion, answer: sentence.repeat(12).trim() };
  for (const [width, height, fontSize] of [
    [320, 568, '17px'],
    [768, 1024, '20px'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/review/set-1');
    await page.getByRole('button', { name: 'Show answer' }).click();
    await expect(answerHeading).toBeFocused();
    await expect(answerHeading).toHaveCSS('text-align', 'left');
    await expect(answerHeading).toHaveCSS('font-size', fontSize);
    await expect(page.locator('[data-card-frame]').getByText('Answer', { exact: true })).toBeInViewport();
    await page.screenshot({ path: info.outputPath(`review-paragraph-${width}.png`) });
    await waitForCardTurn(page);
    await page.getByRole('button', { name: 'Back to question' }).click();
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await page.getByRole('button', { name: 'Back to answer' }).press('Enter');
    await expect(answerHeading).toBeFocused();
  }

  card = { ...shared, question: '2 + 6?', answer: '8' };
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/review/set-1');
  const frame = page.locator('.review-card-content > .review-card-frame');
  await expect(frame).toHaveCSS('height', '276px');
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  const enlargedHeight = await frame.evaluate((element) => element.clientHeight);
  await page.getByRole('button', { name: 'Show answer' }).click();
  expect(await frame.evaluate((element) => element.clientHeight)).toBe(enlargedHeight);
});

for (const { questionLines, answerLines, motion, fits } of [
  { questionLines: 100, answerLines: 30, motion: 'no-preference', fits: false },
  { questionLines: 100, answerLines: 30, motion: 'reduce', fits: false },
  { questionLines: 11, answerLines: 8, motion: 'no-preference', fits: true },
] as const) {
  test(`phone reveal makes ${answerLines} answer lines readable after ${questionLines} question lines (${motion})`, async ({
    page,
  }) => {
    const card: StudyCard = {
      id: '23',
      question: Array<string>(questionLines).fill('Q').join('\n'),
      answer: Array<string>(answerLines).fill('A').join('\n'),
      explanation: null,
      memoryHook: null,
      source: null,
      setTitle: 'Review layout',
      publisherName: null,
      contentVersion: 1,
      version: 0,
    };
    await page.setViewportSize({ width: 320, height: 568 });
    await page.emulateMedia({ reducedMotion: motion });
    await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'focus_learner' } }));
    await page.route('**/api/v1/cards/due?*', (route) =>
      route.fulfill({
        json: { totalCards: 1, availableCards: 1, dueCards: 1, newCards: 0, nextReviewDate: null, cards: [card] },
      }),
    );
    await page.goto('/review/set-1');
    await page.getByRole('button', { name: 'Show answer' }).click();
    const answer = page.locator('[data-card-frame] .review-back h2');
    await expect(answer).toBeFocused();
    const bounds = await answer.evaluate(async (heading) => {
      const reading = heading.closest<HTMLElement>('.review-card-content')!;
      const review = reading.parentElement!;
      await Promise.all(review.getAnimations({ subtree: true }).map((animation) => animation.finished));
      const viewport = reading.getBoundingClientRect();
      const text = heading.getBoundingClientRect();
      return {
        start: text.top - viewport.top,
        end: viewport.bottom - text.bottom,
        firstLine: viewport.bottom - text.top - Number.parseFloat(getComputedStyle(heading).lineHeight),
      };
    });
    expect(bounds.start).toBeGreaterThanOrEqual(-1);
    expect(bounds.firstLine).toBeGreaterThanOrEqual(0);
    if (fits) expect(bounds.end).toBeGreaterThanOrEqual(-1);
  });
}

test('long answers size both faces before reveal and scroll with the page', async ({ page }) => {
  const sentence = 'Water moves across the membrane toward the side with more dissolved particles. ';
  const card = {
    id: '23',
    question: sentence.repeat(2).trim(),
    answer: sentence.repeat(5).trim(),
    explanation: null,
    memoryHook: null,
    source: null,
    setTitle: 'Biology review',
    publisherName: null,
    contentVersion: 1,
    version: 0,
  };
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/me') return route.fulfill({ json: { username: 'enlarged_text_learner' } });
    if (path.split('?')[0] === '/api/v1/cards/due')
      return route.fulfill({
        json: { totalCards: 1, availableCards: 1, dueCards: 1, newCards: 0, nextReviewDate: null, cards: [card] },
      });
    return route.fulfill({ status: 404 });
  });
  const frame = page.locator('.review-card-content > .review-card-frame');
  const showAnswer = page.getByRole('button', { name: 'Show answer' });
  const scrollsInside = (side: 'Question' | 'Answer') =>
    page.getByRole('region', { name: side, exact: true }).evaluate((area) => area.scrollHeight > area.clientHeight + 1);
  await page.emulateMedia({ reducedMotion: 'reduce' });

  for (const [width, height, textSize] of [
    [320, 568, '100%'],
    [375, 667, '100%'],
    [320, 568, '200%'],
    [390, 844, '200%'],
    [768, 1024, '100%'],
    [1440, 900, '200%'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/review/set-1');
    await page.evaluate((size) => (document.documentElement.style.fontSize = size), textSize);
    await expect(showAnswer).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expect(page.getByRole('heading', { name: card.answer })).toHaveCount(0);
    const initialHeight = await frame.evaluate((element) => element.clientHeight);
    expect(initialHeight).toBeGreaterThan(276);
    expect(await scrollsInside('Question'), `question at ${width} px`).toBe(false);
    await showAnswer.click();
    expect(await scrollsInside('Answer'), `answer at ${width} px`).toBe(false);
    expect(await frame.evaluate((element) => element.clientHeight)).toBe(initialHeight);
    const rating = page.getByRole('button', { name: /^Good:/ });
    await rating.scrollIntoViewIfNeeded();
    await expect(rating).toBeInViewport({ ratio: 1 });
    await page.getByRole('button', { name: 'Back to question' }).click();
    expect(await frame.evaluate((element) => element.clientHeight)).toBe(initialHeight);
    await page.getByRole('button', { name: 'Back to answer' }).click();
    expect(await frame.evaluate((element) => element.clientHeight)).toBe(initialHeight);
  }
});

// Controlled API timing exercises browser focus and inert behavior in the production frontend.
for (const { cardCount, focusExit } of [
  { cardCount: 1, focusExit: false },
  { cardCount: 2, focusExit: false },
  { cardCount: 2, focusExit: true },
]) {
  const target = cardCount === 1 ? 'completion' : 'next question';
  test(`a rating finishing during session verification ${focusExit ? 'keeps focus on the chosen exit' : `focuses the ${target}`}`, async ({
    page,
  }) => {
    const card = {
      id: '23',
      question: 'First question',
      answer: 'First answer',
      explanation: null,
      memoryHook: null,
      source: '',
      setTitle: 'Study set',
      publisherName: 'Revue',
      contentVersion: 1,
      version: 0,
    };
    let saved = false;
    let checkSession = false;
    let releaseSession!: () => void;
    let releaseRating!: () => void;
    const sessionWait = new Promise<void>((resolve) => {
      releaseSession = resolve;
    });
    const ratingWait = new Promise<void>((resolve) => {
      releaseRating = resolve;
    });
    let queueReads = 0;
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/v1/me') {
        if (checkSession) await sessionWait;
        return route.fulfill({ json: { username: 'focus_learner' } });
      }
      if (path === '/api/v1/auth/csrf') {
        return route.fulfill({
          json: { token: 'test-form-token', headerName: 'X-XSRF-TOKEN', username: 'focus_learner' },
        });
      }
      if (path.split('?')[0] === '/api/v1/cards/due') {
        queueReads += 1;
        const cards = cardCount === 1 ? [card] : [card, { ...card, id: '24', question: 'Second question' }];
        return route.fulfill({
          json: {
            totalCards: cardCount,
            availableCards: cardCount,
            dueCards: 0,
            newCards: saved ? cardCount - 1 : cardCount,
            nextReviewDate: saved ? '2026-11-15' : null,
            cards: saved ? cards.slice(1) : cards,
            topics: [],
          },
        });
      }
      if (path === '/api/v1/reviews/23') {
        const input = route.request().postDataJSON();
        await ratingWait;
        saved = true;
        return route.fulfill({
          json: {
            cardId: card.id,
            requestId: input.requestId,
            scheduleVersion: 1,
            reviewedAt: '2026-11-14T00:00:00Z',
            recommendedReviewDate: '2026-11-15',
            nextReviewDate: '2026-11-15',
          },
        });
      }
      return route.fulfill({ status: 404 });
    });
    try {
      await page.clock.setFixedTime(new Date());
      await page.goto('/review/set-1/start');
      await expect(page.getByRole('heading', { name: 'First question', exact: true })).toBeFocused();
      await page.getByRole('button', { name: 'Show answer' }).click();
      const ratingRequest = page.waitForRequest('**/api/v1/reviews/23');
      await page.getByRole('button', { name: /^Good:/ }).click();
      await ratingRequest;
      checkSession = true;
      await moveClockPastSessionReuse(page);
      const sessionRequest = page.waitForRequest('**/api/v1/me');
      await page.evaluate(() => {
        window.dispatchEvent(new Event('blur'));
        window.dispatchEvent(new Event('focus'));
      });
      await sessionRequest;
      await expect
        .poll(() =>
          page
            .locator('main h2')
            .first()
            .evaluate((element) => element.closest('[inert]') !== null),
        )
        .toBe(true);
      releaseRating();
      const heading = page
        .locator('h2:not(.card-light *)')
        .filter({ hasText: cardCount === 1 ? '1 card reviewed' : 'Second question' });
      await expect(heading).toBeVisible();
      await expect(heading).not.toBeFocused();
      const exit = page.getByRole('link', { name: 'Finish for now', exact: true });
      if (focusExit) await exit.focus();
      releaseSession();
      await expect
        .poll(() =>
          page
            .locator('main h2')
            .first()
            .evaluate((element) => element.closest('[inert]') !== null),
        )
        .toBe(false);
      await expect(focusExit ? exit : heading).toBeFocused();
      expect(queueReads).toBe(cardCount === 1 ? 3 : 1);
    } finally {
      releaseRating();
      releaseSession();
    }
  });
}

test('a long question that arrives during an account check starts at its first line', async ({ page }) => {
  const longText = 'Water moves toward the side with more dissolved particles. '.repeat(8).trim();
  const cards = ['23', '24'].map((id) => ({
    id,
    question: `Question ${id}. ${longText}`,
    answer: longText,
    explanation: null,
    memoryHook: null,
    source: '',
    setTitle: 'Biology',
    publisherName: 'Revue',
    contentVersion: 1,
    version: 0,
  }));
  let finishCheck = () => {};
  let finishRating = () => {};
  const checkFinished = new Promise<void>((resolve) => (finishCheck = resolve));
  const ratingFinished = new Promise<void>((resolve) => (finishRating = resolve));
  let checking = false;
  await page.route('**/api/v1/me', async (route) => {
    if (checking) await checkFinished;
    await route.fulfill({ json: { username: 'focus_learner' } });
  });
  await page.route('**/api/v1/auth/csrf', (route) =>
    route.fulfill({ json: { token: 'test-form-token', headerName: 'X-XSRF-TOKEN', username: 'focus_learner' } }),
  );
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      json: { totalCards: 2, availableCards: 2, dueCards: 2, newCards: 0, nextReviewDate: null, cards },
    }),
  );
  await page.route('**/api/v1/reviews/23', async (route) => {
    await ratingFinished;
    await route.fulfill({
      json: {
        cardId: '23',
        requestId: route.request().postDataJSON().requestId,
        scheduleVersion: 1,
        reviewedAt: '2026-11-14T00:00:00Z',
        recommendedReviewDate: '2026-11-15',
        nextReviewDate: '2026-11-15',
      },
    });
  });
  await page.setViewportSize({ width: 390, height: 763 });
  await page.goto('/review/set-1');
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await page.getByRole('button', { name: 'Show answer' }).click();
  const ratingRequest = page.waitForRequest('**/api/v1/reviews/23');
  await page.getByRole('button', { name: /^Good:/ }).click();
  await ratingRequest;
  const scrolledToRating = await page.evaluate(() => window.scrollY);
  expect(scrolledToRating, 'The rating buttons sit far below the answer').toBeGreaterThan(763);

  checking = true;
  await moveClockPastSessionReuse(page);
  const checkRequest = page.waitForRequest('**/api/v1/me');
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
  });
  await checkRequest;
  finishRating();
  const question = page.locator('[data-card-frame] h2:not(.card-light *)').filter({ hasText: 'Question 24.' });
  await expect(question).toBeVisible();
  finishCheck();

  await expect(question).toBeFocused();
  await expect.poll(async () => (await question.boundingBox())!.y).toBeGreaterThan(-1);
  expect((await question.boundingBox())!.y).toBeLessThan(763 / 2);
});
