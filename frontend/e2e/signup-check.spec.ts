import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, openSignup, PASSWORD, swipe } from './fixtures';

test.use({ signupCheck: 'on' });

type Behavior = 'passes' | 'needs-tap' | 'reused-token-first' | 'refused-token-first';

/** Plays Cloudflare's script. The box it draws has the real sizes, so a sheet too small for it fails here. */
function cloudflareScript(behavior: Behavior) {
  return `
    const behavior = ${JSON.stringify(behavior)};
    let given = 0;
    const token = () => {
      given++;
      if (given === 1 && behavior === 'reused-token-first') return 'reused';
      if (given === 1 && behavior === 'refused-token-first') return 'refused-' + crypto.randomUUID();
      return crypto.randomUUID();
    };
    let options;
    const run = () => setTimeout(() => {
      if (behavior === 'needs-tap') options['before-interactive-callback']();
      else options.callback(token());
    }, 50);
    window.turnstile = {
      render(place, given) {
        options = given;
        if (behavior === 'needs-tap') {
          const box = document.createElement('label');
          const compact = options.size === 'compact';
          box.style.cssText = 'display:block;border:1px solid;box-sizing:border-box;' +
            (compact ? 'width:150px;height:140px' : 'width:100%;min-width:300px;height:65px');
          box.innerHTML = '<input type="checkbox"> Verify you are human';
          box.firstChild.onchange = () => {
            options['after-interactive-callback']();
            setTimeout(() => options.callback(token()), 50);
          };
          place.append(box);
        }
        run();
        return 'widget';
      },
      reset: run,
      remove() {},
    };`;
}

const CLOUDFLARE = 'https://challenges.cloudflare.com/**';
const sheet = (page: Page) => page.getByRole('dialog');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function cloudflareAnswers(page: Page, behavior: Behavior) {
  await page.route(CLOUDFLARE, (route) =>
    route.fulfill({ contentType: 'text/javascript', body: cloudflareScript(behavior) }),
  );
}

async function fillIn(page: Page) {
  await openSignup(page, '/register');
  await page.getByLabel('Username', { exact: true }).fill(`checked_${randomUUID().slice(0, 12)}`);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
}

const expectAccount = (page: Page) => expect(page.getByRole('heading', { name: 'Add a recovery email' })).toBeVisible();

for (const viewport of [
  { width: 390, height: 763 },
  { width: 360, height: 640 },
  { width: 320, height: 568 },
]) {
  test(`one press and one tick create an account at ${viewport.width} px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await cloudflareAnswers(page, 'needs-tap');
    await fillIn(page);
    await expect(sheet(page)).toHaveCount(0);
    await button(page, 'Create account').click();

    await expect(sheet(page).getByRole('heading', { name: 'Quick security check' })).toBeFocused();
    const box = sheet(page).getByRole('checkbox', { name: 'Verify you are human' });
    await expect(box.locator('..')).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
    expect(await sheet(page).evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
    await box.check();
    await expectAccount(page);
  });
}

test('a check that passes by itself shows nothing', async ({ page }) => {
  await cloudflareAnswers(page, 'passes');
  await fillIn(page);
  const signup = page.waitForRequest('**/api/v1/auth/register');
  await button(page, 'Create account').click();
  expect(new URLSearchParams((await signup).postData() ?? '').get('signupCheckToken')).toMatch(/^[\da-f-]{36}$/);
  await expect(sheet(page)).toHaveCount(0);
  await expectAccount(page);
});

test('a blocked check explains the ways out, and Try again works once it can load', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route(CLOUDFLARE, (route) => route.abort());
  await fillIn(page);
  await button(page, 'Create account').click();

  await expect(sheet(page).getByRole('heading', { name: 'The security check didn’t load' })).toBeFocused();
  await expect(sheet(page)).toContainText('Open revuetayo.com in Chrome or Safari.');
  await expect(sheet(page).getByRole('button', { name: 'Try again' })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(button(page, 'Create account')).toBeFocused();
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue(PASSWORD);

  await button(page, 'Create account').click();
  await expect(sheet(page)).toBeVisible();
  await page.unroute(CLOUDFLARE);
  await cloudflareAnswers(page, 'passes');
  await sheet(page).getByRole('button', { name: 'Try again' }).click();
  await expectAccount(page);
});

test('a lost connection during the page’s own download keeps the entries', async ({ page }) => {
  const sheetCode = '**/assets/SignupCheckSheet-*.js';
  await cloudflareAnswers(page, 'passes');
  await page.route(sheetCode, (route) => route.abort());
  await fillIn(page);
  await button(page, 'Create account').click();
  await expect(page.getByRole('alert')).toContainText('The security check didn’t load.');
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue(PASSWORD);

  await page.unroute(sheetCode);
  await button(page, 'Create account').click();
  await expectAccount(page);
});

test('a sheet dragged closed opens again in its place with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 763 });
  await page.route(CLOUDFLARE, (route) => route.abort());
  await fillIn(page);
  await button(page, 'Create account').click();
  await swipe(page, sheet(page).getByRole('heading'), 250);
  await expect(sheet(page)).toHaveCount(0);

  await button(page, 'Create account').click();
  await expect(sheet(page).getByRole('button', { name: 'Try again' })).toBeInViewport({ ratio: 1 });
});

test('a stalled download of the page’s own part ends with an explanation', async ({ page }) => {
  await page.clock.install();
  await cloudflareAnswers(page, 'passes');
  let letThrough = () => {};
  const stalled = new Promise<void>((resolve) => (letThrough = resolve));
  await page.route('**/assets/SignupCheckSheet-*.js', async (route) => {
    await stalled;
    await route.continue();
  });
  const asked = page.waitForRequest('**/assets/SignupCheckSheet-*.js');
  await fillIn(page);
  await asked;
  await button(page, 'Create account').click();
  await expect(button(page, 'Please wait…')).toBeVisible();
  await page.clock.runFor(15_000);
  await expect(page.getByRole('alert')).toContainText('The security check didn’t load.');
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue(PASSWORD);

  letThrough();
  await button(page, 'Create account').click();
  await expectAccount(page);
});

test('typing during a stalled download ends the press without an error', async ({ page }) => {
  await page.clock.install();
  await cloudflareAnswers(page, 'passes');
  await page.route('**/assets/SignupCheckSheet-*.js', () => {});
  const asked = page.waitForRequest('**/assets/SignupCheckSheet-*.js');
  await fillIn(page);
  await asked;
  await button(page, 'Create account').click();
  await expect(button(page, 'Please wait…')).toBeVisible();
  await page.getByLabel('Username', { exact: true }).fill('another_name');
  await page.clock.runFor(15_000);
  await expect(button(page, 'Create account')).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByLabel('Username', { exact: true })).toBeFocused();
});

test('a reused token is replaced without the student noticing', async ({ page }) => {
  await cloudflareAnswers(page, 'reused-token-first');
  await fillIn(page);
  await button(page, 'Create account').click();
  await expectAccount(page);

  await page.context().clearCookies();
  await fillIn(page);
  const answers: number[] = [];
  page.on('response', (response) => {
    if (response.url().endsWith('/api/v1/auth/register')) answers.push(response.status());
  });
  await button(page, 'Create account').click();
  await expectAccount(page);
  expect(answers).toEqual([400, 200]);
});

test('a refused token keeps the entries, and the next try creates the account', async ({ page }) => {
  await cloudflareAnswers(page, 'refused-token-first');
  await fillIn(page);
  await button(page, 'Create account').click();
  await expect(sheet(page).getByRole('heading', { name: 'The security check didn’t pass' })).toBeFocused();
  await expect(page.locator('#new-password')).toHaveValue(PASSWORD);
  await sheet(page).getByRole('button', { name: 'Try again' }).click();
  await expectAccount(page);
});

test('large text leaves every line and Try again in reach', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route(CLOUDFLARE, (route) => route.abort());
  await fillIn(page);
  await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
  await button(page, 'Create account').click();
  const retry = sheet(page).getByRole('button', { name: 'Try again' });
  await retry.scrollIntoViewIfNeeded();
  await expect(retry).toBeInViewport({ ratio: 1 });
  expect(await sheet(page).evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
});

test('only Create account loads anything from Cloudflare', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith('https://challenges.cloudflare.com/')) requests.push(new URL(page.url()).pathname);
  });
  await cloudflareAnswers(page, 'passes');
  for (const path of ['/sign-in', '/forgot-password']) {
    await page.goto(path);
    await page.getByLabel('Username or email', { exact: true }).fill('maria');
  }
  await page.goto('/sets/watawat-at-lupang-hinirang');
  await expect(page.locator('main h1, .set-detail-question').first()).toBeVisible();
  expect(requests).toEqual([]);

  await openSignup(page, '/register');
  await expect(page.getByLabel('Username', { exact: true })).toBeVisible();
  expect(requests).toEqual([]);
  await page.getByLabel('Username', { exact: true }).focus();
  await expect.poll(() => requests).toEqual(['/register']);
});
