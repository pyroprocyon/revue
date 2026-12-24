import type { Browser, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { expect, openSignup, PASSWORD, skipRecoveryEmail, test } from './fixtures';

const pausedHeading = (page: Page) => page.getByRole('heading', { level: 1, name: 'New accounts are paused for now' });
const emailQuestion = (page: Page) => page.getByRole('heading', { name: 'Add a recovery email' });
const createAccount = (page: Page) => page.getByRole('button', { name: 'Create account', exact: true });

test.use({ viewport: { width: 390, height: 763 } });

test.afterEach(({ pilot }) => pilot.limitSignup({}));

async function openFilledForm(browser: Browser, origin: string) {
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 763 } });
  const page = await context.newPage();
  await openSignup(page, '/register');
  const username = `place_${randomUUID().slice(0, 12)}`;
  await page.getByLabel('Username', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  return { context, page, username };
}

test('two students press Create account for the last place, and the one without it can still practice', async ({
  browser,
  pilot,
}) => {
  const students = await Promise.all([openFilledForm(browser, pilot.origin), openFilledForm(browser, pilot.origin)]);
  try {
    pilot.limitSignup({ places: 1 });
    await Promise.all(students.map(({ page }) => createAccount(page).click()));
    await Promise.all(students.map(({ page }) => expect(emailQuestion(page).or(pausedHeading(page))).toBeVisible()));

    const paused = await Promise.all(students.map((student) => pausedHeading(student.page).isVisible()));
    expect(paused.filter(Boolean)).toHaveLength(1);

    const { page } = students[paused.indexOf(true)]!;
    await expect(pausedHeading(page)).toBeFocused();
    await expect(page.getByText('Your account wasn’t created.')).toBeVisible();
    await page.getByRole('link', { name: 'Browse reviewers', exact: true }).click();
    await page.getByRole('link', { name: /^Watawat at Lupang Hinirang/ }).click();
    await page.getByRole('link', { name: /^Try / }).first().click();
    await expect(page.getByRole('button', { name: 'Show answer' })).toBeVisible();

    const learner = students[paused.indexOf(false)]!;
    await skipRecoveryEmail(learner.page);
    await expect(learner.page).toHaveURL('/today');
    await learner.context.clearCookies();
    await learner.page.goto('/register');
    await expect(pausedHeading(learner.page)).toBeVisible();
    await learner.page.getByRole('link', { name: 'Sign in', exact: true }).click();
    await learner.page.getByLabel('Username or email', { exact: true }).fill(learner.username);
    await learner.page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await learner.page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(learner.page).toHaveURL('/today');
  } finally {
    await Promise.all(students.map(({ context }) => context.close()));
  }
});

test('Create account leads to the paused page, with its main action in view on every phone', async ({
  page,
  pilot,
}) => {
  pilot.limitSignup({ paused: true });
  await page.goto('/');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name: 'Create account' }).click();
  await expect(pausedHeading(page)).toBeFocused();
  await expect(page.getByRole('textbox')).toHaveCount(0);

  const browse = page.getByRole('link', { name: 'Browse reviewers', exact: true });
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 375, height: 667 },
    { width: 390, height: 763 },
  ]) {
    await page.setViewportSize(viewport);
    await expect(browse).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
  }

  pilot.limitSignup({});
  await page.reload();
  await expect(page.getByLabel('Invite code', { exact: true })).toBeVisible();
});
