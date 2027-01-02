import { randomUUID } from 'node:crypto';
import {
  test,
  wheelSwipe,
  pressAndPause,
  expect,
  openSignup,
  skipRecoveryEmail,
  moveClockPastSessionReuse,
  openAccount,
  openAnswerField,
  revealAndCheckTapsOnMissed,
  waitForCardTurn,
  PASSWORD,
} from './fixtures';
import type { Locator, Page } from '@playwright/test';
import { SIGNED_IN_HINT_KEY } from '../src/shared/navigation/signedInHint';

async function signup(page: import('@playwright/test').Page, signupUrl: string) {
  await openSignup(page, signupUrl);
  await page.getByLabel('Username', { exact: true }).fill(`review_${randomUUID().slice(0, 16)}`);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await skipRecoveryEmail(page);
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole('heading', { name: 'No cards to review yet' })).toBeVisible();
}

async function savedSetReviewPath(page: import('@playwright/test').Page) {
  await page.goto('/library');
  await page.getByRole('link', { name: 'Open Published test set' }).click();
  const start = page.getByRole('link', { name: 'Start review: Published test set', exact: true });
  await expect(start).toBeVisible();
  return (await start.getAttribute('href'))!;
}

// The page can still scroll after typing or flipping, so separate boundingBox calls can measure each element in a
// different frame.
async function boundsInOneFrame(...locators: import('@playwright/test').Locator[]) {
  await Promise.all(locators.map((locator) => expect(locator).toBeVisible()));
  const elements = await Promise.all(locators.map((locator) => locator.elementHandle()));
  return locators[0].page().evaluate(
    (nodes) =>
      nodes.map((node) => {
        const { x, y, width, height } = node!.getBoundingClientRect();
        return { x, y, width, height };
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
  await waitForCardTurn(card.page());
  await expect(card).not.toHaveAttribute('style', /height:/);
  return card.evaluate((element) => element.clientHeight);
}

test('saved review survives a lost response, exact retry, reload and removal @student-journey', async ({
  page,
  pilot,
}, info) => {
  pilot.addSaveableSet();
  await signup(page, pilot.signupUrl);
  await expect(page.getByRole('link', { name: 'Browse reviewers' })).toHaveAttribute('href', '/published');
  await page.screenshot({ path: info.outputPath('today-empty.png'), fullPage: true });
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await expect(page.getByText('Saved to your Library')).toBeVisible();
  await page.getByRole('link', { name: 'Revue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'No cards due today' })).toBeVisible();
  await page.getByRole('link', { name: 'Open Library' }).click();
  await page.getByRole('link', { name: 'Open Published test set' }).click();
  await page.getByRole('link', { name: 'Start review: Published test set' }).click();
  await expect(page.getByRole('heading', { name: 'Test question', exact: true })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Test answer', exact: true })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Rate your answer' })).toHaveCount(0);
  await page.getByText('Write an answer', { exact: false }).click();
  await page.getByLabel('Your answer (optional)').fill('private-browser-only-answer');
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(page.getByRole('heading', { name: 'Test answer', exact: true })).toBeFocused();
  const payloads: string[] = [];
  let lost = true;
  await page.route('**/api/v1/reviews/*', async (route) => {
    payloads.push(route.request().postData()!);
    const response = await route.fetch();
    if (lost) {
      lost = false;
      await route.abort('failed');
    } else await route.fulfill({ response });
  });
  await waitForCardTurn(page);
  await page.getByRole('button', { name: 'Back to question' }).click();
  await expect(page.getByRole('heading', { name: 'Test question', exact: true })).toBeFocused();
  await page.getByRole('button', { name: /^Good:/ }).click();
  await expect(page.getByRole('button', { name: 'Retry rating' })).toBeFocused();
  const queueRequests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/v1/cards/due') queueRequests.push(request.url());
  });
  await moveClockPastSessionReuse(page);
  const sessionRecheck = page.waitForResponse((response) => response.url().endsWith('/api/v1/me'));
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    Reflect.deleteProperty(document, 'visibilityState');
  });
  await sessionRecheck;
  expect(queueRequests).toHaveLength(0);
  await expect(page.getByRole('button', { name: 'Retry rating' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('review-unknown.png'), fullPage: true });
  await expect(page.getByText('1 card reviewed', { exact: true })).toHaveCount(0);
  await waitForCardTurn(page);
  await page.getByRole('button', { name: 'Back to answer' }).click();
  await expect(page.getByRole('button', { name: 'Retry rating' })).toBeVisible();
  await waitForCardTurn(page);
  await page.getByRole('button', { name: 'Back to question' }).click();
  await expect(page.getByText('private-browser-only-answer', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await page.getByRole('button', { name: 'Retry rating' }).click();
  await expect(page.getByRole('heading', { name: '1 card reviewed', exact: true })).toBeVisible();
  await expect(page.getByText('Review complete for Published test set', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('review-complete.png'), fullPage: true });
  await page.emulateMedia({ contrast: 'more' });
  await expect(page.locator('.review-completion-actions')).toHaveCSS('border-top-color', 'rgb(102, 116, 135)');
  await page.emulateMedia({ contrast: null });
  expect(payloads).toHaveLength(2);
  expect(payloads[1]).toBe(payloads[0]);
  expect(payloads[0]).not.toContain('private-browser-only-answer');
  await page.getByRole('link', { name: 'Back to Today', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Nice work today!', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Wins', exact: true }).click();
  await expect(page.getByText('1 day studied')).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Look back' })).toHaveAttribute(
    'aria-valuetext',
    'Today, 1 card still yours, 0 slipping away',
  );
  await expect(page.getByRole('heading', { name: 'Your first Ace is still face down' })).toBeVisible();
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await page.getByRole('link', { name: 'Open Published test set' }).click();
  await page.getByRole('button', { name: 'Reviewer settings' }).click();
  await page.getByRole('button', { name: 'Remove from Library', exact: true }).click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(
    page.getByText('Removed “Published test set” from your Library. Your progress is kept.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Saved reviewers', exact: true })).toHaveCount(0);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await expect(page.getByText('Saved to your Library')).toBeVisible();
  await page.getByRole('link', { name: 'Revue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Nice work today!', exact: true })).toBeVisible();
});

test('a short desktop review keeps Show answer and the ratings in view', async ({ page, pilot }) => {
  pilot.addSaveableSet();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signup(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await expect(page.getByText('Saved to your Library')).toBeVisible();
  const reviewPath = await savedSetReviewPath(page);

  for (const [width, height] of [
    [1366, 673],
    [1280, 633],
    [1024, 704],
    [1536, 730],
    [1440, 820],
    [1440, 840],
    [1440, 880],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(reviewPath);
    const showAnswer = page.getByRole('button', { name: 'Show answer', exact: true });
    await expect(showAnswer).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expect(showAnswer).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect((await page.locator('.review-card-content > .review-card-frame').boundingBox())!.width).toBe(704);
    await showAnswer.click();
    const ratings = page.getByRole('group', { name: 'Rate your answer' });
    await expect(ratings).toBeInViewport({ ratio: 1 });
    await expect(ratings.getByRole('button')).toHaveCount(4);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  }

  const tall = { width: 1366, height: 900 };
  const short = { width: 1366, height: 673 };
  await page.setViewportSize(tall);
  await page.goto(reviewPath);
  const frame = page.locator('.review-card-content > .review-card-frame');
  const showAnswer = page.getByRole('button', { name: 'Show answer', exact: true });
  await expect(frame).toHaveCSS('min-height', '480px');
  await page.setViewportSize(short);
  await expect(showAnswer).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await page.setViewportSize(tall);
  await expect(frame).toHaveCSS('min-height', '480px');
  await openAnswerField(page);
  await page.getByLabel('Your answer (optional)').fill('My answer before resizing.');
  await showAnswer.click();
  await expect(page.getByText('Your response', { exact: true })).toBeVisible();
  const ratings = page.getByRole('group', { name: 'Rate your answer' });
  await expect(ratings).toBeInViewport({ ratio: 1 });
  await page.setViewportSize(short);
  await expect(ratings).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('saved review ratings take taps once they have faded in, or at once with reduced motion', async ({
  page,
  pilot,
}) => {
  pilot.addSaveableSet();
  await signup(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await expect(page.getByText('Saved to your Library')).toBeVisible();
  const reviewPath = await savedSetReviewPath(page);
  await page.setViewportSize({ width: 390, height: 763 });

  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion });
    await page.goto(reviewPath);
    await expect(page.getByRole('button', { name: 'Show answer', exact: true })).toBeVisible();

    const tapsReachMissed = await revealAndCheckTapsOnMissed(page);
    expect(tapsReachMissed).toEqual({ beforeFadeEnds: reducedMotion === 'reduce', afterFadeEnds: true });
  }
});

test('review completion keeps one centered card and a focused exit while the next topic loads', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 390, height: 763 });
  pilot.addSaveableSet();
  await signup(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await expect(page.getByText('Saved to your Library')).toBeVisible();
  await page.goto(await savedSetReviewPath(page));

  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let failedRefresh: Promise<void> | undefined;
  await page.route('**/api/v1/cards/due?*', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.has('topic') || params.get('summaryOnly') !== 'true') {
      await route.continue();
      return;
    }
    if (failedRefresh) {
      await failedRefresh;
      await route.fulfill({ status: 503 });
      return;
    }
    await pending;
    const response = await route.fetch();
    const queue = await response.json();
    await route.fulfill({
      response,
      json: { ...queue, dueCards: 3, topics: [{ id: 'deck-1', title: 'Philippine geography', dueCards: 3 }] },
    });
  });

  try {
    await page.getByRole('button', { name: 'Show answer' }).click();
    await page.getByRole('button', { name: /^Good:/ }).click();
    await expect(page.getByText('Review complete for Published test set')).toBeVisible();
    const title = page.getByRole('heading', { name: 'Day 1 is yours!', exact: true });
    const back = page.getByRole('link', { name: 'Back to Today', exact: true });
    const completion = page.locator('.review-completion');
    const summary = completion.locator('.review-completion-summary');
    const distanceFromCenter = () =>
      completion.evaluate((card) => {
        const { top, height } = card.getBoundingClientRect();
        const pageTop = card.closest('.study-layout')!.getBoundingClientRect().top;
        return Math.abs(top + height / 2 - (pageTop + window.innerHeight) / 2);
      });
    await expect(title).toBeVisible();
    await expect(summary).not.toHaveAttribute('data-turning');
    await expect(completion).toHaveCSS('overflow', 'clip');
    await expect(summary).toHaveCSS('border-top-left-radius', '0px');
    await expect(summary).toHaveCSS('border-top-right-radius', '0px');
    const supportsSquircles = await page.evaluate(() => CSS.supports('corner-shape', 'squircle'));
    await expect(completion).toHaveCSS('border-radius', supportsSquircles ? '36px' : '20px');
    if (supportsSquircles) await expect(completion).toHaveCSS('corner-shape', 'superellipse(2)');
    await expect(back).toHaveCount(1);
    await back.focus();
    await expect.poll(distanceFromCenter).toBeLessThanOrEqual(1);

    release();
    const upNext = page.getByRole('region', { name: 'Up next' });
    const reviewNext = upNext.getByRole('link', { name: 'Review 3 cards' });
    await expect(reviewNext).toBeVisible();
    await expect.poll(distanceFromCenter).toBeLessThanOrEqual(1);
    await expect(completion).toHaveCount(1);
    await expect(completion).toHaveCSS('overflow', 'clip');
    await expect(title).toHaveCount(1);
    await expect(back).toHaveCount(1);
    await expect(back).toBeFocused();

    await reviewNext.focus();
    let finishRefresh!: () => void;
    let finishProfile!: () => void;
    failedRefresh = new Promise<void>((resolve) => {
      finishRefresh = resolve;
    });
    const checkingProfile = new Promise<void>((resolve) => {
      finishProfile = resolve;
    });
    await page.route('**/api/v1/me', async (route) => {
      await checkingProfile;
      await route.continue();
    });
    try {
      await moveClockPastSessionReuse(page);
      const recheck = page.waitForRequest((request) => request.url().endsWith('/api/v1/me'));
      await page.evaluate(() => {
        window.dispatchEvent(new Event('blur'));
        window.dispatchEvent(new Event('focus'));
        window.dispatchEvent(new Event('visibilitychange'));
      });
      await recheck;
      await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true);
      finishRefresh();
      await expect(page.getByText('Up next', { exact: true })).toHaveCount(0);
      finishProfile();
      await expect(back).toBeFocused();
      await expect(completion).toHaveCount(1);
    } finally {
      finishRefresh();
      finishProfile();
    }
  } finally {
    release();
  }
});

test('Wins gets the card colors that a background download lost during a review', async ({ page, pilot }) => {
  pilot.addSaveableSet();
  await signup(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await expect(page.getByText('Saved to your Library')).toBeVisible();
  const review = await savedSetReviewPath(page);
  const firstAce = { aces: 1, reachedOn: '2026-12-30' };
  await page.route('**/api/v1/me/aces', (route) =>
    route.fulfill({
      json: {
        ...{ today: '2026-12-30', count: 1, resting: 1, cardsStarted: 9, daysStudied: 40, firstAceExpected: false },
        ...{ milestones: [firstAce], cardsMissed: 0, jokersCaught: 0, bestJoker: null, longestMemory: null },
      },
    }),
  );
  const lost = page.waitForEvent('requestfailed', (request) => /\/foilShapes-.*\.css$/.test(request.url()));
  await page.route('**/assets/foilShapes-*.css', (route) => route.abort(), { times: 1 });
  await page.goto(review);
  await lost;

  await page.getByRole('button', { name: 'Show answer' }).click();
  await page.getByRole('button', { name: /^Good:/ }).click();
  await page.getByRole('link', { name: 'Back to Today', exact: true }).click();
  await page.getByRole('link', { name: 'Wins', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Wins', exact: true })).toBeVisible();
  await expect(page.locator('.ace-card').first()).not.toHaveCSS('background-image', 'none');
});

test('the day card and a milestone show once a day and leave the next deck’s button in view on short phones', async ({
  page,
}) => {
  const deck = 'PHARMACOLOGY: AUTONOMIC NERVOUS SYSTEM MEDICATIONS';
  const nextDeck = { id: 'deck-2', title: 'COMMUNITY HEALTH NURSING 2 FINALS: DENGUE, LEPTOSP', dueCards: 1143 };
  const summary = {
    ...{ totalCards: 1200, availableCards: 1200, dueCards: 0, newCards: 0, unintroducedCards: 0 },
    ...{ nextReviewDate: '2026-12-01' },
    ...{ topicTitle: deck, topics: [], newTopics: [], cards: [], studyDays: [{ date: '2026-11-30', studied: true }] },
  };
  const card = {
    ...{ id: '9', question: 'Which receptor?', answer: 'Beta 1.', setTitle: deck, contentVersion: 1, version: 0 },
    ...{ explanation: null, memoryHook: null, source: null, keyIdeas: [], publisherName: null },
  };
  let rated = false;
  let progress: object | null = null;
  let todayAnswers = Promise.resolve();
  let todayAfter = { ...summary, dueCards: nextDeck.dueCards, topics: [nextDeck] };
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'day_learner' } }));
  await page.route('**/api/v1/auth/csrf', (route) =>
    route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'test', username: 'day_learner' } }),
  );
  await page.route('**/api/v1/reviews/*', (route) => {
    rated = true;
    const { requestId } = route.request().postDataJSON();
    return route.fulfill({ json: { cardId: card.id, requestId, scheduleVersion: 1 } });
  });
  await page.route('**/api/v1/cards/due?*', async (route) => {
    const forTopic = new URL(route.request().url()).searchParams.has('topic');
    if (!rated) return route.fulfill({ json: { ...summary, dueCards: 1, cards: [card] } });
    if (forTopic) return route.fulfill({ json: { ...summary, daysStudied: 1078, progress } });
    await todayAnswers;
    return route.fulfill({ json: todayAfter });
  });

  async function rateOnlyCard() {
    rated = false;
    await page.goto('/review/deck-1');
    await page.getByRole('button', { name: 'Show answer' }).click();
    await page.getByRole('button', { name: /^Good:/ }).click();
  }
  async function finishReview() {
    await rateOnlyCard();
    await expect(page.locator('.day-card')).toContainText('1,078');
    await page.evaluate(() => document.fonts.ready);
  }
  const start = page.getByRole('link', { name: 'Start with 5' });

  for (const [width, height, title] of [
    [320, 568, 'Day 1,078 is yours!'],
    [360, 560, 'Nice work!'],
    [375, 667, 'Nice work!'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await finishReview();
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(page.locator('[data-turning]')).toHaveCount(0);
    const button = (await start.boundingBox())!;
    expect(button.y + button.height, `on ${width} × ${height}`).toBeLessThanOrEqual(height);
  }

  let answerToday!: () => void;
  todayAnswers = new Promise((resolve) => (answerToday = resolve));
  await finishReview();
  const cardSize = () => page.locator('.day-card').evaluate((dayCard) => (dayCard as HTMLElement).offsetHeight);
  const sizeBefore = await cardSize();
  answerToday();
  await expect(start).toBeVisible();
  expect(await cardSize(), 'the card keeps its size when Up next arrives late').toBe(sizeBefore);

  await page.evaluate(() => localStorage.removeItem('revue.shown-day-card.day_learner'));
  todayAfter = { ...summary, topics: [] };
  for (const [width, height, smallestWords] of [
    [320, 568, 200],
    [744, 1089, 400],
  ] as const) {
    await page.setViewportSize({ width, height });
    await finishReview();
    await expect(page.locator('.day-card-tag')).toHaveText('TueDec 1');
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    const words = (await page.locator('.review-completion-status').boundingBox())!;
    expect(words.width, `large text on ${width} × ${height}`).toBeGreaterThanOrEqual(smallestWords);
  }

  progress = {
    ...{ today: '2026-11-30', cards: 1200, keepers: 600, keepersBeforeToday: 599, aces: 25, acesBeforeToday: 24 },
    ...{ allAces: 100, allAcesBeforeToday: 99 },
  };
  todayAfter = { ...summary, dueCards: nextDeck.dueCards, topics: [nextDeck] };
  for (const [width, height] of [
    [320, 568],
    [375, 667],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => localStorage.removeItem('revue.shown-milestones.day_learner'));
    await finishReview();
    await expect(page.getByRole('heading', { name: '100 Aces!', exact: true })).toBeVisible();
    await expect(page.getByText('This deck turned gold too.')).toBeVisible();
    await expect(page.locator('[data-milestone-turning]')).toHaveCount(0);
    const button = (await start.boundingBox())!;
    expect(button.y + button.height, `with a milestone on ${width} × ${height}`).toBeLessThanOrEqual(height);
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  const wordsPastTheCard = await page
    .locator('.milestone-front p')
    .evaluate((words) => words.scrollWidth - words.clientWidth);
  expect(wordsPastTheCard, 'large text stays on the card').toBeLessThanOrEqual(0);
  await finishReview();
  await expect(page.getByRole('heading', { name: 'Nice work!', exact: true })).toBeVisible();

  await page.route('**/assets/DayCardStage-*.css', (route) => route.abort(), { times: 1 });
  await rateOnlyCard();
  await expect(page.getByRole('heading', { name: 'Nice work!', exact: true })).toBeVisible();
  await expect(page.locator('.review-celebration')).toBeVisible();
  await expect(page.locator('.day-card')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Back to Today' })).toBeVisible();
});

async function overlapsOnPath(path: import('@playwright/test').Locator) {
  return path.evaluate((scene) => {
    const lines = [
      ...scene.querySelectorAll(
        '.today-path-exam > *, .today-path-caption, .today-path-reviewed, .today-path-day:not([data-hides-words]) > *',
      ),
      ...scene.querySelectorAll('.today-path-day[data-hides-words] > b'),
    ];
    const words = lines.flatMap((line) => {
      const nodes = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      const boxes: DOMRect[] = [];
      while (nodes.nextNode()) {
        if (nodes.currentNode.parentElement?.closest('.sr-only')) continue;
        const text = document.createRange();
        text.selectNodeContents(nodes.currentNode);
        boxes.push(...text.getClientRects());
      }
      return boxes.filter((box) => box.width > 1).map((box) => ({ line, box }));
    });
    const shapes = [
      ...scene.querySelectorAll(
        '.today-marker, .today-marker-badge, .today-path-flag, .today-past-day, .today-day-ahead',
      ),
    ];
    const boxes = [...words, ...shapes.map((line) => ({ line, box: line.getBoundingClientRect() }))];
    const bounds = scene.getBoundingClientRect();
    const crossing = boxes.flatMap(({ line, box }, index) =>
      boxes
        .slice(index + 1)
        .filter(
          (other) =>
            !other.line.contains(line) &&
            !line.contains(other.line) &&
            box.left < other.box.right - 1 &&
            other.box.left < box.right - 1 &&
            box.top < other.box.bottom - 1 &&
            other.box.top < box.bottom - 1,
        )
        .map((other) => `${line.className.toString()} over ${other.line.className.toString()}`),
    );
    const outside = boxes.filter(({ box }) => box.left < bounds.left || box.right > bounds.right);
    return [...crossing, ...outside.map(({ line }) => `${line.className.toString()} outside`)];
  });
}

async function expectOnlyWordsToLightUp(page: Page, exam: Locator, context: string) {
  const isLit = () =>
    exam.evaluate((button) => getComputedStyle(button, '::after').backgroundColor !== 'rgba(0, 0, 0, 0)');
  const flag = (await page.locator('.today-path-flag').boundingBox())!;
  const lines = await exam.evaluate((button) => {
    const range = document.createRange();
    range.selectNodeContents(button);
    return [...range.getClientRects()]
      .filter((line) => line.width > 0)
      .map(({ x, y, width, height }) => ({ x, y, width, height }));
  });
  const [first] = lines;
  const wordsStart = Math.min(...lines.map((line) => line.x));
  for (const { x, y, width, height } of lines) {
    await page.mouse.move(x + width / 2, y + height / 2);
    await expect.poll(isLit, `words ${context}`).toBe(true);
  }
  const elsewhere = {
    'the flag': [flag.x + flag.width / 2, flag.y + flag.height / 2],
    'the sky beside the flag': [flag.x - 6, flag.y + flag.height / 2],
    'the sky beside the words': [wordsStart - 4, first.y + first.height / 2],
  };
  for (const [place, [x, y]] of Object.entries(elsewhere)) {
    await page.mouse.move(x, y);
    await expect.poll(isLit, `${place} ${context}`).toBe(false);
  }
  await page.mouse.click(flag.x + flag.width / 2, flag.y + flag.height / 2);
  const list = page.getByRole('dialog', { name: 'Quizzes and exams' });
  await expect(list, `the flag still opens the exams ${context}`).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  // After a key, the focus that returns here lights the words up too.
  await expect(exam).toBeFocused();
  await exam.blur();
}

test('the card for two exams on one day rests above the navigation on an iPhone 12', async ({ page }) => {
  let topics = ['Design Patterns and Clean Code', 'Networking', 'Databases', 'Statistics'];
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'path_learner' } }));
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      json: {
        topics: topics.map((title, index) => ({ id: `deck-${index}`, title, dueCards: 3 })),
        studyDays: [{ date: '2026-11-30', studied: true }],
        cards: [],
        totalCards: 40,
        availableCards: 40,
        dueCards: 3 * topics.length,
        newCards: 0,
        nextReviewDate: null,
      },
    }),
  );
  await page.route('**/api/v1/me/exams', (route) =>
    route.fulfill({
      json: {
        today: '2026-11-30',
        latestDate: '2027-11-30',
        exams: [
          {
            id: '00000000-0000-4000-8000-000000000000',
            name: 'Software Engineering',
            date: '2026-12-10',
            type: 'EXAM',
            daysLeft: 10,
            covers: ['deck-0'],
          },
          {
            id: '00000000-0000-4000-8000-000000000001',
            name: 'Networking',
            date: '2026-12-10',
            type: 'EXAM',
            daysLeft: 10,
            covers: ['deck-1'],
          },
        ],
        choices: [{ id: 'deck-0', title: topics[0], savedReviewer: false, paused: false, hasCards: true }],
        nearest: {
          date: '2026-12-10',
          newCards: { waiting: 210, startable: 200, dailyLimit: 20 },
          studyDone: null,
        },
        nextStartDay: null,
      },
    }),
  );
  await page.setViewportSize({ width: 390, height: 763 });
  await page.goto('/today');
  const navigation = page.getByRole('navigation', { name: 'Your workspace' });
  const examCard = page.locator('.today-status > *');
  const roomAboveNavigation = async () => {
    const [card, tabs] = await boundsInOneFrame(examCard, navigation);
    return tabs.y - card.y - card.height;
  };
  await expect(page.getByRole('button', { name: 'Show 3 more topics' })).toBeVisible();
  await expect.poll(roomAboveNavigation, 'with the other topics folded').toBeGreaterThan(0);
  topics = topics.slice(0, 2);
  await page.reload();
  await expect(page.getByRole('link', { name: 'Networking' })).toBeVisible();
  await expect.poll(roomAboveNavigation, 'with one more topic listed').toBeGreaterThan(0);
});

test('nothing on Today’s path overlaps from a small phone to a tablet, and Continue stays in view', async ({
  page,
}) => {
  const longestTitle = 'Pharmacology: autonomic nervous system medications';
  const names = ['Community Health Nursing 2 finals: dengue and leptospirosis', 'Biochemistry', 'Anatomy'];
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'path_learner' } }));
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      json: {
        topics: [{ id: 'deck-1', title: longestTitle, dueCards: 1144, examName: names[0] }],
        studyDay: 1203,
        studyDays: Array.from({ length: 30 }, (_, index) => ({
          date: `2026-11-${String(index + 1).padStart(2, '0')}`,
          studied: index !== 27,
        })),
        cards: [],
        totalCards: 1144,
        availableCards: 1144,
        dueCards: 1144,
        newCards: 0,
        nextReviewDate: null,
      },
    }),
  );
  const exams = names.map((name, index) => ({
    id: `00000000-0000-4000-8000-00000000000${index}`,
    name,
    date: '2026-12-05',
    type: 'EXAM',
    daysLeft: 5,
    covers: ['deck-1'],
  }));
  let shownExams = exams;
  let studyDone: { cards: number; days: number } | null = null;
  await page.route('**/api/v1/me/exams', (route) =>
    route.fulfill({
      json: {
        today: '2026-11-30',
        latestDate: '2027-11-30',
        exams: shownExams,
        choices: [{ id: 'deck-1', title: 'Cells', savedReviewer: false, paused: false, hasCards: true }],
        nearest: shownExams.length ? { date: shownExams[0].date, newCards: null, studyDone } : null,
        nextStartDay: null,
      },
    }),
  );
  await page.goto('/today');
  const path = page.getByRole('region', { name: 'Study days and next exam' });
  await expect(path.getByRole('button')).toContainText('5 days left');
  await page.evaluate(() => document.fonts.ready);
  const action = page.getByRole('link', { name: /^(Start with|Review)/ });
  const navigation = page.getByRole('navigation', { name: 'Your workspace' });
  const roomAboveNavigation = async () => {
    const [button, tabs] = await boundsInOneFrame(action, navigation);
    return tabs.y - button.y - button.height;
  };
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [390, 763],
    [667, 375],
    [744, 1089],
    [1032, 1332],
  ]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => overlapsOnPath(path), `on ${width} × ${height}`).toEqual([]);
    const highlightBesideExam = () =>
      path.getByRole('button').evaluate((button) => {
        const highlight = getComputedStyle(button, '::after');
        const start = button.getBoundingClientRect().left + Number.parseFloat(highlight.left);
        const words = [...button.querySelectorAll('b, .today-path-exam-text')].map((line) =>
          line.getBoundingClientRect(),
        );
        const wordsStart = Math.min(...words.map((line) => line.left));
        const wordsEnd = Math.max(...words.map((line) => line.right));
        return [wordsStart - start, start + Number.parseFloat(highlight.width) - wordsEnd].map(Math.round);
      });
    await expect.poll(highlightBesideExam, `highlight on ${width} × ${height}`).toEqual([12, 12]);
    await path.locator('.today-path-flag').scrollIntoViewIfNeeded();
    const flag = (await path.locator('.today-path-flag').boundingBox())!;
    const flagOpensExams = path
      .getByRole('button')
      .evaluate((button, at) => document.elementFromPoint(at.x, at.y) === button, {
        x: flag.x + flag.width / 2,
        y: flag.y + flag.height / 2,
      });
    expect(await flagOpensExams, `flag on ${width} × ${height}`).toBe(true);
    const besideFlag = path
      .getByRole('button')
      .evaluate((button, at) => document.elementFromPoint(at.x, at.y) === button, {
        x: flag.x - 6,
        y: flag.y + flag.height / 2,
      });
    expect(await besideFlag, `the sky beside the flag on ${width} × ${height}`).toBe(false);
    const takenByAnother = () =>
      path.evaluate((scene) =>
        [
          ...scene.querySelectorAll(
            '.today-path-day > b, .today-path-day-arrow, .today-path-exam b, .today-path-exam-text',
          ),
        ]
          .filter((words) => {
            const { x, y, width, height } = words.getBoundingClientRect();
            const hit = document.elementFromPoint(x + width / 2, y + height / 2);
            return hit?.closest('a, button') !== words.closest('a, button');
          })
          .map((words) => words.textContent || 'arrow'),
      );
    expect(await takenByAnother(), `taps on ${width} × ${height}`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.evaluate(() => window.scrollTo(0, 0));
    if (width < 640 || height > 600) await expect(action).toBeInViewport({ ratio: 1 });
    if (width < 640) await expect.poll(roomAboveNavigation, `on ${width} × ${height}`).toBeGreaterThanOrEqual(8);
  }

  for (const [width, height] of [
    [390, 763],
    [1440, 740],
  ]) {
    await page.setViewportSize({ width, height });
    await expectOnlyWordsToLightUp(page, path.getByRole('button'), `with a mouse on ${width} × ${height}`);
  }

  for (const saved of [exams.slice(0, 1), []]) {
    shownExams = saved;
    await page.reload();
    await page.evaluate(() => (document.documentElement.style.fontSize = '125%'));
    await expect(path.getByRole('button')).toContainText(saved.length ? '5 days left' : 'Add a quiz or exam date');
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 640 });
      await expect.poll(() => overlapsOnPath(path), `125% text on ${width}, ${saved.length} exams`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
  }
  shownExams = exams.map((exam) => ({ ...exam, date: '2026-11-30', daysLeft: 0 }));
  await page.setViewportSize({ width: 320, height: 568 });
  await page.reload();
  await expect(path.getByRole('button')).toContainText('Today');
  await expect.poll(() => overlapsOnPath(path), 'on exam day on the smallest phone').toEqual([]);

  studyDone = { cards: 1482, days: 112 };
  const reviewedCards = path.getByText('1,482 exam cards reviewed', { exact: true });
  for (const daysLeft of [1, 0]) {
    shownExams = exams.slice(0, 1).map((exam) => ({ ...exam, date: `2026-12-0${daysLeft}`, daysLeft }));
    await page.reload();
    await expect(reviewedCards).toBeVisible();
    for (const [width, height] of [
      [320, 568],
      [375, 553],
      [375, 667],
      [390, 763],
      [667, 375],
      [744, 1089],
      [1032, 1332],
      [1440, 740],
    ]) {
      const context = `the reviewed cards with ${daysLeft} days left on ${width} × ${height}`;
      await page.setViewportSize({ width, height });
      await expect.poll(() => overlapsOnPath(path), context).toEqual([]);
      const [line, scene] = await boundsInOneFrame(reviewedCards, path);
      expect(scene.y + scene.height - line.y - line.height, context).toBeGreaterThanOrEqual(7.5);
      if (width < 640) await expect.poll(roomAboveNavigation, context).toBeGreaterThanOrEqual(8);
    }
    await page.evaluate(() => (document.documentElement.style.fontSize = '125%'));
    await page.setViewportSize({ width: 320, height: 640 });
    await expect.poll(() => overlapsOnPath(path), 'the reviewed cards at 125% text').toEqual([]);
  }
  studyDone = null;
  await page.setViewportSize({ width: 320, height: 568 });
  shownExams = exams;
  await page.reload();
  await expect(path.getByRole('button')).toContainText('5 days left');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(() => document.documentElement.style.setProperty('--phone-left-inset', '48px'));
  const besideCutout = async () => {
    const { x, width } = (await path.boundingBox())!;
    return [x, width, await page.evaluate(() => document.documentElement.scrollWidth)];
  };
  await expect.poll(besideCutout, 'keeps clear of a camera cutout').toEqual([48, expect.any(Number), 844]);
  const card = (await page.locator('.today-review-card').boundingBox())!;
  const picture = (await path.boundingBox())!;
  expect([picture.x, picture.width], 'as wide as the review card').toEqual([card.x, card.width]);
  await page.evaluate(() => document.documentElement.style.removeProperty('--phone-left-inset'));

  await page.addStyleTag({ content: '.workspace-content { min-height: 150vh; }' });
  const tabs = page.getByRole('navigation', { name: 'Your workspace' });
  const pinnedParts = [
    page.getByRole('link', { name: 'Revue', exact: true }),
    tabs.getByRole('link', { name: 'Library', exact: true }),
    page.getByRole('heading', { name: 'Your review' }),
  ];
  const topOf = async (part: import('@playwright/test').Locator) => Math.round((await part.boundingBox())!.y);
  for (const [width, height] of [
    [744, 1089],
    [1032, 1332],
    [1376, 988],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    const atRest = await Promise.all([...pinnedParts, path].map(topOf));
    await page.evaluate(() => window.scrollTo({ top: 200, behavior: 'instant' }));
    const [logo, tab, title, scene] = atRest;
    await expect
      .poll(() => Promise.all([...pinnedParts, path].map(topOf)), `pinned on ${width} × ${height}`)
      .toEqual([logo, tab, title, scene - 200]);
  }
  await page.setViewportSize({ width: 390, height: 763 });
  const pinnedHeader = page.locator('.workspace-page-header');
  const softEdge = pinnedHeader.locator('> .pinned-fill');
  const softEdgeBelowHeader = async () => {
    const [header, fill] = await boundsInOneFrame(pinnedHeader, softEdge);
    return Math.round(fill.y + fill.height - header.y - header.height);
  };
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect.poll(softEdgeBelowHeader, 'leaves the exam clear before any scrolling').toBe(0);
  await page.evaluate(() => window.scrollTo({ top: 60, behavior: 'instant' }));
  await expect.poll(softEdgeBelowHeader, 'fades the path below the header').toBe(40);
  await expect(softEdge).toHaveCSS('mask-image', /^linear-gradient/);
  const covered = (await softEdge.boundingBox())!;
  expect([covered.x, covered.width], 'covers the path from edge to edge').toEqual([0, 390]);
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await expect(page.getByText('Day 1,203 · 1,144 cards due today', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Next exam', exact: true }).getByRole('button')).toContainText(
    '5 days left',
  );
  await expect(path.getByRole('button')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('the review card keeps its height when the exams load after the topics on a short phone', async ({ page }) => {
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'path_learner' } }));
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      json: {
        topics: [{ id: 'deck-1', title: 'Cells', dueCards: 9, examName: 'Biology midterm' }],
        studyDays: [{ date: '2026-11-30', studied: true }],
        cards: [],
        totalCards: 9,
        availableCards: 9,
        dueCards: 9,
        newCards: 0,
        nextReviewDate: null,
      },
    }),
  );
  let answerExams = () => {};
  const examsAreDue = new Promise<void>((resolve) => (answerExams = resolve));
  await page.route('**/api/v1/me/exams', async (route) => {
    await examsAreDue;
    const exam = { id: '00000000-0000-4000-8000-000000000000', name: 'Biology midterm', type: 'EXAM' };
    await route.fulfill({
      json: {
        today: '2026-11-30',
        latestDate: '2027-11-30',
        exams: [{ ...exam, date: '2026-12-05', daysLeft: 5, covers: ['deck-1'] }],
        choices: [{ id: 'deck-1', title: 'Cells', savedReviewer: false, paused: false, hasCards: true }],
        nearest: { date: '2026-12-05', newCards: null, studyDone: null },
        nextStartDay: null,
      },
    });
  });
  await page.setViewportSize({ width: 360, height: 600 });
  await page.goto('/today');
  const card = page.getByRole('region', { name: 'Up next' });
  await expect(card.getByText('Cells', { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const height = (await card.boundingBox())!.height;
  answerExams();
  await expect(card.getByText('For the exam in 5 days')).toBeVisible();
  expect((await card.boundingBox())!.height).toBe(height);
});

test('the review card fills the row on wide screens once the exams load without a card', async ({ page }) => {
  await page.addInitScript((key) => localStorage.removeItem(key), SIGNED_IN_HINT_KEY);
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'path_learner' } }));
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      json: {
        topics: [{ id: 'deck-1', title: 'Cells', dueCards: 9 }],
        studyDays: [{ date: '2026-11-30', studied: true }],
        cards: [],
        totalCards: 9,
        availableCards: 9,
        dueCards: 9,
        newCards: 0,
        nextReviewDate: null,
      },
    }),
  );
  const midterm = {
    id: '00000000-0000-4000-8000-000000000000',
    name: 'Biology midterm',
    date: '2026-12-05',
    type: 'EXAM',
    daysLeft: 5,
    covers: ['deck-1'],
  };
  let hasExam = true;
  let answerExams = () => {};
  await page.route('**/api/v1/me/exams', async (route) => {
    await new Promise<void>((resolve) => (answerExams = resolve));
    await route.fulfill({
      json: {
        today: '2026-11-30',
        latestDate: '2027-11-30',
        exams: hasExam ? [midterm, { ...midterm, id: '00000000-0000-4000-8000-000000000001', name: 'Lab exam' }] : [],
        choices: [{ id: 'deck-1', title: 'Cells', savedReviewer: false, paused: false, hasCards: true }],
        nearest: hasExam
          ? { date: midterm.date, newCards: { waiting: 58, startable: 50, dailyLimit: 10 }, studyDone: null }
          : null,
        nextStartDay: null,
      },
    });
  });
  const reviewCard = page.getByRole('region', { name: 'Up next' });
  const path = page.getByRole('region', { name: 'Study days and next exam' });
  const examFacts = page.locator('.today-status > *');
  const roomBesideReviewCard = async () => {
    const [card, scene] = await boundsInOneFrame(reviewCard, path);
    return scene.width - card.width;
  };
  for (const [width, height] of [
    [1032, 1332],
    [1376, 988],
  ]) {
    const context = `on ${width} × ${height}`;
    await page.setViewportSize({ width, height });
    hasExam = true;
    await page.goto('/today');
    await expect(reviewCard).toBeVisible();
    answerExams();
    await expect(examFacts).toBeVisible();
    await expect
      .poll(
        () => page.evaluate(() => localStorage.getItem('revue.exam-card-shown.path_learner')),
        'the browser remembers the exam card',
      )
      .toBe('1');

    await page.reload();
    await expect(reviewCard).toBeVisible();
    const beforeExams = await reviewCard.boundingBox();
    answerExams();
    await expect(examFacts).toBeVisible();
    expect(await reviewCard.boundingBox(), `stays in place beside an exam card ${context}`).toEqual(beforeExams);

    hasExam = false;
    await page.reload();
    await expect(reviewCard).toBeVisible();
    expect(await roomBesideReviewCard(), `expects the exam card again ${context}`).toBeGreaterThan(300);
    answerExams();
    await expect(path.getByRole('button', { name: /^Add a quiz or exam date/ })).toBeVisible();
    expect(await roomBesideReviewCard(), `leaves no empty space ${context}`).toBe(0);
  }
});

test('Start stays in view under Nice work today! with long names on phones', async ({ page }) => {
  const exam = { id: '00000000-0000-4000-8000-000000000000', type: 'EXAM', date: '2026-12-05', daysLeft: 5 };
  const longest = {
    title: 'PHARMACOLOGY: AUTONOMIC NERVOUS SYSTEM MEDICATIONS',
    examName: 'COMMUNITY HEALTH NURSING 2 COMPREHENSIVE FINALS: WEDNESDAY M',
  };
  const middling = { title: 'PHARMACOLOGY 2', examName: 'COMMUNITY HEALTH NURSING 2 COMPREHENSIVE' };
  let names = longest;
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'path_learner' } }));
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      json: {
        topics: [],
        newTopics: [{ id: 'deck-1', newCards: 10, ...names }],
        studyDays: [{ date: '2026-11-30', studied: true }],
        studyDay: 1203,
        cards: [],
        totalCards: 40,
        availableCards: 40,
        dueCards: 0,
        newCards: 10,
        unintroducedCards: 20,
        nextReviewDate: null,
      },
    }),
  );
  await page.route('**/api/v1/me/exams', (route) =>
    route.fulfill({
      json: {
        today: '2026-11-30',
        latestDate: '2027-11-30',
        exams: [{ ...exam, name: names.examName, covers: ['deck-1'] }],
        choices: [{ id: 'deck-1', title: names.title, savedReviewer: false, paused: false, hasCards: true }],
        nearest: { date: exam.date, newCards: null, studyDone: null },
        nextStartDay: null,
      },
    }),
  );
  const celebration = page.getByRole('region', { name: 'Nice work today!' });
  const navigation = page.getByRole('navigation', { name: 'Your workspace' });
  for (const [width, height, shown] of [
    [320, 568, longest],
    [360, 560, longest],
    [375, 553, longest],
    [375, 553, middling],
    [375, 640, longest],
    [375, 667, longest],
    [375, 728, middling],
    [360, 740, longest],
    [390, 763, longest],
  ] as const) {
    names = shown;
    await page.setViewportSize({ width, height });
    await page.goto('/today');
    await expect(
      celebration.getByText(height < 704 ? 'Next for the exam in 5 days:' : 'Scheduled reviews complete.'),
    ).toBeVisible();
    await expect(celebration).toContainText(names.title);
    await expect(page.getByRole('region', { name: 'Study days and next exam' }).getByText('5 days left')).toBeVisible();
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    });
    const start = (await celebration.getByRole('link', { name: 'Start with 5' }).boundingBox())!;
    const room = (await navigation.boundingBox())!.y - (start.y + start.height);
    expect(room, `on ${width} × ${height} with ${names.title}`).toBeGreaterThanOrEqual(8);
  }
});

test('the Wins page fits every screen, keeps its title in place, and its shelf follows a drag, the arrows and the keys', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'aces_learner' } }));
  await page.route('**/api/v1/me/study-settings', (route) => route.fulfill({ json: { dailyNewCardLimit: 10 } }));
  await page.route('**/api/v1/me/aces', (route) =>
    route.fulfill({
      json: {
        today: '2026-11-30',
        count: 3921,
        resting: 3104,
        cardsStarted: 4080,
        daysStudied: 1096,
        firstAceExpected: false,
        milestones: [1, 25, 100, 500, 1000, 2500].map((aces) => ({
          aces,
          reachedOn: '2025-11-30',
        })),
        cardsMissed: 2210,
        jokersCaught: 2140,
        bestJoker: {
          question: 'Which stage of cellular respiration makes the most energy, and where in the cell does it happen?',
          timesMissed: 12,
          caughtOn: '2025-11-09',
          daysBetweenReviews: 1041,
        },
        longestMemory: {
          question: 'What is the difference between mitosis and meiosis, and how many cells does each one make?',
          days: 1064,
        },
      },
    }),
  );
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/wins');
  const shelf = page.getByRole('region', { name: 'Milestones' });
  const nameplate = shelf.getByText('3,921 and counting');
  const front = shelf.locator('.ace-card:not([data-behind])');
  const resting = page.getByText('An Ace can rest for a month or more. 3,104 are resting now.');
  const joker = page.getByRole('heading', { name: 'How you bounce back' });
  const inPlace = [
    page.getByRole('link', { name: 'Help', exact: true }),
    page.getByRole('heading', { level: 1, name: 'Wins' }),
  ];
  const tops = () => Promise.all(inPlace.map(async (part) => (await part.boundingBox())!.y));
  for (const [width, height] of [
    [320, 568],
    [390, 763],
    [844, 390],
    [744, 1089],
    [1032, 1332],
    [1280, 720],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    const context = `${width} x ${height}`;
    if (height > 400) await expect(nameplate, context).toBeInViewport({ ratio: 1 });
    if (height > 400) await expect(resting, context).toBeInViewport({ ratio: 1 });
    if (width >= 390 && height > 600) await expect(joker, context).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), context).toBe(width);
    if (height > 400) {
      const atRest = await tops();
      const tall = await page.addStyleTag({ content: '.workspace-page { min-height: 200vh; }' });
      await page.evaluate(() => window.scrollTo({ top: 200, behavior: 'instant' }));
      await expect.poll(() => page.evaluate(() => window.scrollY), context).toBe(200);
      expect(await tops(), `${context} scrolled`).toEqual(atRest);
      await tall.evaluate((style) => style.parentNode!.removeChild(style));
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    }
  }

  await page.setViewportSize({ width: 390, height: 763 });
  const earlier = shelf.getByRole('button', { name: 'Earlier milestone' });
  const later = shelf.getByRole('button', { name: 'Later milestone' });
  await expect(front).toContainText('2,500');
  await earlier.click();
  await expect(front).toContainText('1,000');
  await earlier.press('Home');
  await expect(earlier).toHaveAttribute('aria-disabled', 'true');
  await expect(front.locator('b')).toHaveText('1');
  await later.press('End');
  await expect(front).toContainText('3,921');
  await expect(shelf.locator('.ace-plank')).toHaveText('The Queen of Hearts');
  await shelf.locator('.ace-card', { hasText: '1k' }).click({ position: { x: 12, y: 40 } });
  await expect(front).toContainText('1,000');
  await later.press('End');
  await expect(front).toContainText('3,921');
  const hand = (await shelf.locator('.ace-hand').boundingBox())!;
  await page.mouse.move(hand.x + hand.width / 2, hand.y + hand.height / 2);
  await page.mouse.down();
  await page.mouse.move(hand.x + hand.width / 2 + 120, hand.y + hand.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(front).not.toContainText('3,921');
  await expect(front).toHaveCount(1);
  await later.press('End');
  await expect(front).toContainText('3,921');
  const queen = (await front.boundingBox())!;
  await page.mouse.click(queen.x - 20, hand.y + hand.height - 5);
  await expect(front, 'a tap on the foot of a card brings it to the front').toContainText('2,500');

  await earlier.press('Home');
  for (let card = 0; card < 3; card++) await later.click();
  await expect(front).toContainText('500');
  const pageWidth = () => page.evaluate(() => document.documentElement.scrollWidth);
  await expect.poll(pageWidth, 'cards waiting past the edge must not widen the page').toBe(390);
  await later.press('End');
  await expect(front).toContainText('3,921');
  await page.mouse.move(hand.x + hand.width - 40, hand.y + hand.height / 2);
  await page.mouse.down();
  await page.mouse.move(hand.x - 160, hand.y + hand.height / 2, { steps: 8 });
  await expect(front, 'the last card keeps its words when pulled too far').toContainText('3,921');
  await page.mouse.up();
  await page.mouse.move(hand.x + hand.width / 2, hand.y + hand.height / 2);
  await expect(later).toHaveAttribute('aria-disabled', 'true');
  await shelf.evaluate((element) => {
    element.addEventListener('wheel', () =>
      requestAnimationFrame(() =>
        requestAnimationFrame((drawnAt) => {
          element.dataset.nudges = `${Number(element.dataset.nudges ?? 0) + 1}`;
          element.dataset.nudgedAt = `${drawnAt}`;
        }),
      ),
    );
  });
  const nudgeAndPause = async (nudge: number) => {
    await page.mouse.wheel(-40, 0);
    await expect(shelf).toHaveAttribute('data-nudges', `${nudge}`);
    const pauseIsOver = (element: HTMLElement) => performance.now() - Number(element.dataset.nudgedAt) > 300;
    await expect.poll(() => shelf.evaluate(pauseIsOver)).toBe(true);
  };
  await nudgeAndPause(1);
  await nudgeAndPause(2);
  await expect(later, 'an old nudge must not add to a new one').toHaveAttribute('aria-disabled', 'true');
  await wheelSwipe(shelf, [{ deltaX: -40 }, { deltaX: -40 }]);
  await expect(later, 'two nudges in a row show the card before').toHaveAttribute('aria-disabled', 'false');
  await later.press('End');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await later.press('Home');
  await expect(front.locator('b')).toHaveText('1');
  const jumped = await later.evaluate(async (button: HTMLElement) => {
    const shown = () => document.querySelector<HTMLElement>('.ace-card:not([data-behind])')!.style.transform;
    button.click();
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const atOnce = shown();
    await new Promise((resolve) => setTimeout(resolve, 200));
    return atOnce === shown();
  });
  expect(jumped, 'jumps to the next card with reduced motion').toBe(true);
  await expect(front.locator('b')).toHaveText('25');

  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await openAccount(page);
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('before the first Ace, the Wins page keeps its words and its way to Today above the navigation', async ({
  page,
}) => {
  const caughtJoker = {
    cardsStarted: 25,
    daysStudied: 16,
    firstAceExpected: true,
    cardsMissed: 8,
    jokersCaught: 6,
    bestJoker: {
      question:
        'A patient waded through floodwater five days ago. She has a fever and red eyes. What should you suspect?',
      timesMissed: 4,
      caughtOn: '2026-11-29',
      daysBetweenReviews: 11,
    },
  };
  const notStarted = {
    cardsStarted: 0,
    daysStudied: 0,
    firstAceExpected: true,
    cardsMissed: 0,
    jokersCaught: 0,
    bestJoker: null,
  };
  let learner: typeof caughtJoker | typeof notStarted = notStarted;
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'aces_learner' } }));
  await page.route('**/api/v1/me/aces', (route) =>
    route.fulfill({ json: { today: '2026-11-30', count: 0, milestones: [], longestMemory: null, ...learner } }),
  );
  const navigation = page.getByRole('navigation', { name: 'Your workspace' });
  const roomAboveNavigation = async (part: import('@playwright/test').Locator) => {
    const { y, height } = (await part.boundingBox())!;
    return (await navigation.boundingBox())!.y - (y + height);
  };
  const pageWidth = () => page.evaluate(() => document.documentElement.scrollWidth);

  for (const daysStudied of [0, 9]) {
    learner = { ...notStarted, daysStudied };
    for (const [width, height] of [
      [320, 568],
      [375, 667],
      [390, 763],
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto('/wins');
      const goToToday = page.getByRole('link', { name: 'Go to Today' });
      await expect(goToToday).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const room = await roomAboveNavigation(goToToday);
      expect(room, `on ${width} × ${height} after ${daysStudied} days`).toBeGreaterThanOrEqual(8);
    }
  }

  learner = caughtJoker;
  await page.goto('/wins');
  const rule = page.getByText('The first usually comes within a month.');
  await expect(rule).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
  expect(await roomAboveNavigation(rule), 'at the end of the page').toBeGreaterThanOrEqual(8);

  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await expect.poll(pageWidth, 'large text must not widen the page').toBe(320);

  await page.setViewportSize({ width: 744, height: 1089 });
  await page.goto('/wins');
  await expect(rule).toBeVisible();
  const cardHeight = (await page.locator('.first-ace-back').boundingBox())!.height;
  expect(cardHeight, 'a tall tablet has room for a large card').toBeGreaterThan(340);
});

test('the words of every Queen and King stay on their cards, dimmed and in color', async ({ page }) => {
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'aces_learner' } }));
  let count = 0;
  await page.route('**/api/v1/me/aces', (route) =>
    route.fulfill({
      json: {
        today: '2026-11-30',
        count,
        cardsStarted: 12_000,
        daysStudied: 1096,
        firstAceExpected: false,
        milestones: [2500, 4000, 5000, 7500, 10_000]
          .filter((aces) => aces <= count)
          .map((aces) => ({ aces, reachedOn: '2026-11-30' })),
        jokersCaught: 0,
        bestJoker: null,
        longestMemory: null,
      },
    }),
  );
  const front = page.locator('.ace-card:not([data-behind])');
  const room = () =>
    front.evaluate((card) => {
      const words = [...card.querySelectorAll('.royal-count, .royal-words')].map((line) => {
        const text = document.createRange();
        text.selectNodeContents(line);
        return text.getBoundingClientRect();
      });
      const { left, right } = card.getBoundingClientRect();
      return Math.min(...words.flatMap((line) => [line.left - left, right - line.right]));
    });
  for (const [aces, name, words] of [
    [3999, 'The Queen of Hearts', 'of 4,000 Aces'],
    [4000, 'The Queen of Hearts', '4,000'],
    [4999, 'The King of Aces', 'of 5,000 Aces'],
    [5000, 'The King of Aces', '5,000'],
    [7499, 'The Moon Queen', 'of 7,500 Aces'],
    [7500, 'The Moon Queen', '7,500'],
    [9999, 'The Sun King', 'of 10,000 Aces'],
    [10_000, 'The Sun King', '10,000'],
  ] as const) {
    count = aces;
    await page.goto('/wins');
    if (words.startsWith('of')) await page.getByRole('button', { name: 'Later milestone' }).press('End');
    await expect(front).toContainText(words);
    await expect(page.locator('.ace-plank')).toHaveText(name);
    for (const [width, height] of [
      [320, 568],
      [390, 763],
      [844, 390],
      [1280, 720],
    ]) {
      await page.setViewportSize({ width, height });
      await expect.poll(room, `${words} on ${width} x ${height}`).toBeGreaterThanOrEqual(6);
    }
  }
});

test('a drag past the Queens and Kings changes nothing that makes Safari redraw a card', async ({ page }) => {
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'aces_learner' } }));
  await page.route('**/api/v1/me/aces', (route) =>
    route.fulfill({
      json: {
        today: '2026-11-30',
        count: 5040,
        cardsStarted: 6000,
        daysStudied: 420,
        firstAceExpected: false,
        milestones: [100, 500, 1000, 2500, 4000, 5000].map((aces) => ({ aces, reachedOn: '2026-11-30' })),
        jokersCaught: 0,
        bestJoker: null,
        longestMemory: null,
      },
    }),
  );
  await page.setViewportSize({ width: 390, height: 763 });
  await page.goto('/wins');
  const front = page.locator('.ace-card:not([data-behind])');
  await expect(front).toContainText('5,000');
  const redrawingStyles = () =>
    page.locator('.royal-card').evaluateAll((cards: HTMLElement[]) =>
      cards.map(({ style }) => ({
        zIndex: style.zIndex,
        visibility: style.visibility,
        isAtAnEnd: ['0', '1'].includes(style.opacity),
      })),
    );
  const onTop = () =>
    front.evaluate((card) => {
      const { x, y, width, height } = card.getBoundingClientRect();
      return document.elementFromPoint(x + width / 2, y + height / 2) === card;
    });
  const atRest = await redrawingStyles();
  expect(atRest).toHaveLength(3);
  const hand = (await page.locator('.ace-hand').boundingBox())!;
  const middle = hand.y + hand.height / 2;
  await page.mouse.move(hand.x + 60, middle);
  await page.mouse.down();
  for (const [pulled, words] of [
    [75, '4,000'],
    [145, '2,500'],
    [215, '1,000'],
  ] as const) {
    await page.mouse.move(hand.x + 60 + pulled, middle, { steps: 5 });
    await expect(front).toContainText(words);
    expect(await redrawingStyles(), `with ${words} in front`).toEqual(atRest);
    expect(await onTop(), `${words} on top`).toBe(true);
  }
  await page.mouse.up();
  await expect.poll(redrawingStyles, 'the stacking for browsers that ignore depth follows at rest').not.toEqual(atRest);
  expect(await onTop()).toBe(true);
});

test('a very long number stays on its card, and a second failed try keeps the focus on Try again', async ({ page }) => {
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'aces_learner' } }));
  let answers = false;
  let reads = 0;
  await page.route('**/api/v1/me/aces', (route) => {
    reads++;
    return answers
      ? route.fulfill({
          json: {
            today: '2026-11-30',
            count: 57_521,
            cardsStarted: 58_000,
            daysStudied: 1096,
            firstAceExpected: false,
            milestones: [4000, 5000, 7500, 10_000, 57_500].map((aces) => ({ aces, reachedOn: '2026-11-30' })),
            jokersCaught: 0,
            bestJoker: null,
            longestMemory: null,
          },
        })
      : route.fulfill({ status: 503 });
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/wins');
  const tryAgain = page.getByRole('button', { name: 'Try again' });
  await tryAgain.press('Enter');
  await expect.poll(() => reads).toBe(2);
  await expect(tryAgain).toBeFocused();
  answers = true;
  await tryAgain.press('Enter');
  const front = page.locator('.ace-card:not([data-behind])');
  const number = front.locator('.ace-card-front b');
  await expect(number).toHaveText('57,500');
  for (const [width, height] of [
    [320, 568],
    [390, 763],
    [844, 390],
    [1280, 720],
  ]) {
    await page.setViewportSize({ width, height });
    const room = () =>
      number.evaluate((words) => {
        const text = document.createRange();
        text.selectNodeContents(words);
        return words.closest('.ace-card')!.getBoundingClientRect().right - text.getBoundingClientRect().right;
      });
    await expect.poll(room, `${width} x ${height}`).toBeGreaterThanOrEqual(8);
  }

  await page.getByRole('button', { name: 'Later milestone' }).click();
  await expect(page.locator('.ace-plank')).toHaveText('The Queen of Hearts');
  await page.setViewportSize({ width: 366, height: 763 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '150%';
  });
  const roomBesideHerName = () =>
    page.locator('.ace-plank').evaluate((plank) => {
      const name = document.createRange();
      name.selectNodeContents(plank.querySelector('p')!);
      const { left, right } = name.getBoundingClientRect();
      const [earlier, later] = [...plank.querySelectorAll('svg')].map((arrow) => arrow.getBoundingClientRect());
      return Math.min(left - earlier.right, later.left - right);
    });
  await expect.poll(roomBesideHerName, 'large text keeps her name off the arrows').toBeGreaterThan(0);
});

test('the Queen’s rim turns only while she is in front, and stays still with reduced motion', async ({ page }) => {
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'aces_learner' } }));
  await page.route('**/api/v1/me/aces', (route) =>
    route.fulfill({
      json: {
        today: '2026-11-30',
        count: 4000,
        cardsStarted: 4300,
        daysStudied: 400,
        firstAceExpected: false,
        milestones: [2500, 4000].map((aces) => ({ aces, reachedOn: '2026-11-30' })),
        jokersCaught: 0,
        bestJoker: null,
        longestMemory: null,
      },
    }),
  );
  const turning = () =>
    page
      .locator('[data-finish="queen"] .royal-rim-colors')
      .evaluate((colors) => colors.getAnimations().map((animation) => animation.playState));
  await page.goto('/wins');
  await expect(page.locator('.ace-plank')).toHaveText('The Queen of Hearts');
  await expect.poll(turning).toEqual(['running']);
  await page.getByRole('button', { name: 'Earlier milestone' }).click();
  await expect.poll(turning).toEqual(['paused']);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(turning).toEqual([]);
});

test('an earned Queen or King leans toward the mouse only while it is on the card, and never with reduced motion', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'aces_learner' } }));
  await page.route('**/api/v1/me/aces', (route) =>
    route.fulfill({
      json: {
        today: '2026-11-30',
        count: 4100,
        cardsStarted: 4300,
        daysStudied: 400,
        firstAceExpected: false,
        milestones: [2500, 4000].map((aces) => ({ aces, reachedOn: '2026-11-30' })),
        jokersCaught: 0,
        bestJoker: null,
        longestMemory: null,
      },
    }),
  );
  await page.goto('/wins');
  await expect(page.locator('.ace-plank')).toHaveText('The Queen of Hearts');
  const queen = page.locator('[data-finish="queen"]');
  const colors = queen.locator('.royal-foil-colors');
  await expect(page.locator('[data-finish="king"] .royal-foil'), 'a dimmed King has no foil').toHaveCount(0);
  const colorsAtRest = await colors.getAttribute('style');
  const { x, y, width, height } = (await queen.boundingBox())!;
  const pointAtHerLeft = () => page.mouse.move(x + width * 0.15, y + height * 0.5, { steps: 3 });
  await pointAtHerLeft();
  await expect(queen).toHaveAttribute('style', /rotateY\(-/);
  await expect(colors).not.toHaveAttribute('style', colorsAtRest!);
  const hand = (await page.locator('.ace-hand').boundingBox())!;
  for (const [place, besideHer] of [
    ['on an earlier card', { x: x - 20, y: y + height * 0.5 }],
    ['above her', { x: x + width * 0.15, y: hand.y + 2 }],
  ] as const) {
    await page.mouse.move(besideHer.x, besideHer.y, { steps: 3 });
    await expect(queen, `she rests while the mouse is ${place}`).not.toHaveAttribute('style', /rotateY/);
    await pointAtHerLeft();
    await expect(queen).toHaveAttribute('style', /rotateY\(-/);
  }
  await page.mouse.move(2, 2);
  await expect(queen).not.toHaveAttribute('style', /rotateY/);
  await expect(colors).toHaveAttribute('style', colorsAtRest!);
  await pointAtHerLeft();
  await page.mouse.down();
  await page.mouse.move(x + width * 0.3, y + height * 0.5, { steps: 4 });
  await expect(queen).toHaveAttribute('style', /rotateY\(-/);
  await page.mouse.move(x + width * 0.3, hand.y + hand.height + 60, { steps: 4 });
  await expect(queen, 'she rests when a drag slides below her').not.toHaveAttribute('style', /rotateY/);
  await page.mouse.up();
  await pointAtHerLeft();
  await expect(queen).toHaveAttribute('style', /rotateY\(-/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await pointAtHerLeft();
  await expect(queen).not.toHaveAttribute('style', /rotateY/);
  await expect(colors).toHaveAttribute('style', colorsAtRest!);
});

test('an earned card still finds the mouse after the page scrolls, and follows only the first finger', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'aces_learner' } }));
  await page.route('**/api/v1/me/aces', (route) =>
    route.fulfill({
      json: {
        today: '2026-11-30',
        count: 4100,
        cardsStarted: 4300,
        daysStudied: 400,
        firstAceExpected: false,
        milestones: [2500, 4000].map((aces) => ({ aces, reachedOn: '2026-11-30' })),
        jokersCaught: 0,
        bestJoker: null,
        longestMemory: null,
      },
    }),
  );
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/wins');
  await expect(page.locator('.ace-plank')).toHaveText('The Queen of Hearts');
  const queen = page.locator('[data-finish="queen"]');
  const { x, width } = (await queen.boundingBox())!;
  const hand = (await page.locator('.ace-hand').boundingBox())!;
  const middle = { x: x + width / 2, y: hand.y + hand.height / 2 };
  const leanUp = () =>
    queen.evaluate((card) => Math.abs(Number(/rotateX\((-?[\d.]+)deg/.exec(card.style.transform)?.[1] ?? 0)));
  await page.mouse.move(middle.x, middle.y - 40);
  await expect.poll(leanUp).toBeGreaterThan(1);
  await page.evaluate(() => window.scrollBy({ top: 60, behavior: 'instant' }));
  expect(await page.evaluate(() => window.scrollY)).toBe(60);
  await page.mouse.move(middle.x, middle.y - 60);
  await expect.poll(leanUp).toBeLessThan(1);

  const touch = (pointerId: number, isPrimary: boolean, clientX: number) =>
    page.locator('.ace-hand').dispatchEvent('pointermove', { pointerId, isPrimary, clientX, clientY: middle.y - 60 });
  await touch(1, true, middle.x + 40);
  await expect(queen).toHaveAttribute('style', /rotateY\([5-9]/);
  await touch(2, false, middle.x - 60);
  await page.locator('.ace-hand').dispatchEvent('pointerleave', { pointerId: 2, isPrimary: false });
  await page.evaluate(async () => {
    for (let frame = 0; frame < 20; frame++) await new Promise(requestAnimationFrame);
  });
  await expect(queen).toHaveAttribute('style', /rotateY\([5-9]/);
  await page.locator('.ace-hand').dispatchEvent('pointerleave', { pointerId: 1, isPrimary: true });
  await expect(queen).not.toHaveAttribute('style', /rotateY/);
  await touch(2, false, middle.x - 40);
  await expect(queen, 'it leans while a thumb rests elsewhere on the page').toHaveAttribute('style', /rotateY\(-[5-9]/);
});

test('Today puts the path above the review card, and the review card fills the row when nothing sits beside it', async ({
  page,
  pilot,
}, info) => {
  const title = 'Cell transport and membrane transport mechanisms';
  const topics = [
    { id: 'set-1', title: 'Science quick review', dueCards: 2 },
    { id: 'deck-1', title, dueCards: 7 },
    { id: 'deck-2', title: 'History', dueCards: 1 },
    { id: 'deck-4', title: 'Geometry', dueCards: 4 },
  ];
  await page.route('**/assets/*.woff2', (route) => route.abort('failed'));
  await signup(page, pilot.signupUrl);
  await page.route('**/api/v1/cards/due*', (route) =>
    route.fulfill({
      json: {
        topics,
        continuation: new URL(route.request().url()).searchParams.has('pausedTopic')
          ? { topicTitle: 'Data structures and the algorithms that use them every day', dueCards: 0, newCards: 6 }
          : null,
        studyDays: Array.from({ length: 7 }, (_, index) => ({
          date: `2026-11-${11 + index}`,
          studied: [2, 4, 6].includes(index),
        })),
        cards: [],
        totalCards: 14,
        availableCards: 14,
        dueCards: 14,
        newCards: 0,
        nextReviewDate: null,
      },
    }),
  );
  await page.reload();
  const firstAction = page.getByRole('link', { name: 'Review 2 cards' });
  const path = page.getByRole('region', { name: 'Study days and next exam' });
  const days = path.getByRole('list', { name: 'Recent study days' });
  const next = page.getByRole('region', { name: 'Up next' });
  const others = next.getByRole('list', { name: 'Other topics' });
  await expect(firstAction).toHaveAttribute('href', '/review/set-1');

  await page.setViewportSize({ width: 1376, height: 988 });
  let answerExams = () => {};
  const examsAnswered = new Promise<void>((resolve) => (answerExams = resolve));
  await page.route('**/api/v1/me/exams', async (route) => {
    await examsAnswered;
    await route.fulfill({
      json: {
        today: '2026-11-17',
        latestDate: '2027-11-17',
        exams: [],
        choices: [{ id: 'deck-1', title, savedReviewer: false, paused: false, hasCards: true }],
        nearest: null,
        nextStartDay: null,
      },
    });
  });
  await page.reload();
  await expect(firstAction).toBeVisible();
  const beforeExams = await firstAction.boundingBox();
  answerExams();
  await expect(path.getByRole('button', { name: /^Add a quiz or exam date/ })).toBeVisible();
  expect(await firstAction.boundingBox(), 'stays in place when the exams arrive late').toEqual(beforeExams);
  const [lateCard, lateScene] = await boundsInOneFrame(next, path);
  expect(lateCard.width, 'fills the row when the exams arrive late').toBe(lateScene.width);
  await page.unroute('**/api/v1/me/exams');

  const sizes = [
    [320, 568],
    [375, 667],
    [390, 844],
    [744, 1133],
    [1032, 1376],
    [1440, 900],
  ] as const;
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.reload();
    await page.evaluate(() => document.fonts.ready);
    const card = (await next.boundingBox())!;
    const scene = (await path.boundingBox())!;
    expect(scene.y + scene.height).toBeLessThanOrEqual(card.y + 16);
    expect([scene.x, scene.width]).toEqual([card.x, card.width]);
    await expect(firstAction).toBeInViewport({ ratio: 1 });
    await expect(days.locator('li')).toHaveCount(7);
    if (width >= 640) await expect(others.getByRole('link')).toHaveCount(1);
    else await expect(others).toHaveCount(0);
    await page.screenshot({ path: info.outputPath(`today-${width}.png`), fullPage: true });
    await next.getByRole('button', { name: `Show ${width >= 640 ? 2 : 3} more topics`, exact: true }).click();
    await expect(others.getByRole('link')).toHaveCount(3);
    await expect(others.getByRole('link', { name: title })).toHaveAttribute('href', '/review/deck-1');
    await expect(others.getByRole('link', { name: 'Science quick review' })).toHaveCount(0);
    for (const row of await others.getByRole('link').all())
      expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    if (width >= 640) {
      const listStart = (await others.boundingBox())!.x;
      expect((await next.getByRole('heading', { name: 'Other topics' }).boundingBox())!.x).toBeCloseTo(listStart, 0);
      expect((await others.getByText(title).boundingBox())!.x).toBeCloseTo(listStart, 0);
    }
  }

  const { username } = await (await page.request.get('/api/v1/me')).json();
  await page.evaluate((learner) => localStorage.setItem(`revue.paused-review.${learner}`, 'deck-3'), username);
  const continuation = page.getByRole('region', { name: 'Continue review' });
  const upNext = continuation.getByRole('list', { name: 'Up next' });
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.reload();
    await expect(continuation).toBeVisible();
    await expect(next).toHaveCount(0);
    await expect(firstAction).toHaveCount(0);
    const resume = continuation.getByRole('link', { name: 'Continue', exact: true });
    await expect(resume).toBeInViewport({ ratio: 1 });
    expect((await resume.boundingBox())!.height).toBe(48);
    if (width >= 640) {
      await expect(upNext.getByRole('link')).toHaveCount(1);
      await expect(continuation.getByRole('button', { name: 'Show 3 more topics', exact: true })).toBeVisible();
    } else {
      await expect(upNext).toHaveCount(0);
      await expect(continuation.getByRole('button', { name: 'Show 4 more topics', exact: true })).toBeVisible();
    }
  }

  await page.setViewportSize({ width: 320, height: 568 });
  await page.reload();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  const fold = continuation.getByRole('button', { name: 'Show 4 more topics', exact: true });
  const folded = continuation.getByRole('link', { name: 'History' });
  await expect(folded).toBeHidden();
  expect((await fold.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await fold.press('Enter');
  await expect(folded).toBeVisible();
  await expect(folded).toHaveAttribute('href', '/review/deck-2');
  const fewer = continuation.getByRole('button', { name: 'Show fewer topics' });
  await expect(continuation.getByRole('link', { name: 'Science quick review' })).toBeFocused();
  await expect(fewer).toHaveAttribute('aria-expanded', 'true');
  expect((await fewer.boundingBox())!.y).toBeGreaterThan((await folded.boundingBox())!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.screenshot({ path: info.outputPath('today-320-enlarged.png'), fullPage: true });

  topics.splice(2);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  const foldOnPhonesOnly = continuation.getByRole('button', { name: 'Show 2 more topics', exact: true });
  await foldOnPhonesOnly.focus();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(foldOnPhonesOnly).toHaveCount(0);
  await expect(upNext.getByRole('link').last()).toBeFocused();
});

const withVisibleScrollbars = test.extend({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test('the optional answer starts open on tablets and closed on phones', async ({ page, pilot }) => {
  pilot.addSaveableSet();
  await signup(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await expect(page.getByText('Saved to your Library')).toBeVisible();
  const reviewPath = await savedSetReviewPath(page);
  const draft = page.getByRole('textbox', { name: 'Your answer (optional)' });
  const toggle = page.locator('summary').filter({ hasText: 'Write an answer' });

  await page.setViewportSize({ width: 744, height: 1089 });
  await page.goto(reviewPath);
  await expect(draft).toBeVisible();
  await toggle.click();
  await expect(draft).toBeHidden();
  await toggle.click();
  await expect(draft).toBeVisible();

  await page.setViewportSize({ width: 390, height: 763 });
  await page.goto(reviewPath);
  await expect(toggle).toBeVisible();
  await expect(draft).toBeHidden();
});

test('saved ratings follow the full multiline answer on iPhone SE @student-journey', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  pilot.addSaveableSet();
  await signup(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await expect(page.getByText('Saved to your Library')).toBeVisible();
  await page.goto(await savedSetReviewPath(page));
  const toggle = page.locator('summary').filter({ hasText: 'Write an answer' });
  const draft = page.getByRole('textbox', { name: 'Your answer (optional)' });
  await page.keyboard.press('Tab');
  await toggle.focus();
  for (const expanded of [false, true]) {
    if (expanded) {
      await toggle.press('Enter');
      await expect(draft).toBeVisible();
    } else {
      await expect(draft).toBeHidden();
    }
    await expect(toggle).toBeFocused();
    const shape = await toggle.evaluate((element) => {
      const panel = getComputedStyle(element.parentElement!);
      const ring = getComputedStyle(element, '::before');
      const shade = getComputedStyle(element, '::after');
      return {
        radius: parseFloat(ring.borderTopLeftRadius),
        parentRadius: parseFloat(panel.borderTopLeftRadius),
        inset: parseFloat(ring.top) + parseFloat(panel.borderTopWidth),
        ring: { inset: ring.inset, radius: ring.borderRadius, corner: ring.getPropertyValue('corner-shape') },
        shade: { inset: shade.inset, radius: shade.borderRadius, corner: shade.getPropertyValue('corner-shape') },
        outline: ring.outlineStyle,
      };
    });
    expect(shape.outline).toBe('solid');
    expect(shape.radius).toBeGreaterThan(0);
    expect(shape.radius + shape.inset).toBeCloseTo(shape.parentRadius, 0);
    expect(shape.ring).toEqual(shape.shade);
  }
  await toggle.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true, button: 0 });
  await expect(toggle).toBeFocused();
  expect(await toggle.evaluate((element) => getComputedStyle(element, '::before').outlineStyle)).toBe('none');
  const typedLines = [
    'I compile the code into bytecode.',
    'Then the JVM runs the bytecode.',
    'Each platform has its own JVM.',
    'The bytecode can stay the same.',
  ];
  const empty = (await draft.boundingBox())!.height;
  await draft.fill(typedLines.join('\n'));
  await expect.poll(async () => (await draft.boundingBox())!.height).toBeGreaterThan(empty);
  expect(await draft.evaluate((field) => field.scrollHeight - field.clientHeight)).toBeLessThanOrEqual(1);
  await draft.clear();
  await expect.poll(async () => (await draft.boundingBox())!.height).toBe(empty);
  await draft.fill(typedLines.join('\n'));
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(page.getByRole('heading', { name: 'Test answer', exact: true })).toBeFocused();
  const recap = page.getByRole('region', { name: 'Answer' }).getByText(typedLines.join(' '), { exact: true });
  expect(await recap.textContent()).toBe(typedLines.join('\n'));
  const ratings = page.getByRole('group', { name: 'Rate your answer' });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect
    .poll(async () => {
      const [answer, group] = await Promise.all([recap.boundingBox(), ratings.boundingBox()]);
      return group!.y - (answer!.y + answer!.height);
    })
    .toBeGreaterThanOrEqual(0);
  await page.keyboard.press('End');
  await expect(recap).toBeInViewport({ ratio: 1 });
  await expect(ratings).toBeInViewport({ ratio: 1 });
  await ratings.getByRole('button', { name: /^Good:/ }).click();
  await expect(page.getByRole('heading', { name: '1 card reviewed', exact: true })).toBeVisible();
  await expect(page.locator('.study-layout > header')).toBeHidden();
});

test('the card strip keeps a long position and the side switch on one row on phones', async ({ page, pilot }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  pilot.addSaveableSet();
  await signup(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await expect(page.getByText('Saved to your Library')).toBeVisible();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(await savedSetReviewPath(page));
  await expect(page.getByRole('heading', { name: 'Test question', exact: true })).toBeFocused();
  await page.evaluate(() => document.fonts.ready);
  const questionStrip = page.locator('.review-front .review-strip');
  const answerStrip = page.locator('.review-back .review-strip');
  const backToQuestion = page.getByRole('button', { name: 'Back to question', exact: true });
  const backToAnswer = page.getByRole('button', { name: 'Back to answer', exact: true });
  const longestPositionLabel = 'Practice 18 of 20';
  const showLongestPosition = () =>
    page.locator('.review-side-label').evaluateAll((labels, longest) => {
      for (const label of labels) if (label.textContent!.includes(' of ')) label.textContent = longest;
    }, longestPositionLabel);
  await showLongestPosition();
  await expect(questionStrip, 'question side with the switch hidden').toHaveCSS('height', '48px');
  await page.getByText('Write an answer', { exact: false }).click();
  await page.getByLabel('Your answer (optional)').fill('A written answer shows the position on both sides');
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(page.getByRole('heading', { name: 'Test answer', exact: true })).toBeFocused();
  await showLongestPosition();
  for (const [width, height, answerSwitchText, questionSwitchText] of [
    [320, 568, 'Answer', 'Question'],
    [360, 740, 'Answer', 'Question'],
    [375, 667, 'Answer', 'Question'],
    [390, 763, 'Back to answer', 'Back to question'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(answerStrip, `answer side at ${width} px`).toHaveCSS('height', '48px');
    await expect(backToQuestion).toHaveText(questionSwitchText, { useInnerText: true });
    await waitForCardTurn(page);
    await backToQuestion.click();
    await expect(page.getByRole('heading', { name: 'Test question', exact: true })).toBeFocused();
    await expect(questionStrip, `question side at ${width} px`).toHaveCSS('height', '48px');
    await expect(backToAnswer).toHaveText(answerSwitchText, { useInnerText: true });
    await waitForCardTurn(page);
    await backToAnswer.click();
    await expect(page.getByRole('heading', { name: 'Test answer', exact: true })).toBeFocused();
  }
});

withVisibleScrollbars('Saved recall stays usable across widths and text sizes', async ({ page, pilot }) => {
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
    [390, 664, '100%'],
    [600, 535, '100%'],
    [768, 900, '100%'],
    [1024, 768, '100%'],
    [1366, 900, '100%'],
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
    await openAnswerField(page);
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
        expect(revealBounds.y).toBeGreaterThanOrEqual(missedBounds.y + missedBounds.height);
      }
    }
    await pressAndPause(page.getByRole('button', { name: 'Show answer' }), '.animate-review-actions-in');
    const rotatingCard = page.locator('[data-card-frame]');
    await expect(rotatingCard).toHaveCSS('transition-duration', width === 320 ? '0s' : '0.6s');
    const ratingsOpacity = await page.locator('.animate-review-actions-in').evaluate((ratings) => {
      const fade = ratings.getAnimations().find((animation) => animation instanceof CSSAnimation);
      if (!fade) return null;
      fade.pause();
      const opacityAt = (time: number) => {
        fade.currentTime = time;
        return Number(getComputedStyle(ratings).opacity);
      };
      const opacity = { at150: opacityAt(150), at200: opacityAt(200), at300: opacityAt(300) };
      fade.finish();
      return opacity;
    });
    const fadeEnd = width === 320 ? 'at200' : 'at300';
    expect(ratingsOpacity!.at150).toBeLessThan(1);
    expect(ratingsOpacity![fadeEnd]).toBe(1);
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
    if (textSize === '100%') {
      await expect(ratingButtons).toHaveCount(4);
      const [missedRating, hardRating, goodRating, easyRating] = await boundsInOneFrame(...(await ratingButtons.all()));
      expect(hardRating.y).toBe(missedRating.y);
      expect(easyRating.y).toBe(goodRating.y);
      if (width >= 640) {
        expect(goodRating.y).toBe(missedRating.y);
      } else {
        expect(goodRating.y).toBeGreaterThan(missedRating.y);
        expect(goodRating.x).toBe(missedRating.x);
        expect(easyRating.x).toBe(hardRating.x);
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

test('review session checks stay quiet and preserve the layout on iPhone SE', async ({ page, pilot }, info) => {
  pilot.addSaveableSet();
  await signup(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await expect(page.getByText('Saved to your Library')).toBeVisible();
  await page.goto(await savedSetReviewPath(page));
  await page.getByText('Write an answer', { exact: false }).click();
  const answer = page.getByLabel('Your answer (optional)');
  await answer.fill('Keep my answer while checking the session');

  for (const [width, height, textSize] of [
    [375, 667, '100%'],
    [320, 568, '100%'],
    [375, 667, '200%'],
    [667, 375, '100%'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
    await page.evaluate(async (size) => {
      document.documentElement.style.fontSize = size;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, textSize);
    await expect(answer).toBeFocused();
    await expect(answer).toBeInViewport();
    const frame = page.locator('.review-card-content > .review-card-frame');
    const before = await frame.boundingBox();
    let resume!: () => void;
    const pending = new Promise<void>((resolve) => {
      resume = resolve;
    });
    await page.route('**/api/v1/me', async (route) => {
      await pending;
      await route.continue();
    });
    try {
      await moveClockPastSessionReuse(page);
      const recheck = page.waitForRequest((request) => request.url().endsWith('/api/v1/me'));
      await page.evaluate(() => {
        window.dispatchEvent(new Event('blur'));
        window.dispatchEvent(new Event('focus'));
      });
      await recheck;
      await expect(page.getByText('Checking session…', { exact: true })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Finish for now' })).toBeVisible();
      expect(await frame.boundingBox()).toEqual(before);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.screenshot({ path: info.outputPath(`session-check-${width}-${textSize}.png`), fullPage: true });
    } finally {
      const response = page.waitForResponse((result) => result.url().endsWith('/api/v1/me'));
      resume();
      await response;
      await page.unroute('**/api/v1/me');
    }
    await expect(answer).toHaveValue('Keep my answer while checking the session');
  }
});

test('a stale tab refreshes after another tab saves without claiming a second review @student-journey', async ({
  page,
  context,
  pilot,
}) => {
  pilot.addSaveableSet();
  await signup(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await expect(page.getByText('Saved to your Library')).toBeVisible();
  const reviewPath = await savedSetReviewPath(page);
  await page.goto(reviewPath);
  await page.getByRole('button', { name: 'Show answer' }).click();
  const second = await context.newPage();
  await second.goto(`${pilot.origin}${reviewPath}`);
  await second.getByRole('button', { name: 'Show answer' }).click();
  await page.getByRole('button', { name: /^Good:/ }).click();
  await expect(page.getByRole('heading', { name: '1 card reviewed', exact: true })).toBeFocused();
  await second.getByRole('button', { name: /^Hard:/ }).click();
  await expect(second.getByRole('status')).toContainText('another tab');
  await expect(second.getByRole('heading', { name: '0 cards reviewed', exact: true })).toBeFocused();
  await expect(second.getByText('Review complete for Published test set', { exact: true })).toBeVisible();
  await second.getByRole('link', { name: 'Back to Today' }).click();
  await expect(second.getByRole('heading', { name: 'Nice work today!', exact: true })).toBeVisible();
});

for (const { moment, cookieArrived } of [
  { moment: 'when only its form token is old', cookieArrived: true },
  { moment: 'when its session was just replaced', cookieArrived: false },
]) {
  test(`a rating from another tab during a password change saves once ${moment} @student-journey`, async ({
    page,
    context,
    playwright,
    pilot,
  }) => {
    await signup(page, pilot.signupUrl);
    const { username } = await (await page.request.get('/api/v1/me')).json();
    const { headerName, token } = await (await page.request.get('/api/v1/auth/csrf')).json();
    const headers = { [headerName]: token, 'X-Revue-Learner': username };
    const deck = await page.request.post('/api/v1/decks', { headers, data: { title: 'Two tabs' } });
    const { id } = await deck.json();
    const imported = await page.request.post(`/api/v1/decks/${id}/import`, {
      headers: { ...headers, 'Idempotency-Key': randomUUID() },
      data: { cards: ['First', 'Second'].map((question) => ({ question, answer: `${question} answer` })) },
    });
    expect(imported.status()).toBe(201);
    const statuses: number[] = [];
    page.on('response', (response) => {
      if (response.url().includes('/api/v1/reviews/')) statuses.push(response.status());
    });
    await page.goto(`/review/deck-${id}/start`);
    await page.getByRole('button', { name: 'Show answer' }).click();

    const account = await context.newPage();
    await account.goto(`${pilot.origin}/account`);
    let saved!: () => void;
    const changeSaved = new Promise<void>((resolve) => (saved = resolve));
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await account.route('**/api/v1/me/password', async (route) => {
      // The browser's own requests share its cookies, so only a request from outside keeps the new one away until release.
      const outside = await playwright.request.newContext({ storageState: await context.storageState() });
      const response = cookieArrived ? await route.fetch() : await outside.fetch(route.request());
      saved();
      await held;
      await route.fulfill({ response });
      await outside.dispose();
    });
    await account.getByRole('button', { name: 'Password', exact: true }).click();
    await account.getByLabel('Current password', { exact: true }).fill(PASSWORD);
    await account.getByLabel('New password', { exact: true }).fill('kape at tsokolate');
    await account.getByRole('button', { name: 'Change', exact: true }).click();
    await changeSaved;

    await page.getByRole('button', { name: /^Good:/ }).click();
    const retry = page.getByRole('button', { name: 'Retry rating' });
    await expect(cookieArrived ? retry : page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    release();
    await expect(account.getByText('Password changed')).toBeVisible();
    if (cookieArrived) {
      await retry.click();
    } else {
      // The sign-in page finds the new session and goes back to the same card, which has no rating yet.
      await page.getByRole('button', { name: 'Show answer' }).click();
      await page.getByRole('button', { name: /^Good:/ }).click();
    }
    await page.getByRole('button', { name: 'Show answer' }).click();
    await page.getByRole('button', { name: /^Good:/ }).click();
    await expect(page.getByRole('heading', { name: '2 cards reviewed', exact: true })).toBeVisible();
    expect(statuses).toEqual([cookieArrived ? 403 : 401, 200, 200]);
  });
}

test('Today resumes a fresh review after Finish for now and a reload @student-journey', async ({
  page,
  pilot,
}, info) => {
  pilot.addSaveableSet();
  await signup(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await expect(page.getByText('Saved to your Library')).toBeVisible();
  await page.goto(await savedSetReviewPath(page));
  await expect(page.getByRole('button', { name: 'Show answer' })).toBeVisible();
  await page.getByRole('link', { name: 'Finish for now' }).click();
  const continuation = page.getByRole('link', { name: 'Continue', exact: true });
  await expect(continuation).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No cards due today' })).toHaveCount(0);
  await page.reload();
  await expect(continuation).toBeVisible();
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
    await page.screenshot({ path: info.outputPath(`continue-review-${width}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const enlarged = await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  await expect(continuation).toBeVisible();
  await continuation.scrollIntoViewIfNeeded();
  await expect(page.getByRole('heading', { name: 'Published test set' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('continue-review-enlarged.png'), fullPage: true });
  await enlarged.evaluate((element) => element.parentNode?.removeChild(element));
  await continuation.focus();
  await expect(continuation).toBeFocused();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Show answer' }).click();
  await page.getByRole('button', { name: /^Good:/ }).click();
  await expect(page.getByRole('heading', { name: '1 card reviewed', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Today' }).click();
  await expect(page.getByRole('heading', { name: 'Nice work today!' })).toBeVisible();
  await expect(continuation).toHaveCount(0);
});

test('Today refreshes study history when a deletion recovery window expires', async ({ page, pilot }) => {
  await signup(page, pilot.signupUrl);
  const { username } = await (await page.request.get('/api/v1/me')).json();
  await page.clock.install({ time: new Date('2026-12-04T04:00:00Z') });
  let requests = 0;
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/cards/due*', async (route) => {
    const expired = ++requests > 1;
    if (!expired) await delayed;
    await route.fulfill({
      headers: { 'X-Revue-Learner': username },
      json: {
        totalCards: 1,
        availableCards: 1,
        dueCards: 0,
        newCards: 0,
        cards: [],
        topics: [],
        studyDays: [{ date: '2026-12-03', studied: !expired }],
        nextReviewDate: '2026-12-05',
        recoveryRefreshAfterMs: expired ? null : 5_000,
      },
    });
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect.poll(() => requests).toBe(1);
  await page.clock.fastForward(6_000);
  release();
  const studied = page.getByText(/, studied$/);
  await expect(studied).toHaveCount(1);
  await page.clock.fastForward(1_100);
  await expect(studied).toHaveCount(0);
});
