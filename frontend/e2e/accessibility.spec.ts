import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  addDeck,
  daysAfter,
  expect,
  openSignup,
  registerLearner,
  test,
  waitForCardTurn,
  type Learner,
} from './fixtures';

const PUBLIC_REVIEWER = '/sets/watawat-at-lupang-hinirang';
const THEMES = ['light', 'dark'] as const;
const PHONE = { width: 390, height: 763 };
const DESKTOP = { width: 1440, height: 900 };
const SCREENS = [
  { name: 'phone', viewport: PHONE },
  { name: 'desktop', viewport: DESKTOP },
];

test.use({ reducedMotion: 'reduce' });

async function finishTransitions(page: Page) {
  await page.evaluate(() => {
    const endsByItself = ({ timeline, effect }: Animation) =>
      timeline === document.timeline && effect?.getComputedTiming().endTime !== Infinity;
    return Promise.allSettled(
      document
        .getAnimations()
        .filter(endsByItself)
        .map((animation) => animation.finished),
    );
  });
}

/** A menu row is named by its first line and described by its hint, which axe counts as visible text left out of the name. */
const isHintedRow = (target: unknown[]) => String(target.at(-1)).includes('.action-row');

async function seriousViolations(page: Page) {
  // The default mode also opens a blank page for each scan, to join results from other sites' frames. These pages have none.
  const { violations } = await new AxeBuilder({ page }).setLegacyMode().analyze();
  return violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .flatMap(({ id, impact, nodes }) =>
      nodes
        .filter(({ target }) => !(id === 'label-content-name-mismatch' && isHintedRow(target)))
        .map(({ target, failureSummary }) => `${impact} ${id} at ${target.join(' ')}: ${failureSummary}`),
    );
}

async function expectAccessible(page: Page, state: string) {
  for (const { name, viewport } of SCREENS) {
    await page.setViewportSize(viewport);
    for (const theme of THEMES) {
      await page.emulateMedia({ colorScheme: theme });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await finishTransitions(page);
      expect.soft(await seriousViolations(page), `${state}, ${name}, ${theme}`).toEqual([]);
    }
  }
}

async function addExamTomorrow(page: Page, { headers, today }: Learner, deckId: string) {
  const saved = await page.request.put(`/api/v1/me/exams/${randomUUID()}`, {
    headers,
    data: { name: 'Biology midterm', date: daysAfter(today, 1), type: 'EXAM', covers: [`deck-${deckId}`] },
  });
  await expect(saved).toBeOK();
}

async function expectCardAccessibleOnBothSides(page: Page, state: string) {
  const show = page.getByRole('button', { name: 'Show answer', exact: true });
  await expect(show).toBeVisible();
  await expectAccessible(page, `${state} before Show answer`);
  await show.click();
  await expect(page.getByRole('button', { name: /^Missed:/ })).toBeVisible();
  await waitForCardTurn(page);
  await expectAccessible(page, `${state} after Show answer`);
}

test('the public pages have no serious accessibility violation', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize(DESKTOP);
  await page.goto('/');
  const account = page.getByRole('navigation', { name: 'Account' });
  await expect(account.getByRole('link', { name: 'Create account' })).toBeVisible();
  await expectAccessible(page, 'landing');

  await page.setViewportSize(DESKTOP);
  await page.goto(PUBLIC_REVIEWER);
  await expect(page.getByRole('link', { name: /^Try / }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: /^More (reviewers|in )/ })).toBeVisible();
  await expectAccessible(page, 'reviewer preview');

  await page.goto('/sign-in');
  await expect(page.getByLabel('Username or email', { exact: true })).toBeVisible();
  await expectAccessible(page, 'sign-in');

  await page.getByRole('link', { name: 'Forgot password?', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Forgot password?' })).toBeFocused();
  await expectAccessible(page, 'forgot password');

  await page.getByRole('link', { name: 'I already have a code', exact: true }).click();
  await expect(page.getByLabel('8-digit code', { exact: true })).toBeVisible();
  await expectAccessible(page, 'reset code');
});

test('signup and its email question have no serious accessibility violation', async ({ page, pilot }) => {
  test.setTimeout(60_000);
  pilot.limitSignup({ paused: true });
  try {
    await page.goto('/register');
    await expect(page.getByRole('heading', { name: 'New accounts are paused for now' })).toBeVisible();
    await expectAccessible(page, 'paused signup');
  } finally {
    pilot.limitSignup({});
  }

  await openSignup(page, pilot.signupUrl);
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await expectAccessible(page, 'signup');

  await registerLearner(page, pilot.origin);
  await page.goto('/signup-email');
  await expect(page.getByRole('heading', { name: 'Add a recovery email' })).toBeFocused();
  await expectAccessible(page, 'email question');

  await page.getByLabel('Email address', { exact: true }).fill(`${randomUUID()}@example.com`);
  await page.getByRole('button', { name: 'Send code', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Enter the code' })).toBeVisible();
  await expectAccessible(page, 'email code');
});

test('the trial card has no serious accessibility violation on either side', async ({ page }) => {
  await page.goto(`${PUBLIC_REVIEWER}/try`);
  await expectCardAccessibleOnBothSides(page, 'trial');
});

test('a rating button is named by its label and meaning at every size', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.goto(`${PUBLIC_REVIEWER}/try`);
  await page.getByRole('button', { name: 'Show answer', exact: true }).click();
  const missed = page.getByRole('button', { name: /^Missed:/ });
  await expect(missed).toHaveAccessibleName('Missed: Wrong or guessed');
  await page.setViewportSize(PHONE);
  await expect(missed).toHaveAccessibleName('Missed: Wrong or guessed');
});

test('Today and the review card have no serious accessibility violation', async ({ page, pilot }) => {
  test.setTimeout(60_000);
  const learner = await registerLearner(page, pilot.origin);
  const deckId = await addDeck(page, learner, 'Cell Biology', 25);
  await addExamTomorrow(page, learner, deckId);
  await page.goto('/today');
  await expect(page.getByRole('region', { name: 'Next exam', exact: true })).toBeVisible();
  await expectAccessible(page, 'Today');

  await page.route('**/api/v1/me/exams/*/aces', (route) =>
    route.fulfill({
      json: {
        decks: [{ id: `deck-${deckId}`, cards: 25, keepers: 25, aces: 25 }],
        dueBeforeExam: true,
        studyDone: null,
      },
    }),
  );
  await page.getByRole('region', { name: 'Study days and next exam' }).getByRole('button').click();
  await page
    .getByRole('dialog', { name: 'Quizzes and exams' })
    .getByRole('button', { name: /^Biology midterm/ })
    .click();
  await expect(page.getByRole('dialog').getByText('25 Keepers · 25 Aces')).toBeVisible();
  await expectAccessible(page, 'Keepers by deck');

  await page.goto(`/review/deck-${deckId}/start`);
  await expectCardAccessibleOnBothSides(page, 'review');
});

test('the Wins page has no serious accessibility violation before and after the first Ace', async ({ page, pilot }) => {
  test.setTimeout(60_000);
  const { today } = await registerLearner(page, pilot.origin);
  await page.goto('/wins');
  await expect(page.getByRole('link', { name: 'Go to Today' })).toBeVisible();
  await expectAccessible(page, 'Wins before the first Ace');

  const bestJoker = {
    question: 'What does a foreign key do?',
    timesMissed: 3,
    caughtOn: today,
    daysBetweenReviews: 41,
  };
  const manyAces = {
    today,
    count: 4021,
    cardsStarted: 4180,
    daysStudied: 1096,
    firstAceExpected: false,
    resting: 3104,
    milestones: [1, 25, 100, 500, 1000, 2500, 4000].map((aces) => ({ aces, reachedOn: today })),
    cardsMissed: 231,
    jokersCaught: 214,
    bestJoker,
    longestMemory: { question: 'What does a primary key do?', days: 64 },
    climb: [59, 45, 12, 5, 0].map((days) => ({
      day: daysAfter(today, -days),
      ratings: 12 + days,
      goodOrEasy: 9 + days,
      newCards: 4,
      newAces: 1,
    })),
    exams: [{ name: 'Databases midterm', date: daysAfter(today, -5) }],
  };
  let aces: object = { ...manyAces, count: 0, milestones: [], longestMemory: null };
  await page.route('**/api/v1/me/aces', (route) => route.fulfill({ json: aces }));
  await page.goto('/wins');
  await expect(page.getByRole('heading', { name: 'How you bounce back' })).toBeVisible();
  await expectAccessible(page, 'Wins with a Joker before the first Ace');

  aces = manyAces;
  await page.goto('/wins');
  await expect(page.locator('.ace-plank').getByText('The Queen of Hearts')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Your climb' })).toBeVisible();
  await expectAccessible(page, 'Wins on the day the Queen comes');
});

test('paste import has no serious accessibility violation in the paste and preview steps', async ({ page, pilot }) => {
  const learner = await registerLearner(page, pilot.origin);
  const deckId = await addDeck(page, learner, 'Geography', 1);
  await page.goto(`/library/decks/${deckId}/paste`);
  const text = page.getByLabel('Questions and answers');
  await expect(text).toBeVisible();
  await expectAccessible(page, 'paste');

  await text.fill(
    'What is an archipelago?\nA group of islands.\n\nWhat is a strait?\n\nQ: What is an isthmus?\nA: A narrow strip of land.',
  );
  await page.setViewportSize(PHONE);
  await page.getByRole('button', { name: 'Preview 3 cards' }).click();
  await expect(page.getByRole('heading', { name: 'Preview cards', level: 1 })).toBeFocused();
  await expectAccessible(page, 'paste preview');
});

test('a deck link has no serious accessibility violation for the sharer or a classmate', async ({
  page,
  browser,
  pilot,
}) => {
  test.setTimeout(90_000);
  const learner = await registerLearner(page, pilot.origin);
  const deckId = await addDeck(page, learner, 'Cell Biology', 25);
  await addExamTomorrow(page, learner, deckId);
  await page.goto(`/library/decks/${deckId}`);
  await page.getByRole('button', { name: 'Share deck' }).click();
  await expect(page.getByRole('switch', { name: 'Show the exam date' })).toBeVisible();
  await expectAccessible(page, 'deck link before it is on');

  const saved = await page.request.put(`/api/v1/decks/${deckId}/link`, {
    headers: learner.headers,
    data: { on: true, showsTest: true },
  });
  const { code } = (await saved.json()) as { code: string };
  await page.reload();
  await page.getByRole('button', { name: 'Share deck' }).click();
  await expect(page.getByRole('button', { name: 'Turn off link' })).toBeVisible();
  await expectAccessible(page, 'deck link that is on');
  await page.getByRole('button', { name: 'Turn off link' }).click();
  await expectAccessible(page, 'turning a deck link off');

  const visit = await browser.newContext({ baseURL: pilot.origin, reducedMotion: 'reduce' });
  const visitor = await visit.newPage();
  await visitor.goto(`/s/${code}`);
  await expect(visitor.getByRole('button', { name: 'Try 5 cards' })).toBeVisible();
  await expectAccessible(visitor, 'shared deck cover');
  await visitor.getByRole('button', { name: 'Try 5 cards' }).click();
  await expectCardAccessibleOnBothSides(visitor, 'shared deck');
  for (let card = 0; card < 5; card++) {
    if (card > 0) await visitor.getByRole('button', { name: 'Show answer' }).click();
    await visitor.getByRole('button', { name: /^Good:/ }).click();
  }
  await expect(visitor.getByRole('heading', { name: 'You practiced 5 cards.' })).toBeVisible();
  await expectAccessible(visitor, 'shared deck after five cards');
  await visitor.goBack();
  await expect(visitor.getByRole('button', { name: 'Report deck' })).toBeVisible();
  await expectAccessible(visitor, 'shared deck cover after a card was opened');
  await visitor.goto('/s/aaaaaaaa');
  await expect(visitor.getByRole('heading', { name: 'This link is off' })).toBeVisible();
  await expectAccessible(visitor, 'deck link that is off');
  await visit.close();
});
