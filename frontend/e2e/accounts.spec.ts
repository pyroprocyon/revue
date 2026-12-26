import type { Locator, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  test,
  expect,
  signOut,
  PASSWORD,
  PILOT_INVITE_CODE,
  openAccount,
  openSignup,
  skipRecoveryEmail,
  lowercaseOffsetBelowMiddle,
  moveClockPastSessionReuse,
} from './fixtures';

const username = () => `learner_${randomUUID().replaceAll('-', '').slice(0, 24)}`;

async function register(page: Page, name: string) {
  await page.getByRole('textbox', { name: 'Username' }).fill(name);
  await page.getByLabel(/^Password/).fill(PASSWORD);
  const returnTo = new URL(page.url()).searchParams.get('returnTo');
  const response = page.waitForResponse(
    (result) => result.url().endsWith('/api/v1/auth/register') && result.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Create account' }).click();
  const result = await response;
  if (result.ok()) await skipRecoveryEmail(page);
  if (result.ok() && !returnTo) {
    await expect(page).toHaveURL(/\/today$/);
    await openAccount(page);
  }
  return result;
}

async function askToDelete(page: Page, password = PASSWORD) {
  const trigger = page.getByRole('button', { name: /^Delete account/ });
  const question = page.getByRole('region', { name: 'Delete account?' });
  const passwordField = question.getByLabel('Password', { exact: true });
  await expect(trigger.or(passwordField)).toBeVisible();
  if (await trigger.isVisible()) await trigger.click();
  await passwordField.fill(password);
  await question.getByRole('button', { name: 'Delete', exact: true }).click();
  return question;
}

async function fillPasswordChange(page: Page, currentPassword: string, newPassword: string) {
  const row = page.getByRole('button', { name: 'Password', exact: true });
  if ((await row.getAttribute('aria-expanded')) === 'false') await row.click();
  await page.getByLabel('Current password', { exact: true }).fill(currentPassword);
  const field = page.getByLabel('New password', { exact: true });
  await field.fill('');
  await field.pressSequentially(newPassword);
}

async function signIn(page: Page, name: string, password = PASSWORD) {
  await page.getByRole('textbox', { name: 'Username' }).fill(name);
  await page.getByLabel(/^Password/).fill(password);
  const returnTo = new URL(page.url()).searchParams.get('returnTo');
  const response = page.waitForResponse(
    (result) => result.url().endsWith('/api/v1/auth/login') && result.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Sign in' }).click();
  const result = await response;
  if (result.ok() && !returnTo) {
    await expect(page).toHaveURL(/\/today$/);
    await openAccount(page);
  }
  return result;
}

test('opening home with an existing session never flashes the public landing at 375px', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openSignup(page, pilot.signupUrl);
  await register(page, username());
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector('.landing-hero')) document.documentElement.dataset.landingSeen = 'true';
    }).observe(document, { childList: true, subtree: true });
  });
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/auth/session', async (route) => {
    await pending;
    await route.continue();
  });
  try {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Get that ‘I know this’ feeling.' })).toHaveCount(0);
    await expect(page.getByRole('status')).toHaveText('Checking your session…');
    release();
    await expect(page).toHaveURL(/\/today$/);
    await expect(page.getByRole('heading', { name: 'Your review', exact: true })).toBeFocused();
    expect(await page.locator('html').getAttribute('data-landing-seen')).toBeNull();
  } finally {
    release();
  }
});

test('a learner registers with eight characters, reloads, signs out and signs back in @student-journey', async ({
  page,
  context,
  pilot,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Get that ‘I know this’ feeling.' })).toBeVisible();
  expect(await context.cookies()).toHaveLength(0);
  await page.goto(pilot.origin + '/i#old-code');
  await expect(page).toHaveURL('/join');
  await expect(page.getByRole('link', { name: 'Browse reviewers' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
  const invite = page.getByLabel('Invite code', { exact: true });
  await invite.fill('incorrect-synthetic-code');
  await invite.press('Enter');
  await expect(page.getByRole('alert')).toContainText('That invite code didn’t match');
  await expect(page).toHaveURL('/join');
  expect((await context.cookies()).find((cookie) => cookie.name === 'SESSION')).toBeUndefined();
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate((code) => navigator.clipboard.writeText(code), PILOT_INVITE_CODE);
  await invite.selectText();
  await invite.press('Control+V');
  await expect(invite).toHaveValue(PILOT_INVITE_CODE);
  await invite.press('Enter');
  await expect(page).toHaveURL('/register');
  await expect(page.getByLabel('Invite code')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: /email/i })).toHaveCount(0);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Privacy notice (opens in a new tab)' })).toBeVisible();
  const notice = context.waitForEvent('page');
  await page.getByRole('link', { name: 'Terms (opens in a new tab)' }).click();
  const terms = await notice;
  await expect(terms.getByRole('heading', { name: 'Terms', exact: true })).toBeVisible();
  await terms.close();
  await expect(page.getByRole('button', { name: 'Create account' })).toBeEnabled();

  const name = username();
  await register(page, name);
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  const firstSession = (await context.cookies()).find((cookie) => cookie.name === 'SESSION');
  expect(firstSession?.httpOnly).toBe(true);
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(page).toHaveURL(/\/today$/);
  await openAccount(page);
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  expect((await context.cookies()).find((cookie) => cookie.name === 'SESSION')?.value).toBe(firstSession?.value);
  await page.reload();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  const me = await page.request.get('/api/v1/me');
  expect(await me.json()).toEqual({ username: name });
  expect(me.headers()['cache-control']).toContain('no-store');

  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in$/);
  expect((await page.request.get('/api/v1/me')).status()).toBe(401);
  await page.goto('/account');
  await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Faccount$/);
  await page.getByRole('textbox', { name: 'Username' }).fill(name);
  const password = page.getByLabel('Password', { exact: true });
  await password.fill(PASSWORD);
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(password).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide password' }).click();
  await expect(password).toHaveAttribute('type', 'password');
  const loginResponse = page.waitForResponse(
    (result) => result.url().endsWith('/api/v1/auth/login') && result.request().method() === 'POST',
  );
  await password.press('Enter');
  expect((await loginResponse).status()).toBe(200);
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  expect((await context.cookies()).find((cookie) => cookie.name === 'SESSION')?.value).not.toBe(firstSession?.value);
});

test('sign-in shows invalid focus after a native validation error and clears it after correction', async ({ page }) => {
  await page.goto('/sign-in');
  const field = page.getByLabel('Username or email');
  await field.focus();
  const pristineBorder = await field.evaluate((element) => getComputedStyle(element).borderTopColor);

  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(field).toBeFocused();
  await expect(field).not.toHaveCSS('border-top-color', pristineBorder);
  await page.emulateMedia({ contrast: 'more' });
  await expect(field).toHaveCSS('outline-color', 'rgb(157, 3, 17)');

  await page.emulateMedia({ contrast: null });
  await field.fill(username());
  await expect(field).toHaveCSS('border-top-color', pristineBorder);

  await page.getByLabel('Password', { exact: true }).focus();
  await page.keyboard.press('Tab');
  const toggle = page.getByRole('button', { name: 'Show password', exact: true });
  await expect(toggle).toBeFocused();
  const focusCircle = toggle.locator('span');
  await expect(focusCircle).toHaveCSS('outline-style', 'solid');
  const geometry = await focusCircle.evaluate((element) => {
    const field = document.getElementById(element.parentElement!.getAttribute('aria-controls')!)!;
    const bounds = field.getBoundingClientRect();
    const circle = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const outline = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    return {
      width: circle.width,
      height: circle.height,
      right: bounds.right - circle.right - outline,
      top: circle.top - bounds.top - outline,
    };
  });
  expect(geometry.width).toBe(geometry.height);
  expect(geometry.right).toBeGreaterThan(0);
  expect(geometry.top).toBeGreaterThan(0);
});

test('inline sign-out stays open while pending and can be retried after an error', async ({ page, pilot }) => {
  await openSignup(page, pilot.signupUrl);
  await register(page, username());
  const trigger = page.getByRole('button', { name: 'Sign out', exact: true });
  const prompt = page.getByRole('region', { name: 'Sign out of Revue?' });
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    '**/api/v1/auth/logout',
    async (route) => {
      await held;
      await route.abort('failed');
    },
    { times: 1 },
  );

  await trigger.click();
  expect(
    Math.abs(await lowercaseOffsetBelowMiddle(prompt.getByRole('button', { name: 'Stay signed in' }))),
  ).toBeLessThanOrEqual(0.5);
  await prompt.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(prompt.getByRole('button', { name: 'Signing out…' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(prompt).toBeVisible();
  await expect(prompt.getByRole('button', { name: 'Stay signed in' })).toBeDisabled();

  const failed = page.waitForEvent('requestfailed', (request) => request.url().endsWith('/api/v1/auth/logout'));
  release();
  await failed;
  await expect(prompt.getByRole('alert')).toContainText('Please try again.');
  await prompt.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test('a learner asks to delete their account, keeps it, asks again and misses the deadline @student-journey', async ({
  page,
  browser,
  pilot,
}) => {
  const name = username();
  await openSignup(page, pilot.signupUrl);
  await register(page, name);
  const otherDevice = await browser.newContext({ baseURL: pilot.origin });
  const otherPage = await otherDevice.newPage();
  await otherPage.goto('/sign-in');
  await signIn(otherPage, name);

  const question = await askToDelete(page, 'not-my-password');
  await expect(question.getByRole('alert')).toHaveText('That password isn’t right.');
  await expect(question.getByLabel('Password', { exact: true })).toBeFocused();
  await askToDelete(page);
  const scheduled = page.getByRole('heading', { name: 'Your account will be deleted' });
  await expect(scheduled).toBeFocused();
  await expect(page.getByText(/^Until \w{3}, \w{3}\s\d{1,2}, \d{1,2}:\d{2}\s[AP]M$/)).toBeVisible();
  expect((await otherPage.request.get('/api/v1/me')).status()).toBe(401);
  await otherDevice.close();
  await page.reload();
  await expect(scheduled).toBeVisible();

  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await signIn(page, name);
  await expect(page.getByRole('heading', { name: 'Keep your account?' })).toBeFocused();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  expect((await page.request.get('/api/v1/me')).status()).toBe(401);
  await page.reload();
  await page.getByRole('button', { name: 'Keep my account' }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByText('You kept your account')).toBeVisible();

  await openAccount(page);
  await askToDelete(page);
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await signIn(page, name);
  await expect(page.getByRole('heading', { name: 'Keep your account?' })).toBeVisible();
  pilot.passDeletionDeadline(name);
  await page.getByRole('button', { name: 'Keep my account' }).click();
  await expect(page.getByRole('heading', { name: 'This account can’t be kept' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'This account can’t be kept' })).toBeVisible();
});

test('a deletion request whose answer is lost asks the learner to sign in', async ({ page, pilot }) => {
  await openSignup(page, pilot.signupUrl);
  const name = username();
  await register(page, name);
  await page.route(
    '**/api/v1/me/deletion',
    async (route) => {
      await route.fetch();
      await route.abort('failed');
    },
    { times: 1 },
  );
  await askToDelete(page);
  await expect(page.getByRole('heading', { name: 'Sign in to check your account' })).toBeVisible();
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await signIn(page, name);
  await expect(page.getByRole('heading', { name: 'Keep your account?' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test('a learner changes their password, stays signed in here and signs out every other device @student-journey', async ({
  page,
  browser,
  pilot,
}) => {
  const name = username();
  const newPassword = 'kape at tsokolate';
  await openSignup(page, pilot.signupUrl);
  await register(page, name);
  const otherDevice = await browser.newContext({ baseURL: pilot.origin });
  const otherPage = await otherDevice.newPage();
  await otherPage.goto('/sign-in');
  await signIn(otherPage, name);

  const row = page.getByRole('button', { name: 'Password', exact: true });
  const form = page.getByRole('region', { name: 'Password', exact: true });
  const change = form.getByRole('button', { name: 'Change', exact: true });
  await fillPasswordChange(page, 'not-my-password', newPassword);
  const newField = form.getByLabel('New password', { exact: true });
  await expect(newField).toHaveValue(newPassword);
  await expect(newField).toHaveAttribute('type', 'text');
  const navigation = (await page.getByRole('navigation', { name: 'Your workspace' }).boundingBox())!;
  const changeEnd = () => change.evaluate((button) => button.getBoundingClientRect().bottom);
  await page.evaluate(
    (distance) => window.scrollBy({ top: distance, behavior: 'instant' }),
    (await changeEnd()) - navigation.y + 8,
  );
  await newField.press('Enter');
  await expect(form.getByRole('alert')).toHaveText('That password isn’t right.');
  await expect(form.getByLabel('Current password', { exact: true })).toBeFocused();
  await expect.poll(changeEnd, 'the problem must not push Change under the navigation').toBeLessThan(navigation.y);

  await fillPasswordChange(page, PASSWORD, PASSWORD);
  await change.click();
  await expect(form.getByRole('alert')).toHaveText('That’s your current password. Choose a different one.');
  await expect(newField).toBeFocused();

  await fillPasswordChange(page, PASSWORD, newPassword);
  await change.click();
  await expect(page.getByText('Your other devices are signed out.')).toBeVisible();
  await expect(row).toHaveAccessibleDescription('Changed just now');
  await expect(row).toBeFocused();
  expect((await otherPage.request.get('/api/v1/me')).status()).toBe(401);
  await otherDevice.close();

  await page.reload();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  await expect(row).toHaveAccessibleDescription('');
  await signOut(page);
  expect((await signIn(page, name)).status()).toBe(401);
  await expect(page.locator('#account-error')).toBeFocused();
  await signIn(page, name, newPassword);
  await expect(page.getByText(name, { exact: true })).toBeVisible();
});

test('a password change whose answer is lost asks for a sign-in with the new password', async ({
  page,
  context,
  playwright,
  pilot,
}) => {
  const name = username();
  const newPassword = 'kape at tsokolate';
  await openSignup(page, pilot.signupUrl);
  await register(page, name);
  await page.route(
    '**/api/v1/me/password',
    async (route) => {
      // Sent from outside the browser, so the new session's cookie is lost with the answer.
      const outside = await playwright.request.newContext({ storageState: await context.storageState() });
      const answer = await outside.fetch(route.request());
      expect(answer.status()).toBe(204);
      await outside.dispose();
      await route.abort('failed');
    },
    { times: 1 },
  );
  await fillPasswordChange(page, PASSWORD, newPassword);
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to check your password' })).toBeFocused();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await signIn(page, name, newPassword);
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText(name, { exact: true })).toBeVisible();
});

test('existing learners keep their shared-set destination when switching to sign-in', async ({ page, pilot }) => {
  const name = username();
  await openSignup(page, pilot.signupUrl);
  await register(page, name);
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in$/);
  const signupUrl = new URL(pilot.signupUrl);
  signupUrl.searchParams.set('returnTo', '/sets/watawat-at-lupang-hinirang');
  await openSignup(page, signupUrl.href);
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back', exact: true })).toBeVisible();
  await signIn(page, name);
  await expect(page).toHaveURL(/\/sets\/watawat-at-lupang-hinirang$/);
  await expect(page.getByRole('heading', { name: 'Watawat at Lupang Hinirang', exact: true })).toBeVisible();
  const brand = page.getByRole('link', { name: 'Revue', exact: true });
  await expect(brand).toHaveAttribute('href', '/today');
  await brand.click();
  await expect(page.getByRole('heading', { name: 'Your review', exact: true })).toBeVisible();
});

test('two browsers keep separate accounts after a duplicate username', async ({ page, browser, pilot }) => {
  const first = username();
  await openSignup(page, pilot.signupUrl);
  await register(page, first);
  await expect(page.getByText(first, { exact: true })).toBeVisible();
  const otherContext = await browser.newContext({ baseURL: pilot.origin });
  try {
    const other = await otherContext.newPage();
    await openSignup(other, pilot.signupUrl);
    await register(other, first);
    await expect(other.getByRole('alert')).toContainText('That username is unavailable');
    expect((await other.request.get('/api/v1/me')).status()).toBe(401);
    const second = username();
    await register(other, second);
    await expect(other.getByText(second, { exact: true })).toBeVisible();
    expect(await (await page.request.get('/api/v1/me')).json()).toEqual({ username: first });
    expect(await (await other.request.get('/api/v1/me')).json()).toEqual({ username: second });
    await signOut(other);
    await expect(other).toHaveURL(/\/sign-in$/);
    expect((await page.request.get('/api/v1/me')).status()).toBe(200);
  } finally {
    await otherContext.close();
  }
});

test('public account and policy pages keep one contact route without account cookies', async ({ page, context }) => {
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await expect(page.getByRole('navigation', { name: 'Help and policies' })).toHaveCount(0);
    if (width < 768) await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
    for (const route of ['/sign-in', '/privacy', '/terms']) {
      await page.goto(route);
      const support =
        route === '/privacy'
          ? page.getByRole('link', { name: 'Contact us', exact: true })
          : page.locator('a[href="mailto:revuetayo@gmail.com"]');
      await expect(support).toHaveCount(1);
      await expect(support).toHaveAttribute(
        'href',
        route === '/privacy' ? '/terms#help-and-corrections' : 'mailto:revuetayo@gmail.com',
      );
      await expect(support).toBeVisible();
      const size = await page.evaluate(() => ({ width: innerWidth, content: document.documentElement.scrollWidth }));
      expect(size.content).toBeLessThanOrEqual(size.width);
      if (route === '/privacy') {
        await support.click();
        await expect(page).toHaveURL(/\/terms#help-and-corrections$/);
        await expect(page.locator('#help-and-corrections')).toBeInViewport();
      }
      if (route === '/privacy' || route === '/terms') {
        await page.getByRole('link', { name: 'Back to sign in', exact: true }).click();
        await expect(page).toHaveURL(/\/sign-in$/);
        await expect(page.getByRole('heading', { name: 'Welcome back', exact: true })).toBeVisible();
      }
    }
  }
  expect(await context.cookies()).toHaveLength(0);
});

test('privacy details and contact remain reachable with a keyboard and enlarged text', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByText(/the quizzes and exams you add with their results/)).toContainText(
    'improve the app and its exam predictions, and to plan paid features and prices.',
  );
  await expect(page.getByText('Can’t sign in, need your data fixed, or want a copy of it? Email us.')).toBeVisible();
  const details = page.locator('details');
  await expect(details).not.toHaveAttribute('open');
  await details.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(details).toHaveAttribute('open', '');
  await expect(details).toContainText('backups can hold a copy for up to about 30 days');
  await expect(details).toContainText(
    'Other companies host it, store your data outside the Philippines and run our support inbox.',
  );
  await expect(details).toContainText('They may see your IP address');
  await expect(details).toContainText('We measure which pages are opened and how fast they load, without cookies.');
  await expect(details).toContainText('we count tries from each internet connection');
  await expect(details).toContainText('On the Create account page, we may ask Cloudflare');
  await expect(details).toContainText('keeps a copy of each account email we send you for 30 days.');
  await expect(details).not.toContainText(/Render|Neon|Google|Resend|GitHub/);
  const content = page.getByRole('main');
  expect(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight)).toBe(true);
  await page.getByRole('link', { name: 'Skip to content', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(content).toBeFocused();
  const before = await page.evaluate(() => scrollY);
  await page.keyboard.press('PageDown');
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await page.getByRole('link', { name: 'Contact us', exact: true }).click();
  await expect(page).toHaveURL(/\/terms#help-and-corrections$/);
  await expect(page.locator('#help-and-corrections')).toBeInViewport();
});

test('returning to Account reports a slow check once and restores focus without shifting the content', async ({
  page,
  pilot,
}) => {
  await openSignup(page, pilot.signupUrl);
  await register(page, username());
  const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
  await expect(signOut).toBeVisible();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(async () => {
    document.documentElement.style.fontSize = '200%';
    await document.fonts.ready;
  });
  const heading = page.getByRole('heading', { name: 'Your account' });
  await signOut.focus();
  const initialTop = await heading.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
  let requests = 0;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/me', async (route) => {
    requests += 1;
    await pending;
    await route.continue();
  });
  const controlsPaused = () => signOut.evaluate((element) => element.closest('[inert]') !== null);
  try {
    await moveClockPastSessionReuse(page);
    const recheck = page.waitForRequest((request) => request.url().endsWith('/api/v1/me'));
    await page.evaluate(() => {
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await recheck;
    await expect.poll(controlsPaused).toBe(true);
    await expect(page.getByRole('status')).toHaveText('Checking your session…');
    await expect(signOut).not.toBeFocused();
    const inertHeading = page.getByText('Your account', { exact: true });
    expect(await inertHeading.evaluate((element) => element.getBoundingClientRect().top + window.scrollY)).toBe(
      initialTop,
    );
  } finally {
    release();
  }
  await expect.poll(controlsPaused).toBe(false);
  await expect(page.getByRole('status')).toHaveCount(0);
  await expect(signOut).toBeFocused();
  expect(requests).toBe(1);
});

test.describe('workspace touch navigation', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('one tap opens the chosen tab on entry and resets a Library link during a slow return', async ({
    page,
    pilot,
  }) => {
    await openSignup(page, pilot.signupUrl);
    await register(page, username());
    await expect(page.locator('html')).toHaveCSS('overscroll-behavior-y', 'none');
    let checks = 0;
    let release!: () => void;
    let pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/v1/me', async (route) => {
      checks++;
      await pending;
      await route.continue();
    });
    const tabs = page.locator('nav[aria-label="Your workspace"]');
    try {
      await page.goto('/library');
      await tabs.locator('a[href="/wins"]').tap();
      await expect(page).toHaveURL('/wins');
      const title = page.getByRole('heading', { name: 'Wins', exact: true });
      await expect(title).toHaveCount(0);
      release();
      await expect(title).toBeVisible();
      expect(checks).toBe(1);
      await page.goto('/library#my-decks-heading');
      await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
      pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      await moveClockPastSessionReuse(page);
      const resume = () =>
        page.evaluate(() => {
          window.dispatchEvent(new Event('blur'));
          window.dispatchEvent(new Event('focus'));
        });
      await resume();
      await expect.poll(() => checks).toBe(3);
      await tabs.getByRole('link', { name: 'Library' }).tap();
      await resume();
      release();
      await expect(page).toHaveURL('/library');
      expect(checks).toBe(3);
    } finally {
      release();
    }
  });
});

test.describe('settings rows on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 763 } });

  test('opening Delete account while Password is open never scrolls the page up', async ({ page }) => {
    await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'phone_learner' } }));
    await page.route('**/api/v1/me/study-settings', (route) => route.fulfill({ json: { dailyNewCardLimit: 10 } }));
    await page.goto('/account');
    await page.getByRole('button', { name: 'Password', exact: true }).tap();
    await expect(page.getByLabel('New password', { exact: true })).toBeVisible();
    const scrollAtTap = await page.evaluate(() => {
      scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
      return scrollY;
    });
    expect(scrollAtTap).toBeGreaterThan(0);
    const highestScroll = await page.evaluateHandle(() => {
      const highest = { y: scrollY };
      addEventListener('scroll', () => (highest.y = Math.min(highest.y, scrollY)));
      return highest;
    });

    await page.getByRole('button', { name: 'Delete account', exact: true }).tap();
    const keep = page.getByRole('button', { name: 'Keep', exact: true });
    await expect(keep).toBeFocused();
    await expect(keep).toBeInViewport({ ratio: 1 });
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(scrollAtTap);
    expect(await highestScroll.evaluate(({ y }) => y)).toBe(scrollAtTap);
  });
});

test.describe('the pinned title on Account', () => {
  test.use({ hasTouch: true });

  test('never covers the field being typed in, or pushes the form buttons under the tab bar', async ({ page }) => {
    await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
    await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'typing_learner' } }));
    await page.route('**/api/v1/me/study-settings', (route) => route.fulfill({ json: { dailyNewCardLimit: 10 } }));
    await page.route('**/api/v1/me/password', (route) => route.fulfill({ status: 503 }));
    const header = page.locator('.workspace-page-header');
    const current = page.getByLabel('Current password', { exact: true });
    const isOnTop = (target: Locator) =>
      target.evaluate((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return [y + 1, y + height - 1].every((edge) =>
          element.contains(document.elementFromPoint(x + width / 2, edge)),
        );
      });

    for (const [width, height, keyboard] of [
      [1133, 700, 400],
      [1376, 988, 480],
    ]) {
      const context = `${width} x ${height}`;
      await page.setViewportSize({ width, height });
      await page.goto('/account');
      await expect(header, context).toHaveCSS('position', 'sticky');
      await page.getByRole('button', { name: 'Password', exact: true }).tap();
      await current.tap();
      await page.evaluate((visibleHeight) => {
        const viewport = window.visualViewport!;
        Object.defineProperty(viewport, 'height', { configurable: true, value: visibleHeight });
        viewport.dispatchEvent(new Event('resize'));
      }, height - keyboard);
      await expect(header, context).not.toHaveCSS('position', 'sticky');
      await expect.poll(() => isOnTop(current), context).toBe(true);
    }

    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/account');
    await page.getByRole('button', { name: 'Password', exact: true }).tap();
    await current.fill(PASSWORD);
    await page.getByLabel('New password', { exact: true }).fill('kape at tsokolate');
    const change = page.getByRole('button', { name: 'Change', exact: true });
    await change.click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect.poll(() => isOnTop(change)).toBe(true);
  });
});

test('a fresh tab follows sign-out and account switches in another tab @student-journey', async ({
  page,
  context,
  pilot,
}) => {
  const first = username();
  const second = username();
  await openSignup(page, pilot.signupUrl);
  await register(page, second);
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in$/);
  await openSignup(page, pilot.signupUrl);
  await register(page, first);
  await expect(page.getByText(first, { exact: true })).toBeVisible();

  const peer = await context.newPage();
  await peer.goto(pilot.origin + '/account');
  await expect(peer.getByText(first, { exact: true })).toBeVisible();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let checks = 0;
  await page.route('**/api/v1/me', async (route) => {
    checks++;
    if (checks === 1) {
      const signedOut = await route.fetch();
      await pending;
      await route.fulfill({ response: signedOut });
    } else {
      await route.continue();
    }
  });
  try {
    await signOut(peer);
    await expect(peer).toHaveURL(/\/sign-in$/);
    await expect.poll(() => checks).toBe(1);
    await signIn(peer, second);
    await expect(page.getByText(second, { exact: true })).toBeVisible();
    expect(checks).toBe(2);
  } finally {
    release();
  }
  await signOut(peer);
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  expect(checks).toBe(3);
});

test('the registration page requires a browser grant and keeps it on reload @student-journey', async ({
  page,
  browser,
  pilot,
}) => {
  await page.goto('/register?returnTo=%2Fpublished&invite=ignored#old-code');
  await expect(page).toHaveURL('/join?returnTo=%2Fpublished');
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toHaveAttribute(
    'href',
    '/sign-in?returnTo=%2Fpublished',
  );
  await page.goto('/i?returnTo=https%3A%2F%2Fexample.org#old-code');
  await expect(page).toHaveURL('/join');
  await page.getByLabel('Invite code').fill(PILOT_INVITE_CODE);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL('/register');
  const other = await browser.newContext({ baseURL: pilot.origin });
  try {
    const direct = await other.newPage();
    await direct.goto('/register');
    await expect(direct).toHaveURL('/join');
    const csrf = await (await direct.request.get('/api/v1/auth/csrf')).json();
    const response = await direct.request.post('/api/v1/auth/register', {
      headers: { [csrf.headerName]: csrf.token },
      form: { username: username(), password: PASSWORD },
    });
    expect(response.status()).toBe(403);
    expect((await response.json()).type).toBe('/problems/signup-invite-required');
  } finally {
    await other.close();
  }
  await page.reload();
  const name = username();
  await register(page, name);
  await expect(page.getByText(name, { exact: true })).toBeVisible();
});

test('opening a legacy fragment in the same tab preserves signup fields and the return destination', async ({
  page,
}) => {
  const path = '/register?returnTo=%2Flibrary';
  const name = username();
  await openSignup(page, path);
  const usernameField = page.getByLabel('Username', { exact: true });
  const password = page.getByLabel('Password', { exact: true });
  await usernameField.fill(name);
  await password.fill(PASSWORD);
  await page.goto(path + '#invite=legacy');
  await expect(page).toHaveURL(path);
  await expect(usernameField).toHaveValue(name);
  await expect(password).toHaveValue(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await skipRecoveryEmail(page);
  await expect(page).toHaveURL('/library');
});

test('losing a signup grant while the form is open returns to Join with the validated destination', async ({
  page,
  context,
}) => {
  const destination = '/sets/watawat-at-lupang-hinirang';
  await openSignup(page, `/register?returnTo=${encodeURIComponent(destination)}`);
  await page.getByLabel('Username', { exact: true }).fill(username());
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await context.clearCookies({ name: 'SESSION' });
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(`/join?returnTo=${encodeURIComponent(destination)}`);
  await expect(page.getByLabel('Invite code')).toBeVisible();
});

test('a learner can sign in after the successful registration response is lost', async ({ page, pilot }) => {
  await openSignup(page, pilot.signupUrl);
  const name = username();
  await page.getByLabel('Username', { exact: true }).fill(name);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.route(
    '**/api/v1/auth/register',
    async (route) => {
      expect((await route.fetch()).status()).toBe(200);
      await route.abort('failed');
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('alert')).toContainText('then try signing in');
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  expect((await signIn(page, name)).status()).toBe(200);
  await expect(page.getByText(name, { exact: true })).toBeVisible();
});

test('first sign-in while offline gives guidance and recovers after reconnecting @student-journey', async ({
  page,
  context,
  pilot,
}) => {
  const name = username();
  await openSignup(page, pilot.signupUrl);
  await register(page, name);
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.reload();
  await page.getByRole('textbox', { name: 'Username' }).fill(name);
  await page.getByLabel(/^Password/).fill(PASSWORD);
  await context.setOffline(true);
  try {
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Check your connection');
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
    await expect(page.getByLabel(/^Password/)).toHaveValue('');
  } finally {
    await context.setOffline(false);
  }
  await signIn(page, name);
  await expect(page.getByText(name, { exact: true })).toBeVisible();
});

test('a guest can open a share link and find a trial from Start studying @student-journey', async ({ page }) => {
  const summary = await page.request.get('/api/v1/public-sets/watawat-at-lupang-hinirang');
  expect(summary.ok()).toBe(true);
  const { shareCode } = (await summary.json()) as { shareCode: string };
  expect(shareCode).toMatch(/^[a-z0-9]+$/);
  const tryCards = page.getByRole('link', { name: 'Try 5 cards', exact: true });
  await page.goto(`/s/${shareCode}`);
  await expect(page.getByRole('heading', { name: 'Watawat at Lupang Hinirang', exact: true })).toBeVisible();
  await expect(tryCards).toHaveAttribute('href', '/sets/watawat-at-lupang-hinirang/try');
  expect((await page.request.get('/api/v1/me')).status()).toBe(401);

  await page.goto('/');
  await page.getByRole('link', { name: 'Start studying', exact: true }).click();
  await expect(page).toHaveURL(/\/sets$/);
  await page.getByRole('link', { name: /^Watawat at Lupang Hinirang/ }).click();
  await expect(page.getByRole('heading', { name: 'Watawat at Lupang Hinirang', exact: true })).toBeVisible();
  await tryCards.click();
  await expect(page).toHaveURL(/\/sets\/watawat-at-lupang-hinirang\/try$/);
  for (let card = 0; card < 5; card++) {
    await page.getByRole('button', { name: 'Show answer' }).click();
    await page.getByRole('button', { name: /^Good:/ }).click();
  }
  await expect(page.getByRole('heading', { name: 'You practiced 5 cards.' })).toBeFocused();
  await expect(page.getByText('This practice wasn’t saved.')).toBeVisible();
  expect((await page.request.get('/api/v1/me')).status()).toBe(401);
});

test('signup shows the one new password as it is typed, and can hide it again', async ({ page, pilot }) => {
  const name = username();
  await openSignup(page, pilot.signupUrl);
  await page.getByLabel('Username', { exact: true }).fill(name);
  const password = page.getByLabel('Password', { exact: true });
  await expect(page.locator('input[autocomplete="new-password"]')).toHaveCount(1);
  await expect(password).toHaveAttribute('type', 'password');
  await password.pressSequentially(PASSWORD);
  await expect(password).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide password' }).click();
  await expect(password).toHaveAttribute('type', 'password');
  await expect(password).toHaveValue(PASSWORD);
  const request = page.waitForRequest((sent) => sent.url().endsWith('/api/v1/auth/register'));
  await password.press('Enter');
  const sent = new URLSearchParams((await request).postData() ?? '');
  expect([...sent.keys()].sort()).toEqual(['password', 'privacyNoticeVersion', 'signupConsentVersion', 'username']);
  expect(sent.get('password')).toBe(PASSWORD);
  await skipRecoveryEmail(page);
  await expect(page).toHaveURL(/\/today$/);
});

test('a signed-in learner can visit public pages and complete an unsaved trial', async ({ page, pilot }) => {
  const name = username();
  await openSignup(page, pilot.signupUrl);
  await register(page, name);
  const account = page.getByText(name, { exact: true });
  await expect(account).toBeVisible();

  const sets: { setKey: string; shareCode: string }[] = await (await page.request.get('/api/v1/public-sets')).json();
  const history = sets.find((set) => set.setKey === 'watawat-at-lupang-hinirang')!;
  const preview = '/sets/watawat-at-lupang-hinirang';
  for (const [route, heading] of [
    ['/sets', 'Reviewers'],
    [preview, 'Watawat at Lupang Hinirang'],
    [`/s/${history.shareCode}`, 'Watawat at Lupang Hinirang'],
    ['/how-it-works', 'How spaced repetition works'],
    ['/missing-page', 'Page not found'],
  ]) {
    await page.goto(route);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    const brand = page.getByRole('link', { name: 'Revue', exact: true });
    await expect(brand).toHaveAttribute('href', '/today');
    await expect(page.getByRole('link', { name: /^(Sign in|Back to sign in|Sign in to save)$/ })).toHaveCount(0);
  }

  await page.getByRole('link', { name: 'Go to Today' }).click();
  await expect(page.getByRole('heading', { name: 'Your review', exact: true })).toBeVisible();
  for (const destination of ['Account', 'Library']) {
    if (destination === 'Account') await openAccount(page);
    else await page.getByRole('link', { name: destination, exact: true }).click();
    await expect(page.getByRole('link', { name: 'Privacy', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Terms', exact: true })).toHaveCount(0);
    if (destination === 'Library') {
      await expect(page.getByRole('link', { name: 'Help', exact: true })).toBeHidden();
      await page.setViewportSize({ width: 768, height: 1024 });
    }
    await page.getByRole('link', { name: 'Help', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeFocused();
    await expect(page.getByRole('link', { name: 'Contact support' })).toBeVisible();
    if (destination === 'Account') {
      await page.getByRole('link', { name: 'Privacy notice', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Privacy notice', exact: true })).toBeVisible();
      await page.getByRole('link', { name: 'Contact us', exact: true }).click();
      await expect(page).toHaveURL(/\/terms#help-and-corrections$/);
      await page.goBack();
      await expect(page).toHaveURL(/\/privacy$/);
      await page.getByRole('navigation', { name: 'Policy navigation' }).getByRole('link', { name: 'Terms' }).click();
      await expect(page.getByRole('heading', { name: 'Terms', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Back to Help' }).click();
      await expect(page).toHaveURL(/\/help$/);
    }
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/${destination.toLowerCase()}$`));
  }
  await page.goto('/sets');
  await page.getByRole('link', { name: 'Account', exact: true }).click();
  await expect(account).toBeVisible();
  await page.goto('/sign-in?returnTo=%2Fsets%2Fwatawat-at-lupang-hinirang');
  await expect(page).toHaveURL(/\/sets\/watawat-at-lupang-hinirang$/);
  await expect(page.getByRole('button', { name: 'Save to Library' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Try 5 cards' }).click();
  for (let index = 0; index < 5; index++) {
    await page.getByRole('button', { name: 'Show answer' }).click();
    await page.getByRole('button', { name: /^Good:/ }).click();
  }
  await expect(page.getByRole('heading', { name: 'You practiced 5 cards.' })).toBeVisible();
  await expect(page.getByText('This practice wasn’t saved.')).toBeVisible();
  expect((await (await page.request.get('/api/v1/me/saved-sets')).json()).items).toHaveLength(0);
  await page.getByRole('link', { name: 'Revue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your review', exact: true })).toBeVisible();
  await openAccount(page);
  await expect(account).toBeVisible();
});
