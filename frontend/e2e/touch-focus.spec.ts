import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';

test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'focus_learner' } }));
});

for (const { label, minimumHeight } of [
  { label: 'short', minimumHeight: '' },
  { label: 'scrollable', minimumHeight: '200vh' },
]) {
  test(`dismissing the keyboard moves a stale viewport on a ${label} page`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/sign-in');
    const name = page.getByRole('textbox', { name: 'Username' });
    await name.tap();

    const movement = await name.evaluate(async (field, minimumHeight) => {
      document.body.style.minBlockSize = minimumHeight;
      window.scrollTo({ top: 0, behavior: 'instant' });
      const root = document.scrollingElement!;
      const scrollRange = () => root.scrollHeight - root.clientHeight;
      const before = scrollRange();
      const viewport = window.visualViewport!;
      Object.defineProperties(viewport, {
        height: { configurable: true, value: window.innerHeight - 250 },
        offsetTop: { configurable: true, value: 0 },
        pageTop: { configurable: true, value: 0 },
      });
      const scrollTo = window.scrollTo.bind(window);
      const visited: number[] = [];

      await new Promise<void>((resolve) => {
        window.scrollTo = ((...args: Parameters<typeof window.scrollTo>) => {
          Reflect.apply(scrollTo, window, args);
          visited.push(window.scrollY);
          if (visited.length === 2) {
            window.scrollTo = scrollTo;
            resolve();
          }
        }) as typeof window.scrollTo;
        viewport.dispatchEvent(new Event('resize'));
        (field as HTMLInputElement).blur();
      });
      return { before, after: scrollRange(), visited };
    }, minimumHeight);
    expect(movement.before > 0).toBe(Boolean(minimumHeight));
    expect(movement.after).toBe(movement.before);
    expect(movement.visited).toEqual([1, 0]);
  });
}

test('a stale keyboard offset does not scroll the next page after navigation', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 568 });
  await page.goto('/sign-in');
  const name = page.getByRole('textbox', { name: 'Username' });
  await name.tap();
  const now = new Date();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 1000));

  await name.evaluate((field) => {
    const viewport = window.visualViewport!;
    Object.defineProperties(viewport, {
      height: { configurable: true, value: window.innerHeight - 250 },
      offsetTop: { configurable: true, value: 120 },
      pageTop: { configurable: true, get: () => window.scrollY + 120 },
    });
    viewport.dispatchEvent(new Event('resize'));
    (field as HTMLInputElement).blur();
  });
  await page.getByRole('link', { name: 'Privacy', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Privacy notice', exact: true, level: 1 })).toBeVisible();
  const scrollPosition = () => page.evaluate(() => window.scrollY);
  expect(await scrollPosition()).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeGreaterThan(120);

  await page.clock.runFor(550);
  expect(await scrollPosition()).toBe(0);
});

test('reviewer search uses a frosted edge and keeps a stronger ring in high contrast', async ({ page }) => {
  await page.route('**/api/v1/public-sets/catalog/subjects', (route) =>
    route.fulfill({ json: [{ subject: 'Biology', topicCount: 1 }] }),
  );
  await page.route('**/api/v1/me/saved-sets/keys', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/v1/public-sets?published=true&limit=100&subject=Biology*', (route) =>
    route.fulfill({
      json: [
        {
          setKey: 'cell-biology-basics',
          title: 'Cell Biology Basics',
          description: 'Practice six cards',
          subject: 'Biology',
          publisherName: 'Revue',
          cardCount: 6,
          trialAvailable: true,
          saveAllowed: true,
        },
      ],
    }),
  );
  await page.goto('/published');
  const subject = page.getByRole('link', { name: 'Open Biology' });
  const field = page.getByRole('searchbox', { name: 'Search subjects' });
  await expect(field).toHaveCSS('border-top-color', 'rgb(222, 226, 230)');
  await expect(field).not.toHaveCSS('box-shadow', 'none');
  expect(
    await field.evaluate((element) => Number.parseFloat(getComputedStyle(element).borderTopLeftRadius)),
  ).toBeGreaterThan(24);
  await page.emulateMedia({ contrast: 'more' });
  await expect(field).toHaveCSS('border-top-color', 'rgb(112, 115, 119)');
  await page.emulateMedia({ contrast: null });
  await field.tap();
  await expect(field).toBeFocused();
  await field.fill('bio');
  await expect(field).toHaveValue('bio');
  await page.keyboard.press('End');
  await page.keyboard.press('Space');
  await expect(field).toHaveValue('bio ');
  await expect(field).toHaveCSS('outline-style', 'none');
  const focusedBorder = await field.evaluate((element) => getComputedStyle(element).borderTopColor);
  expect(focusedBorder).not.toBe('rgb(222, 226, 230)');
  await expect(field).toHaveCSS('box-shadow', /inset/);

  await page.getByRole('button', { name: 'Clear subject search' }).tap();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('');
  await expect(field).toHaveCSS('outline-style', 'none');

  await page.keyboard.press('Tab');
  await expect(subject).toBeFocused();
  await expect(subject.locator('..')).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Shift+Tab');
  await expect(field).toBeFocused();
  await expect(field).toHaveCSS('border-top-color', focusedBorder);
  await expect(field).toHaveCSS('outline-style', 'none');
  await page.emulateMedia({ contrast: 'more' });
  await expect(field).toHaveCSS('outline-style', 'solid');
  await expect(field).toHaveCSS('outline-width', '2px');
  await page.emulateMedia({ contrast: null });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Biology', level: 1 })).toBeFocused();
  const topicSearch = page.getByRole('searchbox', { name: 'Search topics' });
  await topicSearch.tap();
  await topicSearch.fill('cell');
  await expect(topicSearch).toBeFocused();
  await page.getByRole('button', { name: 'Clear topic search' }).tap();
  await expect(topicSearch).toBeFocused();
  await page.getByRole('link', { name: 'Reviewers', exact: true }).click();
  await expect(subject).toBeFocused();
});

test('daily limit choices show a ring for keyboard selection and use the selected style on touch', async ({ page }) => {
  await page.route('**/api/v1/me/study-settings', (route) => route.fulfill({ json: { dailyNewCardLimit: 10 } }));
  await page.goto('/account');
  await page.getByRole('button', { name: 'Daily new cards' }).tap();
  const choices = page.getByRole('group', { name: 'Daily new cards' });
  const limit = page.getByRole('radio', { name: '20 per day' });
  const label = limit.locator('..');
  await expect(choices).toBeVisible();
  const corner = await choices.evaluate((element) => {
    const frame = element.getBoundingClientRect();
    const option = element.querySelector('label')!.getBoundingClientRect();
    return {
      inlineInset: option.left - frame.left,
      blockInset: option.top - frame.top,
      frameRadius: Math.min(frame.height / 2, Number.parseFloat(getComputedStyle(element).borderTopLeftRadius)),
      optionRadius: option.height / 2,
    };
  });
  expect(corner.inlineInset).toBeCloseTo(corner.blockInset);
  expect(corner.frameRadius).toBeCloseTo(corner.optionRadius + corner.blockInset);
  await label.tap();
  await expect(limit).toBeChecked();
  await expect(label).toHaveCSS('outline-style', 'none');

  await limit.focus();
  await page.keyboard.press('ArrowLeft');
  const previous = page.getByRole('radio', { name: '10 per day' });
  await expect(previous).toBeFocused();
  await expect(previous).toBeChecked();
  await expect(previous.locator('..')).toHaveCSS('outline-style', 'solid');
});

const HEIGHT_ABOVE_KEYBOARD = 315;

/** Opens Account on the smallest phone, whose keyboard leaves HEIGHT_ABOVE_KEYBOARD. */
async function openAccountOnSmallPhone(page: Page) {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route('**/api/v1/me/study-settings', (route) => route.fulfill({ json: { dailyNewCardLimit: 10 } }));
  await page.route('**/api/v1/auth/csrf', (route) =>
    route.fulfill({ json: { headerName: 'X-XSRF-TOKEN', token: 'token', username: 'focus_learner' } }),
  );
  await page.goto('/account');
}

async function tapAndOpenKeyboard(page: Page, field: Locator) {
  await field.tap();
  await page.evaluate((height) => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, 'height', { configurable: true, value: height });
    viewport.dispatchEvent(new Event('resize'));
  }, HEIGHT_ABOVE_KEYBOARD);
}

async function expectAboveKeyboard(locator: Locator) {
  const bounds = () =>
    locator.evaluate((element) => {
      const { top, bottom } = element.getBoundingClientRect();
      return { top, bottom };
    });
  await expect.poll(async () => (await bounds()).bottom).toBeLessThanOrEqual(HEIGHT_ABOVE_KEYBOARD);
  expect((await bounds()).top).toBeGreaterThanOrEqual(0);
}

test('Change password stays above the phone keyboard with either field and with a problem', async ({ page }) => {
  await page.route('**/api/v1/me/password', (route) => route.abort('failed'));
  await openAccountOnSmallPhone(page);
  await page.getByRole('button', { name: 'Password', exact: true }).tap();
  const change = page.getByRole('button', { name: 'Change', exact: true });
  for (const name of ['Current password', 'New password']) {
    const field = page.getByLabel(name, { exact: true });
    await tapAndOpenKeyboard(page, field);
    await expectAboveKeyboard(change);
    await expectAboveKeyboard(field);
    await field.fill('kape at tsokolate');
  }
  await page.getByLabel('New password', { exact: true }).press('Enter');
  await expect(page.getByRole('alert')).toContainText('Your account hasn’t changed.');
  await expectAboveKeyboard(change);
  await expectAboveKeyboard(page.getByRole('alert'));
});

test('the recovery email forms stay above the phone keyboard', async ({ page }) => {
  await page.route('**/api/v1/me/email', (route) =>
    route.fulfill({ json: { available: true, verified: 'ana.reyes@example.com', waiting: 'ana.reyes26@example.com' } }),
  );
  await page.route('**/api/v1/me/email/confirm', (route) =>
    route.fulfill({ status: 400, json: { type: '/problems/code-not-accepted' } }),
  );
  await openAccountOnSmallPhone(page);
  await page.getByRole('button', { name: 'Recovery email', exact: true }).tap();
  const confirm = page.getByRole('button', { name: 'Confirm', exact: true });
  const code = page.getByLabel('8-digit code', { exact: true });
  await tapAndOpenKeyboard(page, code);
  await expectAboveKeyboard(confirm);
  await expectAboveKeyboard(code);
  await code.fill('12345678');
  await code.press('Enter');
  for (const kept of [page.getByRole('alert'), confirm, code]) await expectAboveKeyboard(kept);

  await page.getByRole('button', { name: 'Edit email', exact: true }).tap();
  const send = page.getByRole('button', { name: 'Send code', exact: true });
  for (const name of ['New email address', 'Revue password']) {
    const field = page.getByLabel(name, { exact: true });
    await tapAndOpenKeyboard(page, field);
    await expectAboveKeyboard(send);
    await expectAboveKeyboard(field);
  }
});

test('the forgot password pages keep the field and its buttons above the phone keyboard', async ({ page }) => {
  await page.route('**/api/v1/auth/password-reset', (route) => route.fulfill({ status: 202 }));
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/forgot-password');
  const name = page.getByLabel('Username or email', { exact: true });
  await tapAndOpenKeyboard(page, name);
  await expectAboveKeyboard(page.getByRole('button', { name: 'Send code', exact: true }));
  await expectAboveKeyboard(name);
  await name.fill('ana_reyes');
  await name.press('Enter');

  const code = page.getByLabel('8-digit code', { exact: true });
  await expect(code).toBeFocused();
  await expectAboveKeyboard(code);
  const password = page.getByLabel('New password', { exact: true });
  await tapAndOpenKeyboard(page, password);
  await expectAboveKeyboard(page.getByRole('button', { name: 'Change', exact: true }));
  await expectAboveKeyboard(password);
});

test('the code step starts above the phone navigation when no keyboard is open', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.route('**/api/v1/me/email', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { available: true, verified: 'ana.reyes@example.com', waiting: null } })
      : route.fulfill({ status: 202 }),
  );
  await openAccountOnSmallPhone(page);
  await page.getByRole('button', { name: 'Recovery email', exact: true }).tap();
  await page.getByRole('button', { name: 'Change', exact: true }).tap();
  await page.getByLabel('New email address', { exact: true }).fill('ana.reyes26@example.com');
  const password = page.getByLabel('Revue password', { exact: true });
  await password.fill('kape at tsokolate');
  await password.press('Enter');
  await expect(page.getByLabel('8-digit code', { exact: true })).toBeFocused();

  const navigation = (await page.getByRole('navigation', { name: 'Your workspace' }).boundingBox())!;
  const confirm = page.getByRole('button', { name: 'Confirm', exact: true });
  const confirmEnd = async () => {
    const { y, height } = (await confirm.boundingBox())!;
    return y + height;
  };
  await expect.poll(confirmEnd).toBeLessThanOrEqual(navigation.y);
});
