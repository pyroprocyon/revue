import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, openSignup, PASSWORD } from './fixtures';

// Run by hand, because it needs Cloudflare: REVUE_CLOUDFLARE_CHECK=1 with
// REVUE_E2E_TURNSTILE_VERIFY_URL=https://challenges.cloudflare.com/turnstile/v0/siteverify. These site keys are the
// public ones Cloudflare documents for tests.
test.use({ signupCheck: 'on' });

const ALWAYS_BLOCKS = '2x00000000000000000000AB';
const ALWAYS_NEEDS_A_TAP = '3x00000000000000000000FF';

async function pressCreateAccount(page: Page, siteKey?: string) {
  if (siteKey) {
    await page.route('**/api/v1/auth/csrf', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), signupCheckKey: siteKey } });
    });
  }
  await openSignup(page, '/register');
  await page.getByLabel('Username', { exact: true }).fill(`real_${randomUUID().slice(0, 12)}`);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
}

const accountCreated = (page: Page) => page.getByRole('heading', { name: 'Add a recovery email' });

test('Cloudflare passes a browser by itself', async ({ page }) => {
  await pressCreateAccount(page);
  await expect(accountCreated(page)).toBeVisible({ timeout: 20_000 });
});

test('Cloudflare’s box takes a tap in the sheet', async ({ page }) => {
  await pressCreateAccount(page, ALWAYS_NEEDS_A_TAP);
  const sheet = page.getByRole('dialog', { name: 'Quick security check' });
  await expect(sheet).toBeVisible({ timeout: 15_000 });
  // Cloudflare draws the box in a closed shadow root, so a test can only tap the place where the checkbox is.
  const box = sheet.locator('div').last();
  await expect(async () => {
    await box.click({ position: { x: 30, y: 33 }, timeout: 1000 });
    await expect(accountCreated(page)).toBeVisible({ timeout: 4000 });
  }).toPass({ timeout: 25_000 });
});

test('a browser that Cloudflare blocks gets an explanation', async ({ page }) => {
  test.setTimeout(60_000);
  await pressCreateAccount(page, ALWAYS_BLOCKS);
  await expect(page.getByRole('dialog', { name: /^The security check/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue(PASSWORD);
});
