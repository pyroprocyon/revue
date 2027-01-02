import type { Page, PlaywrightWorkerArgs } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, registrationHeaders, PASSWORD } from './fixtures';

const NEW_PASSWORD = 'kape at tsokolate';
const DATABASE_WAKING = { status: 503, headers: { 'Retry-After': '1' } };

type Pilot = { origin: string; emailsTo: (address: string) => { subject: string; text: string }[] };

function codesSentTo(pilot: Pilot, address: string) {
  return pilot
    .emailsTo(address)
    .filter(({ subject }) => subject === 'Set a new password for Revue')
    .map(({ text }) => /^\d{8}$/m.exec(text)?.[0] ?? '');
}

async function resetCodeSentTo(pilot: Pilot, address: string) {
  await expect.poll(() => codesSentTo(pilot, address).length).toBe(1);
  return codesSentTo(pilot, address)[0]!;
}

/** A learner with a confirmed email who is signed in on another device. */
async function learnerWithEmail(playwright: PlaywrightWorkerArgs['playwright'], pilot: Pilot) {
  const username = `reset_${randomUUID().slice(0, 12)}`;
  const address = `${username}@example.com`;
  const device = await playwright.request.newContext({ baseURL: pilot.origin });
  const registered = await device.post('/api/v1/auth/register', {
    form: { username, password: PASSWORD },
    headers: await registrationHeaders(device),
  });
  await expect(registered).toBeOK();
  const { headerName, token } = await (await device.get('/api/v1/auth/csrf')).json();
  const send = (action: string, form: Record<string, string>) =>
    device.post(`/api/v1/me/email${action}`, { form, headers: { [headerName]: token, 'X-Revue-Learner': username } });
  await expect(await send('', { email: address, password: PASSWORD })).toBeOK();
  await expect.poll(() => pilot.emailsTo(address).length, { timeout: 20_000 }).toBe(1);
  const code = /^\d{8}$/m.exec(pilot.emailsTo(address)[0]!.text)?.[0] ?? '';
  await expect(await send('/confirm', { code })).toBeOK();
  return { username, address, device };
}

const nameField = (page: Page) => page.getByLabel('Username or email', { exact: true });
const codeField = (page: Page) => page.getByLabel('8-digit code', { exact: true });

async function askForCode(page: Page, name: string) {
  await page.goto('/forgot-password');
  await nameField(page).fill(name);
  await page.getByRole('button', { name: 'Send code', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Change password' })).toBeVisible();
}

async function change(page: Page, code: string) {
  await codeField(page).fill(code);
  await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Change', exact: true }).click();
}

async function signInWithNewPassword(page: Page) {
  await page.getByLabel('Password', { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/today$/);
}

test('a locked-out learner sets a new password with a code and every old session ends @student-journey', async ({
  page,
  pilot,
  playwright,
}) => {
  const { username, address, device } = await learnerWithEmail(playwright, pilot);
  await page.goto('/sign-in');
  await nameField(page).fill(username);
  await page.getByLabel('Password', { exact: true }).fill('not my password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Username, email or password is incorrect');
  await page.getByRole('link', { name: 'Forgot password?', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Forgot password?' })).toBeFocused();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(nameField(page)).toHaveValue(username);
  await page.getByRole('link', { name: 'Forgot password?', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Forgot password?' })).toBeFocused();
  await expect(nameField(page)).toHaveValue(username);
  await page.getByRole('button', { name: 'Send code', exact: true }).click();
  await expect(codeField(page)).toBeFocused();
  await expect(
    page.getByText(`We email a code only if ${username} has a recovery email, up to 2 a day.`),
  ).toBeVisible();

  const code = await resetCodeSentTo(pilot, address);
  // A phone can reload the page while the learner reads their mail.
  await page.reload();
  await expect(page.getByText(/^Send again/)).toBeVisible();
  await change(page, code === '12345678' ? '87654321' : '12345678');
  await expect(page.getByRole('alert')).toHaveText(
    'That code isn’t right or no longer works. Use the one in the newest email, or send a new code.',
  );
  await change(page, code);

  await expect(page.getByText('Password changed', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(nameField(page)).toHaveValue(username);
  await signInWithNewPassword(page);
  expect((await device.get('/api/v1/me')).status()).toBe(401);
  expect(codesSentTo(pilot, address)).toHaveLength(1);
  await device.dispose();
});

test.describe('on one network', () => {
  test.use({ extraHTTPHeaders: { 'CF-Connecting-IP': '203.0.113.45' } });

  test('a reset lets a learner sign in at once after five wrong passwords', async ({ page, pilot, playwright }) => {
    test.setTimeout(60_000);
    const { username, address, device } = await learnerWithEmail(playwright, pilot);
    await device.dispose();
    const untilCountsRestart = () => 600_000 - (Date.now() % 600_000);
    await expect.poll(untilCountsRestart, { timeout: 20_000 }).toBeGreaterThan(15_000);
    await page.goto('/sign-in');
    await nameField(page).fill(username);
    const signIn = async (password: string) => {
      await page.getByLabel('Password', { exact: true }).fill(password);
      await page.getByRole('button', { name: /^(Sign in|Try again)$/ }).click();
    };
    for (let wrong = 1; wrong <= 5; wrong++) {
      await signIn('not my password');
      await expect(page.getByRole('alert')).toHaveText('Username, email or password is incorrect');
    }
    await signIn(PASSWORD);
    await expect(page.getByRole('alert')).toHaveText(/^Too many wrong passwords\. Reset your password by email/);

    await page.getByRole('link', { name: 'Reset password', exact: true }).click();
    await expect(nameField(page)).toHaveValue(username);
    await page.getByRole('button', { name: 'Send code', exact: true }).click();
    await change(page, await resetCodeSentTo(pilot, address));
    await signInWithNewPassword(page);
  });
});

test('an email address finds the account and signs in with the new password', async ({ page, pilot, playwright }) => {
  const { address, device } = await learnerWithEmail(playwright, pilot);
  await device.dispose();
  await page.clock.install();
  await askForCode(page, address.toUpperCase());
  await page.clock.fastForward(61_000);
  await expect(page.getByRole('button', { name: 'Send a new code', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Send a new code', exact: true })).toBeVisible();
  await expect(page.getByText(address.toUpperCase(), { exact: true })).toBeVisible();

  await change(page, await resetCodeSentTo(pilot, address));
  await expect(nameField(page)).toHaveValue(address.toUpperCase());
  await signInWithNewPassword(page);
});

test('a signed-in learner who forgot the password resets it from Account', async ({ page, pilot, playwright }) => {
  const { username, address, device } = await learnerWithEmail(playwright, pilot);
  await device.dispose();
  await page.goto('/sign-in?returnTo=%2Faccount');
  await nameField(page).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();

  const tryWrongPassword = async () => {
    await page.getByRole('button', { name: 'Password', exact: true }).click();
    await page.getByLabel('Current password', { exact: true }).fill('not my password');
    await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
    await page.getByLabel('New password', { exact: true }).press('Enter');
    await expect(page.getByRole('alert')).toHaveText('That password isn’t right.');
    await page.getByRole('link', { name: 'Reset by email', exact: true }).click();
    await expect(nameField(page)).toHaveValue(username);
  };
  await tryWrongPassword();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
  await tryWrongPassword();
  await page.getByRole('button', { name: 'Send code', exact: true }).click();
  await expect(codeField(page)).toBeFocused();

  const code = await resetCodeSentTo(pilot, address);
  await page.reload();
  await expect(page.getByText('This signs you out on every device.')).toBeVisible();
  await change(page, code);

  await expect(page.getByText('Password changed', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Faccount$/);
  await expect(nameField(page)).toHaveValue(username);
  await page.getByLabel('Password', { exact: true }).fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
});

test('a learner who lost the page uses the code in a new one by typing the name again', async ({
  page,
  context,
  pilot,
  playwright,
}) => {
  const { username, address, device } = await learnerWithEmail(playwright, pilot);
  await device.dispose();
  await askForCode(page, username);
  const code = await resetCodeSentTo(pilot, address);

  const newPage = await context.newPage();
  await newPage.goto('/forgot-password');
  await newPage.getByRole('link', { name: 'I already have a code', exact: true }).click();
  await expect(newPage.getByText('Use the newest code we sent. It works for 30 minutes.')).toBeVisible();
  await change(newPage, code);
  await expect(newPage.getByRole('alert')).toHaveText('Enter your username or email.');
  await expect(nameField(newPage)).toBeFocused();
  await nameField(newPage).fill(username);
  await newPage.getByRole('button', { name: 'Change', exact: true }).click();
  await signInWithNewPassword(newPage);
  expect(codesSentTo(pilot, address)).toHaveLength(1);
});

test('the page waits for a sleeping database, and a lost answer leads to sign-in', async ({
  page,
  pilot,
  playwright,
}) => {
  const { username, address, device } = await learnerWithEmail(playwright, pilot);
  await device.dispose();
  await page.route('**/api/v1/auth/password-reset', (route) => route.fulfill(DATABASE_WAKING), { times: 1 });
  await askForCode(page, username);
  await page.route(
    '**/api/v1/auth/password-reset/confirm',
    async (route) => {
      expect((await route.fetch()).status()).toBe(204);
      await route.abort('failed');
    },
    { times: 1 },
  );
  await page.route('**/api/v1/auth/password-reset/confirm', (route) => route.fulfill(DATABASE_WAKING), { times: 1 });
  await change(page, await resetCodeSentTo(pilot, address));

  await expect(page.getByRole('heading', { name: 'Sign in to check your password' })).toBeFocused();
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(nameField(page)).toHaveValue(username);
  await signInWithNewPassword(page);
});

test('an unknown name sees the same pages as a known one', async ({ context, pilot, playwright }) => {
  const { username, device } = await learnerWithEmail(playwright, pilot);
  await device.dispose();
  const pagesFor = async (name: string) => {
    const page = await context.newPage();
    await askForCode(page, name);
    const main = page.locator('main');
    const asked = await main.innerText();
    await change(page, '12345678');
    await expect(page.getByRole('alert')).toBeVisible();
    return [asked, await main.innerText()].map((text) => text.replaceAll(name, 'NAME').replace(/in \d+s/, 'in 60s'));
  };
  expect(await pagesFor(`nobody_${randomUUID().slice(0, 12)}`)).toEqual(await pagesFor(username));
});

// The local part and each part of the domain are as long as an address allows.
const LONGEST_ADDRESS = `${'a'.repeat(64)}@${`${'b'.repeat(62)}.`.repeat(2)}${'c'.repeat(60)}.co`;

async function refuseEveryCode(page: Page) {
  await page.route('**/api/v1/auth/password-reset', (route) => route.fulfill({ status: 202 }));
  await page.route('**/api/v1/auth/password-reset/confirm', (route) =>
    route.fulfill({ status: 400, json: { type: '/problems/code-not-accepted' } }),
  );
}

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 667 } });

  test('a tap on Change right after typing reaches the button on a scrolled page', async ({ page }) => {
    await refuseEveryCode(page);
    await askForCode(page, LONGEST_ADDRESS);
    await codeField(page).fill('12345678');
    await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Change', exact: true }).tap();
    await expect(page.getByRole('alert')).toContainText('That code isn’t right');
  });
});

test('the busiest reset page fits the smallest phone at twice the text size', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await refuseEveryCode(page);
  await askForCode(page, LONGEST_ADDRESS);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await change(page, '12345678');
  await expect(page.getByRole('alert')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  for (const name of ['Back', 'Change', 'Send again']) {
    const target = page.getByText(name, { exact: name !== 'Send again' }).first();
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    expect(box.x, name).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, name).toBeLessThanOrEqual(320);
  }
});
