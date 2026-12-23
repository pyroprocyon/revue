import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, codeSentTo, longestAddress, openSignup, registrationHeaders, PASSWORD } from './fixtures';

const newUsername = () => `ask_${randomUUID().slice(0, 12)}`;
const question = (page: Page) => page.getByRole('heading', { name: 'Add a recovery email' });
const codePage = (page: Page) => page.getByRole('heading', { name: 'Enter the code' });
const addressField = (page: Page) => page.getByLabel('Email address', { exact: true });
const codeField = (page: Page) => page.getByLabel('8-digit code', { exact: true });
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const savedEmail = async (page: Page) => (await page.request.get('/api/v1/me/email')).json();

async function signUp(page: Page, path = '/register?returnTo=%2Flibrary') {
  const username = newUsername();
  await openSignup(page, path);
  await page.getByLabel('Username', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await press(page, 'Create account');
  await expect(question(page)).toBeFocused();
  return { username, address: `${username}@example.com` };
}

test('a new learner adds a recovery email without typing the password again @student-journey', async ({
  page,
  pilot,
}) => {
  const { address } = await signUp(page);
  await expect(page).toHaveURL('/signup-email?returnTo=%2Flibrary');
  await expect(page.getByText('Account created', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Revue password', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(question(page)).toBeFocused();
  await expect(page.getByText('Account created', { exact: true })).toBeVisible();

  await addressField(page).fill(address.toUpperCase());
  await press(page, 'Send code');
  await expect(codeField(page)).toBeFocused();
  const code = await codeSentTo(pilot, address);
  // A phone can reload the page while the learner reads their mail.
  await page.reload();
  await expect(codePage(page)).toBeFocused();
  await expect(page.getByText(address, { exact: true })).toBeVisible();
  await codeField(page).pressSequentially(code === '12345678' ? '87654321' : '12345678');
  await codeField(page).press('Enter');
  await expect(page.getByRole('alert')).toHaveText('That code isn’t right. Use the one in the newest email.');
  await codeField(page).fill(code);
  await press(page, 'Confirm');

  await expect(page).toHaveURL('/library');
  await expect(page.getByText('Recovery email added', { exact: true })).toBeVisible();
  expect(await savedEmail(page)).toEqual({ available: true, verified: address, waiting: null });
  await page.goBack();
  await expect(page).not.toHaveURL(/signup-email|register/);
});

test('a new learner can skip the question, and skip the code without losing it', async ({ page, pilot }) => {
  await signUp(page, '/register');
  await press(page, 'Skip');
  await expect(page).toHaveURL('/today');
  await expect(page.getByRole('heading', { name: 'No cards to review yet' })).toBeVisible();

  await page.context().clearCookies();
  const { address } = await signUp(page);
  await addressField(page).fill(address);
  await press(page, 'Send code');
  await expect(codeField(page)).toBeFocused();
  await press(page, 'Skip');
  await expect(page).toHaveURL('/library');

  await page.getByRole('link', { name: 'Account', exact: true }).click();
  const row = page.getByRole('button', { name: 'Recovery email', exact: true });
  await expect(row).toHaveAccessibleDescription('Enter code');
  await row.click();
  await codeField(page).fill(await codeSentTo(pilot, address));
  await press(page, 'Confirm');
  await expect(row).toHaveAccessibleDescription(address);
});

test('a mistyped address is corrected at signup, and its old code stops working', async ({ page, pilot }) => {
  const { address } = await signUp(page);
  const mistyped = address.replace(/com$/, 'con');
  await addressField(page).fill(mistyped);
  await press(page, 'Send code');
  const oldCode = await codeSentTo(pilot, mistyped);
  await press(page, 'Edit email');
  await expect(addressField(page)).toBeFocused();
  await expect(page.getByText('Account created', { exact: true })).toHaveCount(0);
  await press(page, 'I already have a code');
  await expect(codePage(page)).toBeVisible();

  await press(page, 'Edit email');
  await addressField(page).fill(address);
  await press(page, 'Send code');
  const code = await codeSentTo(pilot, address);
  if (oldCode !== code) {
    await codeField(page).fill(oldCode);
    await codeField(page).press('Enter');
    await expect(page.getByRole('alert')).toHaveText('That code isn’t right. Use the one in the newest email.');
  }
  await codeField(page).fill(code);
  await press(page, 'Confirm');
  await expect(page).toHaveURL('/library');
});

test('an ordinary sign-in needs the password to add an email here', async ({ page, pilot }) => {
  const username = newUsername();
  const address = `${username}@example.com`;
  const registered = await page.request.post('/api/v1/auth/register', {
    form: { username, password: PASSWORD },
    headers: await registrationHeaders(page.request),
  });
  await expect(registered).toBeOK();
  await page.context().clearCookies();
  await page.goto('/signup-email?returnTo=%2Flibrary');
  await expect(page).toHaveURL('/sign-in?returnTo=%2Flibrary');
  await page.getByLabel('Username or email', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await press(page, 'Sign in');
  await expect(page).toHaveURL('/library');

  await page.goto('/signup-email?returnTo=%2Flibrary');
  await expect(question(page)).toBeFocused();
  await addressField(page).fill(address);
  await press(page, 'Send code');
  const password = page.getByLabel('Revue password', { exact: true });
  await expect(password).toBeFocused();
  await expect(password).toHaveAccessibleDescription('We ask again after 10 minutes.');
  expect(await savedEmail(page)).toEqual({ available: true, verified: null, waiting: null });
  await password.fill('not my password');
  await press(page, 'Send code');
  await expect(password).toHaveAccessibleDescription('That password isn’t right.');
  await expect(password).toBeFocused();
  await password.fill(PASSWORD);
  await press(page, 'Send code');
  await codeField(page).fill(await codeSentTo(pilot, address));
  await press(page, 'Confirm');
  await expect(page).toHaveURL('/library');
});

test('the longest address and username fit the smallest phone at twice the text size', async ({ page }) => {
  const address = longestAddress('new');
  const saved = { available: true, verified: null, waiting: null as string | null };
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'w'.repeat(32) } }));
  await page.route('**/api/v1/auth/csrf', (route) =>
    route.fulfill({ json: { headerName: 'X-XSRF-TOKEN', token: 'token', username: 'w'.repeat(32) } }),
  );
  await page.route('**/api/v1/me/email', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: saved });
    const sent = new URLSearchParams(route.request().postData() ?? '');
    if (!sent.has('password')) {
      return route.fulfill({ status: 400, json: { type: '/problems/password-required' } });
    }
    saved.waiting = sent.get('email');
    return route.fulfill({ status: 202 });
  });
  await page.route('**/api/v1/me/email/confirm', (route) =>
    route.fulfill({ status: 409, json: { type: '/problems/email-in-use' } }),
  );
  const expectNoSidewaysScroll = async (state: string) =>
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), state).toBe(320);

  await page.goto('/signup-email');
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
  await addressField(page).fill(address);
  await press(page, 'Send code');
  await page.getByLabel('Revue password', { exact: true }).fill(PASSWORD);
  await expectNoSidewaysScroll('question');
  await press(page, 'Send code');
  await codeField(page).fill('88888888');
  await expectNoSidewaysScroll('code');
  const hiddenCodeWidth = await codeField(page).evaluate(
    (field: HTMLInputElement) => field.scrollWidth - field.clientWidth,
  );
  expect(hiddenCodeWidth, 'the whole code must fit its field').toBeLessThanOrEqual(0);
  await press(page, 'Confirm');
  await expect(page.getByRole('alert')).toContainText('Another Revue account uses this email.');
  await expect(page.getByRole('button', { name: 'Edit email', exact: true })).toBeInViewport({ ratio: 1 });
  await expectNoSidewaysScroll('email in use');
});

test('the phone keyboard leaves the email field and Send code in view', async ({ browser, pilot }) => {
  const context = await browser.newContext({
    baseURL: pilot.origin,
    isMobile: true,
    hasTouch: true,
    viewport: { width: 320, height: 568 },
    screen: { width: 320, height: 568 },
  });
  try {
    const page = await context.newPage();
    const { address } = await signUp(page);
    const openKeyboard = () =>
      page.evaluate(() => {
        Object.defineProperty(window.visualViewport!, 'height', { configurable: true, value: 300 });
        window.visualViewport!.dispatchEvent(new Event('resize'));
      });
    const expectAboveKeyboard = async (name: string) => {
      const bottomOf = (element: Element) => element.getBoundingClientRect().bottom;
      const button = page.getByRole('button', { name, exact: true });
      await expect.poll(() => button.evaluate(bottomOf), name).toBeLessThanOrEqual(300);
      await expect.poll(() => button.evaluate((element) => element.getBoundingClientRect().top)).toBeGreaterThan(0);
    };
    await addressField(page).tap();
    await openKeyboard();
    await expectAboveKeyboard('Send code');
    await expect(addressField(page)).toBeInViewport({ ratio: 1 });
    await addressField(page).fill(address);
    await page.getByRole('button', { name: 'Send code', exact: true }).tap();
    await expect(codeField(page)).toBeFocused();
    await expectAboveKeyboard('Confirm');
    await expect(codeField(page)).toBeInViewport({ ratio: 1 });
  } finally {
    await context.close();
  }
});
