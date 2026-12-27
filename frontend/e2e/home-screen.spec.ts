import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { Resvg } from '@resvg/resvg-js';
import { expect, test, openAccount, openSignup, skipRecoveryEmail } from './fixtures';

const setupName = 'Install Revue';
const android = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';

const versionIn = (address: string) => new URL(address, 'https://icons.invalid').searchParams.get('v');
const versionOf = (icon: Buffer) => createHash('sha256').update(icon).digest('hex').slice(0, 12);

async function offerInstall(page: Page, outcome: 'accepted' | 'dismissed' | 'failed') {
  return page.evaluate((result) => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: async () => {
        const root = document.documentElement;
        root.dataset.promptCalls = String(Number(root.dataset.promptCalls ?? 0) + 1);
        root.dataset.promptUserActivation = String(navigator.userActivation.isActive);
        if (result === 'failed') throw new Error('Installer unavailable');
      },
      userChoice:
        result === 'dismissed'
          ? new Promise((resolve) =>
              window.addEventListener('dismiss-test-install', () => resolve({ outcome: result }), { once: true }),
            )
          : Promise.resolve({ outcome: result }),
    });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }, outcome);
}

async function registerLearner(page: Page, signupUrl: string) {
  const password = randomUUID();
  await openSignup(page, signupUrl);
  await page.getByRole('textbox', { name: 'Username' }).fill('home_' + randomUUID().slice(0, 16));
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await skipRecoveryEmail(page);
  await expect(page).toHaveURL(/\/today$/);
}

async function zoomAfterSpreadingTwoFingers(page: Page) {
  const touch = await page.context().newCDPSession(page);
  const placeFingers = (type: 'touchStart' | 'touchMove', distanceFromMiddle: number) =>
    touch.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: [195 - distanceFromMiddle, 195 + distanceFromMiddle].map((x, id) => ({ x, y: 350, id })),
    });
  await placeFingers('touchStart', 30);
  for (let distance = 40; distance <= 150; distance += 10) await placeFingers('touchMove', distance);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.evaluate(() => new Promise(requestAnimationFrame));
  return page.evaluate(() => window.visualViewport!.scale);
}

test.describe('on a touch screen', () => {
  test.use({ viewport: { width: 390, height: 797 }, isMobile: true, hasTouch: true });

  test('spreading two fingers does not zoom the page', async ({ page }) => {
    await page.goto('/how-it-works');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await zoomAfterSpreadingTwoFingers(page)).toBe(1);
    await page.addStyleTag({ content: '* { touch-action: auto !important }' });
    expect(await zoomAfterSpreadingTwoFingers(page), 'the same gesture without the rule').toBeGreaterThan(1);
  });
});

test('launcher metadata and icons are public and a signed-out launch preserves Today', async ({ page, request }) => {
  await page.goto('/help');
  const manifestPath = await page.locator('link[rel=manifest]').getAttribute('href');
  expect(manifestPath).toBe('/manifest.json');
  const response = await request.get(manifestPath!);
  expect(response.ok()).toBe(true);
  expect(response.headers()['content-type']).toMatch(/application\/(manifest\+json|json)/);
  const manifest = await response.json();
  expect(manifest).toMatchObject({ name: 'Revue', id: '/', start_url: '/today', scope: '/', display: 'standalone' });
  expect(manifest.icons).toEqual([
    expect.objectContaining({ sizes: '192x192', purpose: 'any' }),
    expect.objectContaining({ sizes: '512x512', purpose: 'any' }),
    expect.objectContaining({ sizes: '512x512', purpose: 'maskable' }),
  ]);
  const touchIcon = await page.locator('link[rel=apple-touch-icon]').getAttribute('href');
  for (const { src, sizes } of [...manifest.icons, { src: touchIcon, sizes: '180x180' }]) {
    const image = await request.get(src);
    expect(image.headers()['content-type']).toContain('image/png');
    const png = await image.body();
    if (src === touchIcon) expect(versionIn(src)).toBe(versionOf(png));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)].join('x')).toBe(sizes);
  }
  await page.goto(manifest.start_url);
  await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Ftoday$/);
});

test('browser tabs get the sharp heart first, at an address that changes with the icon', async ({ page, request }) => {
  await page.goto('/help');
  const heart = await request.get('/favicon.svg').then((response) => response.text());
  const icons = await page
    .locator('link[rel=icon]')
    .evaluateAll((links) => links.map((link) => [link.getAttribute('sizes')!, link.getAttribute('href')!]));
  expect(icons.map(([sizes]) => sizes)).toEqual(['any', '32x32']);
  for (const [sizes, href] of icons) {
    const response = await request.get(href);
    expect(response.ok()).toBe(true);
    const icon = await response.body();
    const expected =
      sizes === 'any'
        ? Buffer.from(heart)
        : Buffer.from(new Resvg(heart, { fitTo: { mode: 'width', value: parseInt(sizes) } }).render().asPng());
    expect(icon).toEqual(expected);
    expect(versionIn(href)).toBe(versionOf(icon));
  }
});

test('the legacy favicon preserves both sizes and renders the current logo', async ({ request }) => {
  const [response, mark, previous] = await Promise.all([
    request.get('/favicon.ico'),
    request.get('/favicon.svg'),
    readFile(new URL('./fixtures/legacy-favicon.ico', import.meta.url)),
  ]);
  expect(response.ok()).toBe(true);
  expect(response.headers()['content-type']).toBe('image/x-icon');
  expect(mark.ok()).toBe(true);

  const icon = await response.body();
  const svg = await mark.text();
  const headerLength = 6;
  const entryLength = 16;
  expect(icon.subarray(0, headerLength)).toEqual(previous.subarray(0, headerLength));
  for (const [index, size] of [16, 32].entries()) {
    const entry = headerLength + index * entryLength;
    expect(icon.subarray(entry, entry + 8)).toEqual(previous.subarray(entry, entry + 8));
    const length = icon.readUInt32LE(entry + 8);
    const offset = icon.readUInt32LE(entry + 12);
    const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
    expect(icon.subarray(offset, offset + length)).toEqual(Buffer.from(png));
  }
});

test('Help keeps words intact on a narrow phone with enlarged text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/help');
  await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: setupName })).toHaveCount(0);
  await page.evaluate(async () => {
    document.documentElement.style.fontSize = '200%';
    await document.fonts.ready;
  });
  const labels = page.locator('.help-directory-row > span');
  await expect(labels).toHaveCount(4);
  const brokenWords = await labels.evaluateAll((spans) =>
    spans.flatMap((span) => {
      const text = span.firstChild!;
      return Array.from(span.textContent.matchAll(/\S+/g))
        .filter((word) => {
          const range = document.createRange();
          range.setStart(text, word.index);
          range.setEnd(text, word.index + word[0].length);
          return range.getClientRects().length > 1;
        })
        .map((word) => word[0]);
    }),
  );
  expect(brokenWords).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('a fresh Home Screen launch reaches Today with only the session cookies', async ({ page, browser, pilot }) => {
  await registerLearner(page, pilot.signupUrl);
  const app = await browser.newContext({ baseURL: pilot.origin });
  try {
    await app.addCookies(await page.context().cookies());
    const launch = await app.newPage();
    await launch.goto('/today');
    await expect(launch.getByRole('heading', { name: 'Your review' })).toBeVisible();
    await app.clearCookies();
    await launch.reload();
    await expect(launch).toHaveURL(/\/sign-in\?returnTo=%2Ftoday$/);
  } finally {
    await app.close();
  }
});

test.describe('Android Home screen', () => {
  test.use({ userAgent: android, hasTouch: true, isMobile: true });
  test('a prompt received before Account opens takes one tap, and dismissal falls back to the menu', async ({
    page,
    pilot,
  }) => {
    await registerLearner(page, pilot.signupUrl);
    expect(await offerInstall(page, 'dismissed')).toBe(true);
    await openAccount(page);
    const install = page.getByRole('button', { name: setupName });
    await expect(install).not.toHaveAttribute('aria-expanded');
    await install.tap();
    await expect(install).toHaveAttribute('aria-disabled', 'true');
    await expect(install).toBeFocused();
    await expect(page.locator('html')).toHaveAttribute('data-prompt-user-activation', 'true');
    await page.keyboard.press('Enter');
    await expect(page.locator('html')).toHaveAttribute('data-prompt-calls', '1');
    await page.evaluate(() => window.dispatchEvent(new Event('dismiss-test-install')));
    await expect(install).toBeEnabled();
    await expect(install).toBeFocused();
    await page.getByRole('button', { name: setupName }).click();
    await expect(page.getByText('Install and create shortcut', { exact: true })).toBeVisible();
    expect(await offerInstall(page, 'failed')).toBe(true);
    await page.getByRole('button', { name: setupName }).click();
    await expect(page.getByRole('status')).toContainText('use the browser menu');
    expect(await offerInstall(page, 'accepted')).toBe(true);
    await page.getByRole('button', { name: setupName }).click();
    await expect(page.locator('html')).toHaveAttribute('data-prompt-calls', '3');
    await expect(page.getByRole('button', { name: setupName })).toHaveCount(0);
  });
});

test.describe('iPhone Home Screen', () => {
  test.use({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15',
    hasTouch: true,
    isMobile: true,
  });
  test('the phone logo opens Help and Account offers Safari setup', async ({ page, pilot }) => {
    await registerLearner(page, pilot.signupUrl);
    const revueLogo = 'svg[viewBox="4 4 28 28"]';
    const help = page.getByRole('link', { name: 'Help', exact: true });
    await expect(help.locator(revueLogo)).toBeVisible();
    await expect(help.getByText('Help', { exact: true })).toBeHidden();
    await help.tap();
    await expect(page.getByRole('link', { name: 'Privacy notice' })).toBeVisible();
    await expect(page.getByRole('button', { name: setupName })).toHaveCount(0);
    await openAccount(page);
    const install = page.getByRole('button', { name: setupName });
    await expect(install.locator(revueLogo)).toHaveCount(0);
    await install.tap();
    await expect(page.getByText('Open as Web App', { exact: true })).toBeVisible();
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
    await expect(page.getByRole('button', { name: setupName })).toHaveCount(0);
  });
});
