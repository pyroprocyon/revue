import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, openSignup, PASSWORD } from './fixtures';

const EIGHT_MINUTES = 480;
const EIGHTEEN_HOURS = 64_800;
const DAY_LIMIT_END =
  /Try another connection, such as mobile data or Wi-Fi, or come back after \d+:\d\d\s[AP]M( tomorrow)?\.$/;

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

async function refuseOnce(
  page: Page,
  path: string,
  limit: 'network-busy' | 'network-day-limit',
  passwordResetHelps?: boolean,
) {
  const seconds = limit === 'network-busy' ? EIGHT_MINUTES : EIGHTEEN_HOURS;
  await page.route(
    `**${path}`,
    (route) =>
      route.fulfill({
        status: 429,
        headers: { 'Retry-After': String(seconds) },
        contentType: 'application/problem+json',
        json: { type: `/problems/${limit}`, passwordResetHelps },
      }),
    { times: 1 },
  );
}

async function expectRefusal(page: Page, message: RegExp, button: string) {
  await expect(page.getByRole('alert')).toHaveText(message);
  const retry = page.getByRole('button', { name: button, exact: true });
  await expect(retry).toBeEnabled();
  await expect(retry).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
}

test('a learner on a busy network signs up, signs in and asks for a code from another connection', async ({ page }) => {
  const username = `network_${randomUUID().slice(0, 12)}`;
  await page.setViewportSize({ width: 320, height: 568 });
  await openSignup(page, '/register');
  await page.getByLabel('Username', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await refuseOnce(page, '/api/v1/auth/register', 'network-day-limit');
  await press(page, 'Create account');
  await expectRefusal(page, DAY_LIMIT_END, 'Try again');
  await press(page, 'Try again');

  await page.getByLabel('Email address', { exact: true }).fill(`${username}@example.com`);
  await refuseOnce(page, '/api/v1/me/email', 'network-day-limit');
  await press(page, 'Send code');
  await expectRefusal(page, DAY_LIMIT_END, 'Send code');
  await press(page, 'Send code');
  await expect(page.getByRole('heading', { name: 'Enter the code' })).toBeVisible();

  await page.context().clearCookies();
  await page.goto('/sign-in');
  await page.getByLabel('Username or email', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await refuseOnce(page, '/api/v1/auth/login', 'network-busy');
  await press(page, 'Sign in');
  await expectRefusal(page, /^Too many wrong tries from your network\. Wait 8\sminutes.*still here\.$/, 'Try again');
  await expect(page.getByRole('alert')).toMatchAriaSnapshot(
    '- alert: Too many wrong tries from your network. Wait a few minutes. Your entries are still here.',
  );
  await press(page, 'Try again');
  await expect(page).toHaveURL('/today');

  await page.goto('/account#recovery-email');
  await refuseOnce(page, '/api/v1/me/email/resend', 'network-day-limit');
  await press(page, 'Send a new code');
  await expectRefusal(page, DAY_LIMIT_END, 'Confirm');
  await expect(page.getByRole('button', { name: 'Send a new code', exact: true })).toBeEnabled();
});

test('large text leaves a refused new code and its reason in view', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/forgot-password');
  await page.getByLabel('Username or email', { exact: true }).fill('ana_reyes');
  await page.getByRole('link', { name: 'I already have a code', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Change password' })).toBeVisible();
  await page.addStyleTag({ content: 'html { font-size: 150% !important }' });
  await refuseOnce(page, '/api/v1/auth/password-reset', 'network-day-limit');
  await press(page, 'Send a new code');
  await expectRefusal(page, DAY_LIMIT_END, 'Send a new code');
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
});

for (const { screen, viewport, textSize } of [
  { screen: 'the smallest phone', viewport: { width: 320, height: 568 }, textSize: '100%' },
  { screen: 'the smallest phone with large text', viewport: { width: 320, height: 568 }, textSize: '150%' },
  { screen: 'a phone held sideways', viewport: { width: 667, height: 375 }, textSize: '100%' },
]) {
  test(`a refusal for wrong passwords leaves both actions in view on ${screen}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/sign-in');
    await page.addStyleTag({ content: `html { font-size: ${textSize} !important }` });
    await page.getByLabel('Username or email', { exact: true }).fill('ana_reyes');
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await refuseOnce(page, '/api/v1/auth/login', 'network-busy', true);
    await press(page, 'Sign in');

    await expect(page.getByRole('alert')).toBeFocused();
    await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeInViewport({ ratio: 1 });
    // Large text gives the link a fractional height, and the page scrolls by whole pixels.
    await expect(page.getByRole('link', { name: 'Reset password', exact: true })).toBeInViewport({ ratio: 0.99 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
  });
}

test('a learner on a busy network resets the password from another connection', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/forgot-password');
  await page.getByLabel('Username or email', { exact: true }).fill(`nobody_${randomUUID().slice(0, 12)}`);
  await refuseOnce(page, '/api/v1/auth/password-reset', 'network-day-limit');
  await press(page, 'Send code');
  await expectRefusal(page, DAY_LIMIT_END, 'Send code');
  await press(page, 'Send code');

  await page.getByLabel('8-digit code', { exact: true }).fill('12345678');
  await page.getByLabel('New password', { exact: true }).fill('kape at tsokolate');
  await refuseOnce(page, '/api/v1/auth/password-reset/confirm', 'network-busy');
  await press(page, 'Change');
  await expectRefusal(page, /^Too many tries from your network\. Wait 8\sminutes/, 'Change');
  await press(page, 'Change');
  await expect(page.getByRole('alert')).toContainText('That code isn’t right');
});
