import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, registrationHeaders, PASSWORD } from './fixtures';

type Inbox = { emailsTo: (address: string) => { text: string }[] };

async function codeSentTo(inbox: Inbox, address: string) {
  await expect.poll(() => inbox.emailsTo(address).length).toBe(1);
  return /^\d{8}$/m.exec(inbox.emailsTo(address)[0]!.text)?.[0] ?? '';
}

async function openAccountOf(page: Page, username: string) {
  const registered = await page.request.post('/api/v1/auth/register', {
    form: { username, password: PASSWORD },
    headers: await registrationHeaders(page.request),
  });
  await expect(registered).toBeOK();
  await page.goto('/account');
}

test('a learner adds, changes and removes a recovery email', async ({ page, pilot }) => {
  const username = `email_${randomUUID().slice(0, 12)}`;
  const address = `${username}@example.com`;
  const newAddress = `new.${address}`;
  await openAccountOf(page, username);
  const row = page.getByRole('button', { name: 'Recovery email', exact: true });
  const form = page.getByRole('region', { name: 'Recovery email', exact: true });
  const codeField = form.getByLabel('8-digit code', { exact: true });
  const press = (name: string) => form.getByRole('button', { name, exact: true }).click();

  await expect(row).toHaveAccessibleDescription('Not added');
  await row.click();
  await form.getByLabel('Email address', { exact: true }).fill(address);
  await form.getByLabel('Revue password', { exact: true }).fill(PASSWORD);
  await press('Send code');
  await expect(codeField).toBeFocused();
  const code = await codeSentTo(pilot, address);

  // A phone can reload the page while the learner reads their mail.
  await page.reload();
  await expect(codeField).toBeVisible();
  await codeField.pressSequentially(code === '12345678' ? '87654321' : '12345678');
  await expect(codeField).toHaveValue(/^\d{4} \d{4}$/);
  await codeField.press('Enter');
  await expect(form.getByRole('alert')).toHaveText('That code isn’t right. Use the one in the newest email.');
  await codeField.fill(code);
  await press('Confirm');
  await expect(page.getByText('Recovery email added')).toBeVisible();
  await expect(row).toHaveAccessibleDescription(address);
  await expect(row).toBeFocused();
  await expect(page).toHaveURL(/\/account$/);

  await row.click();
  await press('Change');
  await form.getByLabel('New email address', { exact: true }).fill(newAddress.toUpperCase());
  await form.getByLabel('Revue password', { exact: true }).fill(PASSWORD);
  const flashedOldForm = await form.evaluateHandle((element) => {
    const seen = { current: false };
    new MutationObserver(() => {
      seen.current ||= [...element.querySelectorAll('button')].some(({ textContent }) => textContent === 'Remove');
    }).observe(element, { childList: true, subtree: true });
    return seen;
  });
  await press('Send code');
  await expect(form.getByText(`${address} stays until you confirm the new one.`)).toBeVisible();
  expect(await flashedOldForm.evaluate((seen) => seen.current)).toBe(false);
  await codeField.fill(await codeSentTo(pilot, newAddress));
  await press('Confirm');
  await expect(page.getByText('Recovery email changed')).toBeVisible();
  await expect(row).toHaveAccessibleDescription(newAddress);

  await row.click();
  await press('Remove');
  await expect(form.getByRole('button', { name: 'Keep', exact: true })).toBeFocused();
  await form.getByLabel('Revue password', { exact: true }).fill(PASSWORD);
  await press('Remove');
  await expect(page.getByText('Recovery email removed')).toBeVisible();
  await expect(row).toHaveAccessibleDescription('Not added');
  expect(await (await page.request.get('/api/v1/me/email')).json()).toEqual({
    available: true,
    verified: null,
    waiting: null,
  });
});

test('a mistyped address is corrected at once, and its old code stops working', async ({ page, pilot }) => {
  const username = `email_${randomUUID().slice(0, 12)}`;
  const mistyped = `${username}@example.con`;
  const address = `${username}@example.com`;
  await openAccountOf(page, username);
  const row = page.getByRole('button', { name: 'Recovery email', exact: true });
  const form = page.getByRole('region', { name: 'Recovery email', exact: true });
  const codeField = form.getByLabel('8-digit code', { exact: true });
  await row.click();
  await form.getByLabel('Email address', { exact: true }).fill(mistyped);
  await form.getByLabel('Revue password', { exact: true }).fill(PASSWORD);
  await form.getByRole('button', { name: 'Send code', exact: true }).click();
  const oldCode = await codeSentTo(pilot, mistyped);

  await form.getByRole('button', { name: 'Edit email', exact: true }).click();
  const addressField = form.getByLabel('Email address', { exact: true });
  await expect(addressField).toHaveValue(mistyped);
  await addressField.fill(address);
  await form.getByLabel('Revue password', { exact: true }).fill(PASSWORD);
  await form.getByRole('button', { name: 'Send code', exact: true }).click();
  const code = await codeSentTo(pilot, address);
  if (oldCode !== code) {
    await codeField.fill(oldCode);
    await codeField.press('Enter');
    await expect(form.getByRole('alert')).toHaveText('That code isn’t right. Use the one in the newest email.');
  }

  await form.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(row).toHaveAccessibleDescription('Not added');
});

test('the longest addresses fit the smallest phone at twice the text size', async ({ page }) => {
  const longest = (start: string) => `${start.padEnd(64, 'a')}@${`${'b'.repeat(62)}.`.repeat(2)}${'c'.repeat(60)}.co`;
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'long_learner' } }));
  await page.route('**/api/v1/auth/csrf', (route) =>
    route.fulfill({ json: { headerName: 'X-XSRF-TOKEN', token: 'token', username: 'long_learner' } }),
  );
  await page.route('**/api/v1/me/study-settings', (route) => route.fulfill({ json: { dailyNewCardLimit: 10 } }));
  await page.route('**/api/v1/me/email', (route) =>
    route.fulfill({ json: { available: true, verified: longest('old'), waiting: longest('new') } }),
  );
  await page.route('**/api/v1/me/email/confirm', (route) =>
    route.fulfill({ status: 400, json: { type: '/problems/code-not-accepted' } }),
  );
  await page.goto('/account#recovery-email');
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
  const form = page.getByRole('region', { name: 'Recovery email', exact: true });
  const codeField = form.getByLabel('8-digit code', { exact: true });
  await codeField.fill('88888888');
  await form.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(form.getByRole('alert')).toBeVisible();

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const hiddenCodeWidth = await codeField.evaluate((field: HTMLInputElement) => field.scrollWidth - field.clientWidth);
  expect(hiddenCodeWidth, 'the whole code must fit its field').toBeLessThanOrEqual(0);
});
