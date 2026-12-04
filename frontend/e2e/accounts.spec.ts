import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, signOut } from './fixtures';

// Synthetic credentials exist only in the disposable test database.
const PASSWORD = 'kanjii';
const username = () => `learner_${randomUUID().replaceAll('-', '').slice(0, 24)}`;

async function register(page: Page, name: string) {
  await page.getByRole('textbox', { name: 'Username' }).fill(name);
  await page.getByLabel(/^Password/).fill(PASSWORD);
  await page.getByLabel('Confirm password', { exact: true }).fill(PASSWORD);
  const returnTo = new URL(page.url()).searchParams.get('returnTo');
  const response = page.waitForResponse(
    (result) => result.url().endsWith('/api/v1/auth/register') && result.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Create account' }).click();
  const result = await response;
  if (result.ok() && !returnTo) {
    await expect(page).toHaveURL(/\/today$/);
    await page.getByRole('link', { name: 'Account', exact: true }).click();
  }
  return result;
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
    await page.getByRole('link', { name: 'Account', exact: true }).click();
  }
  return result;
}

for (const width of [375, 1366]) {
  test(`opening home with an existing session never flashes the public landing at ${width}px`, async ({
    page,
    pilot,
  }, info) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(pilot.signupUrl);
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
      await page.screenshot({ path: info.outputPath('home-session-pending.png'), fullPage: true });
      await expect(page.getByRole('heading', { name: 'Get that ‘I know this’ feeling.' })).toHaveCount(0);
      await expect(page.getByRole('status')).toHaveText('Checking your session…');
      await page.screenshot({ path: info.outputPath('home-session-loading.png'), fullPage: true });
      release();
      await expect(page).toHaveURL(/\/today$/);
      await expect(page.getByRole('heading', { name: 'Your review', exact: true })).toBeFocused();
      expect(await page.locator('html').getAttribute('data-landing-seen')).toBeNull();
      await page.screenshot({ path: info.outputPath('home-session-ready.png'), fullPage: true });
    } finally {
      release();
    }
  });
}

test('a learner registers with six characters, reloads, signs out and signs back in', async ({
  page,
  context,
  pilot,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Get that ‘I know this’ feeling.' })).toBeVisible();
  expect(await context.cookies()).toHaveLength(0);
  await page.goto(pilot.origin + '/i#old-code');
  await expect(page).not.toHaveURL(/#/);
  await expect(page.getByRole('textbox', { name: /email/i })).toHaveCount(0);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /privacy/i })).toHaveCount(0);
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
  await page.getByRole('link', { name: 'Account', exact: true }).click();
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

test('wrong and unknown credentials give the same error and a learner can retry', async ({ page, pilot }) => {
  const name = username();
  await page.goto(pilot.signupUrl);
  await register(page, name);
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in$/);
  expect((await signIn(page, name, 'wrongpass')).status()).toBe(401);
  await expect(page.getByRole('alert')).toHaveText('Username or password is incorrect');
  await expect(page.getByLabel(/^Password/)).toHaveValue('');
  expect((await signIn(page, username(), 'wrongpass')).status()).toBe(401);
  await expect(page.getByRole('alert')).toHaveText('Username or password is incorrect');
  expect((await page.request.get('/api/v1/me')).status()).toBe(401);
  await signIn(page, name);
  await expect(page.getByText(name, { exact: true })).toBeVisible();
});

test('inline sign-out stays open while pending and can be retried after an error', async ({ page, pilot }) => {
  await page.goto(pilot.signupUrl);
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

test('existing learners keep their shared-set destination when switching to sign-in', async ({ page, pilot }) => {
  const name = username();
  await page.goto(pilot.signupUrl);
  await register(page, name);
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in$/);
  const signupUrl = new URL(pilot.signupUrl);
  signupUrl.searchParams.set('returnTo', '/sets/philippine-history');
  await page.goto(signupUrl.href);
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back', exact: true })).toBeVisible();
  await signIn(page, name);
  await expect(page).toHaveURL(/\/sets\/philippine-history$/);
  await expect(page.getByRole('heading', { name: 'Philippine History', exact: true })).toBeVisible();
  const brand = page.getByRole('link', { name: 'Revue', exact: true });
  await expect(brand).toHaveAttribute('href', '/today');
  await brand.click();
  await expect(page.getByRole('heading', { name: 'Your review', exact: true })).toBeVisible();
});

test('two browsers keep separate accounts after a duplicate username', async ({ page, browser, pilot }) => {
  const first = username();
  await page.goto(pilot.signupUrl);
  await register(page, first);
  await expect(page.getByText(first, { exact: true })).toBeVisible();
  const otherContext = await browser.newContext({ baseURL: pilot.origin });
  try {
    const other = await otherContext.newPage();
    await other.goto(pilot.signupUrl);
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
  const details = page.locator('details');
  await expect(details).not.toHaveAttribute('open');
  await details.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(details).toHaveAttribute('open', '');
  await expect(details).toContainText('There’s no automatic deletion.');
  await expect(details).toContainText('Service providers host the app, store account and Library data');
  await expect(details).toContainText('Hosting records may include your IP address');
  await expect(details).not.toContainText(/Render|Neon|Google/);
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
  await page.goto(pilot.signupUrl);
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
    await page.clock.setFixedTime(new Date((await page.evaluate(() => Date.now())) + 30_000));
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
    await page.goto(pilot.signupUrl);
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
      await tabs.locator('a[href="/account"]').tap();
      await expect(page).toHaveURL('/account');
      await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
      release();
      await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
      expect(checks).toBe(1);
      await page.goto('/library#my-decks-heading');
      await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
      pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.clock.setFixedTime(new Date((await page.evaluate(() => Date.now())) + 30_000));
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

test('a fresh tab follows sign-out and account switches in another tab', async ({ page, context, pilot }) => {
  const first = username();
  const second = username();
  await page.goto(pilot.signupUrl);
  await register(page, second);
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto(pilot.signupUrl);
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

test('a shared registration URL works after reload without an invitation', async ({ page }) => {
  await page.goto('/register');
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
  await page.goto(path);
  const usernameField = page.getByLabel('Username', { exact: true });
  const password = page.getByLabel('Password', { exact: true });
  const confirmation = page.getByLabel('Confirm password', { exact: true });
  await usernameField.fill(name);
  await password.fill(PASSWORD);
  await confirmation.fill(PASSWORD);
  await page.goto(path + '#invite=legacy');
  await expect(page).toHaveURL(path);
  await expect(usernameField).toHaveValue(name);
  await expect(password).toHaveValue(PASSWORD);
  await expect(confirmation).toHaveValue(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/library');
});

test('a learner can sign in after the successful registration response is lost', async ({ page, pilot }) => {
  await page.goto(pilot.signupUrl);
  const name = username();
  await page.getByLabel('Username', { exact: true }).fill(name);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password', { exact: true }).fill(PASSWORD);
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

test('first sign-in while offline gives guidance and recovers after reconnecting', async ({ page, context, pilot }) => {
  const name = username();
  await page.goto(pilot.signupUrl);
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

test('a short public share opens the intended set and its trial without signing in', async ({ page, pilot }) => {
  const response = await page.request.get(`${pilot.origin}/api/v1/public-sets`);
  const sets: { setKey: string; shareCode: string; title: string }[] = await response.json();
  const set = sets.find((item) => item.setKey === 'philippine-history');
  expect(set).toBeDefined();
  if (!set) throw new Error('The starter history set is required');
  await page.goto(`${pilot.origin}/s/${set.shareCode}`);
  await expect(page.getByRole('heading', { name: set.title, exact: true })).toBeVisible();
  expect((await page.request.get('/api/v1/me')).status()).toBe(401);
  await page.getByRole('link', { name: /Try 5 cards/ }).click();
  await expect(page).toHaveURL(/\/sets\/philippine-history\/try$/);
  await expect(page.getByRole('button', { name: 'Show answer' })).toBeVisible();
});

test('signup checks the confirmation locally and sends only one password after correction', async ({ page, pilot }) => {
  const name = username();
  await page.goto(pilot.signupUrl);
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/v1/auth/register') && request.method() === 'POST')
      requests.push(request.postData() ?? '');
  });
  await page.getByLabel('Username', { exact: true }).fill(name);
  const password = page.getByLabel('Password', { exact: true });
  const confirmation = page.getByLabel('Confirm password', { exact: true });
  await password.fill(PASSWORD);
  await confirmation.fill(PASSWORD + 'x');
  await page.getByRole('button', { name: 'Create account' }).click();
  const warning = page.getByRole('alert');
  await expect(warning).toHaveText('Passwords don’t match.');
  await expect(warning).toBeFocused();
  await expect(confirmation).toHaveAccessibleDescription('Passwords don’t match.');
  await expect(warning).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const [fieldBox, warningBox] = await Promise.all([confirmation.boundingBox(), warning.boundingBox()]);
  expect(warningBox!.y - fieldBox!.y - fieldBox!.height).toBeCloseTo(12, 0);
  expect(requests).toHaveLength(0);
  await expect(password).toHaveValue(PASSWORD);
  await confirmation.fill(PASSWORD);
  await page.getByRole('button', { name: 'Show confirmation password' }).click();
  await expect(confirmation).toHaveAttribute('type', 'text');
  await expect(password).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Hide confirmation password' }).click();
  const response = page.waitForResponse(
    (result) => result.url().endsWith('/api/v1/auth/register') && result.request().method() === 'POST',
  );
  await confirmation.press('Enter');
  expect((await response).status()).toBe(200);
  await expect(page).toHaveURL(/\/today$/);
  await page.getByRole('link', { name: 'Account', exact: true }).click();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  expect(requests).toHaveLength(1);
  const sent = new URLSearchParams(requests[0]);
  expect([...sent.keys()].sort()).toEqual(['password', 'username']);
  expect(sent.get('password')).toBe(PASSWORD);
});

test('signed-in navigation keeps every public route connected to Today', async ({ page, pilot }) => {
  const name = username();
  await page.goto(pilot.signupUrl);
  await register(page, name);
  const account = page.getByText(name, { exact: true });
  await expect(account).toBeVisible();

  const sets: { setKey: string; shareCode: string }[] = await (await page.request.get('/api/v1/public-sets')).json();
  const history = sets.find((set) => set.setKey === 'philippine-history')!;
  const preview = '/sets/philippine-history';
  for (const [route, heading] of [
    ['/sets', 'Reviewers'],
    [preview, 'Philippine History'],
    [`/s/${history.shareCode}`, 'Philippine History'],
    ['/how-it-works', 'How spaced repetition works'],
    ['/privacy', 'Privacy notice'],
    ['/terms', 'Terms'],
    ['/missing-page', 'Page not found.'],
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
    await page.getByRole('link', { name: destination, exact: true }).click();
    await expect(page.getByRole('link', { name: 'Privacy', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Terms', exact: true })).toHaveCount(0);
    if (destination === 'Library') {
      await expect(page.getByRole('link', { name: 'Help', exact: true })).toBeHidden();
      await page.setViewportSize({ width: 768, height: 1024 });
    }
    await page.getByRole('link', { name: 'Help', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeFocused();
    await expect(page.getByRole('link', { name: 'Contact support' })).toBeVisible();
    for (const policy of ['Privacy notice', 'Terms']) {
      await page.getByRole('link', { name: policy, exact: true }).click();
      await expect(page.getByRole('heading', { name: policy, exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Back to Help' }).click();
    }
    await page.getByRole('link', { name: 'Privacy notice', exact: true }).click();
    await page.getByRole('link', { name: 'Contact us', exact: true }).click();
    await expect(page).toHaveURL(/\/terms#help-and-corrections$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/privacy$/);
    await page.getByRole('navigation', { name: 'Policy navigation' }).getByRole('link', { name: 'Terms' }).click();
    await page.getByRole('button', { name: 'Back to Help' }).click();
    await expect(page).toHaveURL(/\/help$/);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/${destination.toLowerCase()}$`));
  }
  await page.goto('/sets');
  await page.getByRole('link', { name: 'Account', exact: true }).click();
  await expect(account).toBeVisible();
  for (const route of ['/', '/sign-in', '/join', '/i', '/register']) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/today$/);
    await expect(page.getByRole('heading', { name: 'Your review', exact: true })).toBeVisible();
  }
  await page.goto('/sign-in?returnTo=%2Fsets%2Fphilippine-history');
  await expect(page).toHaveURL(/\/sets\/philippine-history$/);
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
  await page.getByRole('link', { name: 'Account', exact: true }).click();
  await expect(account).toBeVisible();

  await signOut(page);
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await page.getByRole('link', { name: 'Revue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Get that ‘I know this’ feeling.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Create account', exact: true })).toBeVisible();
});
