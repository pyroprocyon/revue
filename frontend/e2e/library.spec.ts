import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  test,
  expect,
  signOut,
  openAccount,
  openSignup,
  skipRecoveryEmail,
  lowercaseOffsetBelowMiddle,
  PASSWORD,
} from './fixtures';

const savedSetsPath = (url: URL) => url.pathname === '/api/v1/me/saved-sets';

async function register(page: Page, signupUrl: string) {
  const username = `library_${randomUUID().replaceAll('-', '').slice(0, 20)}`;
  await openSignup(page, signupUrl);
  await page.getByRole('textbox', { name: 'Username' }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await skipRecoveryEmail(page);
  await expect(page).toHaveURL(/\/today$/);
  await openAccount(page);
  await expect(page.getByText(username, { exact: true })).toBeVisible();
  return username;
}

async function signIn(page: Page, username: string) {
  await page.getByRole('textbox', { name: 'Username' }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function openReviewerSelection(page: Page) {
  await page.getByRole('button', { name: 'Library actions', exact: true }).click();
  await page.getByRole('button', { name: 'Select reviewers', exact: true }).click();
}

async function expectSavedHeadingHoldsOnlyActions(page: Page) {
  await expect(page.getByRole('link', { name: 'Create a deck', exact: true })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Collection layout' })).toHaveCount(0);
  const [actions, titlebar, heading] = await Promise.all([
    page.getByRole('button', { name: 'Library actions', exact: true }).boundingBox(),
    page.locator('.library-page .workspace-titlebar').boundingBox(),
    page.getByRole('heading', { name: 'Library', level: 1 }).boundingBox(),
  ]);
  expect(actions!.x + actions!.width).toBeCloseTo(titlebar!.x + titlebar!.width, 0);
  expect(actions!.y + actions!.height / 2).toBeCloseTo(heading!.y + heading!.height / 2, 0);
}

test.describe('Saved reviewer actions', () => {
  test.use({ hasTouch: true });

  test('a cached earlier page keeps Paused reachable after a later-page write', async ({ page, pilot }) => {
    pilot.addSaveableSet();
    pilot.addSaveableSet('secondary');
    await register(page, pilot.signupUrl);
    for (const key of ['published-test-set', 'second-test-set']) {
      await page.goto(`/sets/${key}`);
      await page.getByRole('button', { name: 'Save to Library', exact: true }).click();
      await expect(page.getByRole('link', { name: 'Open Library' })).toBeVisible();
    }
    let failEarlierRead = false;
    await page.route(savedSetsPath, async (route) => {
      const url = new URL(route.request().url());
      if (failEarlierRead && !url.searchParams.has('after') && url.searchParams.get('paused') === 'false') {
        return route.abort('failed');
      }
      url.searchParams.set('limit', '1');
      await route.fulfill({ response: await route.fetch({ url: url.href }) });
    });
    await page.goto('/library?shelf=saved');
    await expect(page.getByRole('link', { name: 'Open Published test set', exact: true })).toBeVisible();
    const paging = page.getByRole('navigation', { name: 'Library pages' });
    await paging.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByRole('button', { name: 'More actions for Second test reviewer' }).filter({ visible: true }).click();
    await page.getByRole('button', { name: 'Pause reviews', exact: true }).click();
    await page.getByRole('button', { name: 'Pause reviewer', exact: true }).click();
    await expect(page.getByText('Paused “Second test reviewer”.', { exact: true })).toBeVisible();
    failEarlierRead = true;
    await paging.getByRole('button', { name: 'Previous', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Open Published test set', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Review status: Active' }).click();
    await page.getByRole('button', { name: /^Paused(?: 1)?$/ }).click();
    await expect(page.getByRole('link', { name: 'Open Second test reviewer', exact: true })).toBeVisible();
  });

  test('the first paused reviewer stays reachable after the Active list refresh fails', async ({ page, pilot }) => {
    pilot.addSaveableSet();
    await register(page, pilot.signupUrl);
    await page.goto('/sets/published-test-set');
    await page.getByRole('button', { name: 'Save to Library', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Open Library' })).toBeVisible();
    await page.goto('/library?shelf=saved');
    await page.getByRole('button', { name: 'More actions for Published test set' }).filter({ visible: true }).click();
    await page.getByRole('button', { name: 'Pause reviews', exact: true }).click();
    await page.route(savedSetsPath, (route) =>
      new URL(route.request().url()).searchParams.get('paused') === 'false' ? route.abort('failed') : route.continue(),
    );
    await page.getByRole('button', { name: 'Pause reviewer', exact: true }).click();
    await expect(page.getByText('Paused “Published test set”.', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open Published test set', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Review status: Active' }).click();
    await page.getByRole('button', { name: 'Paused 1', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Open Published test set', exact: true })).toBeVisible();
  });

  test('an uncertain removal cannot be confirmed by a replacement session', async ({
    page,
    pilot,
    context,
    browser,
  }) => {
    pilot.addSaveableSet();
    const replacement = await browser.newContext();
    try {
      await register(await replacement.newPage(), pilot.signupUrl);
      await register(page, pilot.signupUrl);
      await page.goto('/sets/published-test-set');
      await page.getByRole('button', { name: 'Save to Library', exact: true }).click();
      await expect(page.getByRole('link', { name: 'Open Library' })).toBeVisible();
      await page.goto('/library?shelf=saved');
      const learnerState = await context.storageState();

      await page.route('**/api/v1/me/saved-sets/actions**', async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        await context.addCookies(await replacement.cookies());
        await route.abort('failed');
      });
      await page.getByRole('button', { name: 'More actions for Published test set' }).filter({ visible: true }).click();
      await page.getByRole('button', { name: 'Remove from Library', exact: true }).click();
      const checked = page.waitForResponse(
        (response) => response.url().includes('/saved-sets/actions?') && response.request().method() === 'GET',
      );
      await page.getByRole('button', { name: 'Remove', exact: true }).click();
      expect((await checked).status()).toBe(403);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByText(/Removed.*Published test set/)).toHaveCount(0);

      const original = await browser.newContext({ storageState: learnerState });
      try {
        const response = await original.request.get(`${pilot.origin}/api/v1/me/saved-sets`);
        expect(response.ok()).toBe(true);
        expect(await response.json()).toMatchObject({ items: [{ title: 'Published test set' }] });
      } finally {
        await original.close();
      }
    } finally {
      await replacement.close();
    }
  });

  for (const reply of ['delivered', 'lost']) {
    test(`a saved reviewer action refreshes Library after leaving when the response is ${reply}`, async ({
      page,
      pilot,
    }) => {
      pilot.addSaveableSet();
      await register(page, pilot.signupUrl);
      await page.goto('/sets/published-test-set');
      await page.getByRole('button', { name: 'Save to Library', exact: true }).click();
      await page.getByRole('link', { name: 'Open Library' }).click();
      await page.getByRole('link', { name: 'Back to Library' }).click();
      await page.getByRole('button', { name: 'More actions for Published test set' }).filter({ visible: true }).click();
      await page.getByRole('button', { name: 'Remove from Library', exact: true }).click();

      let resolve!: () => void;
      let started!: () => void;
      const deliver = new Promise<void>((release) => {
        resolve = release;
      });
      const requested = new Promise<void>((release) => {
        started = release;
      });
      await page.route('**/api/v1/me/saved-sets/actions', async (route) => {
        started();
        await deliver;
        const response = await route.fetch();
        expect(response.status()).toBe(204);
        if (reply === 'lost') await route.abort();
        else await route.fulfill({ response });
      });
      try {
        await page.getByRole('button', { name: 'Remove', exact: true }).click();
        await requested;
        await page.goBack();
        await expect(page.getByRole('dialog')).toHaveCount(0);

        resolve();
        await expect(page.getByText('This reviewer is no longer in your Library.')).toBeVisible();
        await page.goForward();
        await expect(page.getByRole('link', { name: 'Open Published test set', exact: true })).toHaveCount(0);
      } finally {
        resolve();
      }
    });
  }

  test('saved reviewer actions recover when the current server predates the action route', async ({ page, pilot }) => {
    pilot.addSaveableSet();
    await register(page, pilot.signupUrl);
    await page.goto('/sets/published-test-set');
    await page.getByRole('button', { name: 'Save to Library', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Open Library', exact: true })).toBeVisible();
    await page.goto('/library?shelf=saved');
    await page.getByRole('button', { name: 'More actions for Published test set' }).filter({ visible: true }).click();
    await page.getByRole('button', { name: 'Remove from Library', exact: true }).click();
    await page.route('**/api/v1/me/saved-sets/actions', (route) => route.fulfill({ status: 405 }));
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Reload Revue' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove', exact: true })).toHaveCount(0);
  });

  test('reviewer actions load on demand and a batch can pause, resume and recover a lost removal response', async ({
    page,
    pilot,
    context,
    browserName,
  }) => {
    pilot.addSaveableSet();
    pilot.addSaveableSet('secondary');
    await page.setViewportSize({ width: 390, height: 763 });
    await register(page, pilot.signupUrl);
    for (const key of ['published-test-set', 'second-test-set']) {
      await page.goto(`/sets/${key}`);
      await page.getByRole('button', { name: 'Save to Library', exact: true }).click();
      await expect(page.getByRole('link', { name: 'Open Library' })).toBeVisible();
    }
    const actionModules: string[] = [];
    page.on('request', (request) => {
      if (/\/assets\/SavedReviewerActions-.*\.js$/.test(request.url())) actionModules.push(request.url());
    });
    await page.goto('/library?shelf=saved&q=Published');
    const first = page.getByRole('link', { name: 'Open Published test set', exact: true }).filter({ visible: true });
    await expect(first).toBeVisible();
    expect(actionModules).toHaveLength(0);
    const menu = page.getByRole('dialog', { name: 'Published test set', exact: true });
    if (browserName === 'chromium') {
      const box = (await first.boundingBox())!;
      const touch = await context.newCDPSession(page);
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
      });
      await expect(menu.getByRole('button', { name: 'Pause reviews' })).toBeVisible();
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await page.getByRole('button', { name: 'More actions for Published test set' }).filter({ visible: true }).tap();
    }
    await expect(menu.getByRole('button', { name: 'Pause reviews' })).toBeVisible();
    await expect(menu).toHaveCSS('user-select', 'none');
    await expect(page).toHaveURL(/\/library\?shelf=saved&q=Published$/);
    expect(actionModules).toHaveLength(1);

    await menu.getByRole('button', { name: 'Pause reviews' }).click();
    const single = page.getByRole('dialog', { name: 'Pause reviewer?' });
    await expect(single).toContainText('Published test set');
    await expect(single.getByRole('list')).toHaveCSS('background-image', /^linear-gradient/);
    await expect(single.getByRole('button', { name: 'Pause reviewer', exact: true })).toHaveCSS(
      'background-image',
      /^linear-gradient/,
    );
    await single.getByRole('button', { name: 'Cancel' }).click();
    await menu.getByRole('button', { name: 'Remove from Library' }).click();
    const singleRemoval = page.getByRole('dialog', { name: 'Remove from Library?' });
    await expect(singleRemoval).toContainText('Published test set');
    await singleRemoval.getByRole('button', { name: 'Keep' }).click();
    await menu.getByRole('button', { name: 'Close reviewer actions' }).click();
    await openReviewerSelection(page);
    const select = page.getByRole('dialog', { name: 'Select reviewers' });
    await expect(
      select.getByRole('checkbox', { name: 'Select all 1 matching reviewer in this view' }),
    ).not.toBeChecked();
    await expect(select.getByText('0 of 1 selected')).toBeVisible();
    await select.getByRole('button', { name: 'Close reviewer selection', exact: true }).click();
    await page.getByRole('button', { name: 'Clear reviewer search' }).click();
    await openReviewerSelection(page);
    await select.getByRole('checkbox', { name: 'Select all 2 reviewers in this view' }).check();
    await expect(select.getByText('2 of 2 selected')).toBeVisible();
    await expect(select.getByRole('button').last(), 'the main action is last').toHaveText('Pause');
    await select.getByRole('button', { name: 'Pause', exact: true }).click();
    const pause = page.getByRole('dialog', { name: 'Pause 2 reviewers?' });
    await pause.getByRole('button', { name: 'Cancel' }).click();
    await expect(select.getByRole('group').getByRole('checkbox', { checked: true })).toHaveCount(2);
    await select.getByRole('button', { name: 'Pause', exact: true }).click();
    await pause.getByRole('button', { name: 'Pause 2 reviewers' }).click();
    await expect(page.getByText('Paused 2 reviewers.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Review status: Active' }).click();
    await page.getByRole('button', { name: 'Paused 2' }).click();

    await page.setViewportSize({ width: 1440, height: 900 });
    await openReviewerSelection(page);
    await select.getByRole('checkbox', { name: 'Select Published test set' }).check();
    await select.getByRole('checkbox', { name: 'Select Second test reviewer' }).check();
    await select.getByRole('button', { name: 'Resume', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Resume 2 reviewers?' })
      .getByRole('button', { name: 'Resume 2 reviewers' })
      .click();
    await expect(page.getByText('Resumed 2 reviewers.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Review status: Paused' })).toBeHidden();
    await page.getByRole('group', { name: 'Review status' }).getByRole('button', { name: 'Active 2' }).click();
    await openReviewerSelection(page);
    await select.getByRole('checkbox', { name: 'Select Published test set' }).check();
    await select.getByRole('checkbox', { name: 'Select Second test reviewer' }).check();

    let writes = 0;
    let checks = 0;
    await page.route('**/api/v1/me/saved-sets/actions**', async (route) => {
      if (route.request().method() === 'POST') {
        writes++;
        const response = await route.fetch();
        expect(response.status()).toBe(204);
        await route.abort('failed');
        return;
      }
      checks++;
      if (checks === 1) await route.abort('failed');
      else await route.continue();
    });
    await select.getByRole('button', { name: 'Remove', exact: true }).click();
    const remove = page.getByRole('dialog', { name: 'Remove 2 reviewers?' });
    await expect(remove).toContainText('Your progress is kept.');
    await remove.getByRole('button', { name: 'Remove', exact: true }).click();
    const check = remove.getByRole('button', { name: 'Check Library' });
    await expect(check).toBeVisible();
    await expect(remove.getByRole('button', { name: 'Remove', exact: true })).toHaveCount(0);
    await check.click();
    await expect(page.getByText('Removed 2 reviewers from your Library. Your progress is kept.')).toBeVisible();
    await expect(page).toHaveURL(/\/library\?shelf=saved$/);
    expect(writes).toBe(1);
    expect(checks).toBe(2);
  });
});

test('keyboard focus stays in a reviewer removal while it saves and after it fails', async ({ page, pilot }) => {
  pilot.addSaveableSet();
  await register(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Open Library' })).toBeVisible();
  const remove = page.getByRole('button', { name: 'Remove', exact: true });
  const removing = page.getByRole('button', { name: 'Removing…', exact: true });
  async function holdFailedRemoval() {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/v1/me/saved-sets/actions**', async (route) => {
      await held;
      await route.abort('failed');
    });
    return release;
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/library?shelf=saved');
  await page.getByRole('button', { name: 'More actions for Published test set' }).filter({ visible: true }).click();
  await page.getByRole('button', { name: 'Remove from Library', exact: true }).click();
  let release = await holdFailedRemoval();
  await remove.press('Enter');
  await expect(removing).toBeFocused();
  release();
  const check = page.getByRole('button', { name: 'Check Library', exact: true });
  await expect(check).toBeFocused();
  await page.unroute('**/api/v1/me/saved-sets/actions**');
  await check.press('Enter');
  await expect(remove).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  await page.getByRole('link', { name: 'Open Published test set', exact: true }).click();
  await page.getByRole('button', { name: 'Reviewer settings', exact: true }).click();
  await page.getByRole('button', { name: 'Remove from Library', exact: true }).click();
  release = await holdFailedRemoval();
  await remove.press('Enter');
  await expect(removing).toBeFocused();
  release();
  const retry = page.getByRole('button', { name: 'Try removing again', exact: true });
  await expect(retry).toBeFocused();
  await page.unroute('**/api/v1/me/saved-sets/actions**');

  release = await holdFailedRemoval();
  await retry.press('Enter');
  await expect(removing).toBeFocused();
  const search = page.getByRole('searchbox', { name: 'Search cards', exact: true });
  await search.click();
  await page.keyboard.type('allele', { delay: 60 });
  await expect(search).toHaveValue('allele');
  release();
});

test('Select reviewers stays closed after Back to a reviewer and a return to Library', async ({ page, pilot }) => {
  pilot.addSaveableSet();
  await register(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Open Library' })).toBeVisible();
  await page.goto('/library?shelf=saved');
  const reviewer = page.getByRole('link', { name: 'Open Published test set', exact: true });
  await reviewer.click();
  const title = page.getByRole('heading', { name: 'Published test set', level: 1 });
  await expect(title).toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: 'Saved', exact: false }).click();
  await openReviewerSelection(page);
  const select = page.getByRole('dialog', { name: 'Select reviewers' });
  await expect(select).toBeVisible();
  await page.goBack();
  await expect(title).toBeVisible();
  await page.getByRole('link', { name: 'Back to Library', exact: true }).click();
  await expect(reviewer).toBeVisible();
  await expect(select).toHaveCount(0);
});

test('Back restores the Saved shelf after its reviewer bundle fails to load offline', async ({ page, pilot }) => {
  pilot.addSaveableSet();
  await register(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await expect(page.getByRole('link', { name: 'Open Library' })).toBeVisible();
  await page.goto('/library?shelf=saved');

  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { value: false }));
  let documentRequests = 0;
  page.on('request', (request) => {
    if (request.isNavigationRequest()) documentRequests++;
  });
  await page.route('**/assets/SavedSetBrowser-*.js', (route) => route.abort('failed'));
  const reviewer = page.getByRole('link', { name: 'Open Published test set', exact: true });
  await reviewer.click();
  const failure = page.getByRole('heading', { name: 'Something went wrong' });
  await expect(failure).toBeFocused();
  expect(documentRequests).toBe(0);

  await page.goBack();
  await expect(page).toHaveURL(/\/library\?shelf=saved$/);
  await expect(reviewer).toBeVisible();
  await expect(failure).toHaveCount(0);
});

test('a page that stops working shows its card below the phone logo and is counted without cookies', async ({
  page,
  pilot,
}) => {
  await register(page, pilot.signupUrl);
  await page.route('**/api/v1/cards/due*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), studyDays: {} } });
  });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 763 });
    const crashReport = page.waitForResponse('**/api/v1/page-crashes');
    await page.goto('/today');
    await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeFocused();
    const report = await crashReport;
    expect(report.status()).toBe(204);
    expect(report.request().postData()).toMatch(/^page=today&build=[0-9a-f]{16}$/);
    expect((await report.request().allHeaders()).cookie).toBeUndefined();
    const [logo, card] = await Promise.all([
      page.locator('.workspace-help').boundingBox(),
      page.locator('.route-error-card').boundingBox(),
    ]);
    expect(card!.y).toBeGreaterThan(logo!.y + logo!.height);
  }
});

test('Go to Today on a crashed Today loads the page again', async ({ page, pilot }) => {
  await register(page, pilot.signupUrl);
  await page.route('**/api/v1/cards/due*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), studyDays: {} } });
  });
  await page.goto('/today');
  const failure = page.getByRole('heading', { name: 'Something went wrong' });
  await expect(failure).toBeFocused();
  await page.unroute('**/api/v1/cards/due*');

  await page.getByRole('link', { name: 'Go to Today' }).click();

  await expect(page.getByRole('heading', { name: 'No cards to review yet' })).toBeVisible();
  await expect(failure).toHaveCount(0);
  await expect(page).toHaveURL(/\/today$/);
});

test('a paused saved-set link loads directly and retries its own failed read', async ({ page, pilot }) => {
  pilot.addSaveableSet();
  await register(page, pilot.signupUrl);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  const open = page.getByRole('link', { name: 'Open Library' });
  const linkedSet = (await open.getAttribute('href'))!;
  const id = new URL(linkedSet, page.url()).searchParams.get('set');
  const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
  const pause = await page.request.put(`/api/v1/me/saved-sets/${id}/pause`, {
    headers: { [csrf.headerName]: csrf.token },
  });
  expect(pause.status()).toBe(204);

  const reads: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/v1/decks' || path.startsWith('/api/v1/me/saved-sets')) reads.push(path);
  });
  const detail = `/api/v1/me/saved-sets/${id}`;
  let failDetail!: () => void;
  const pendingDetail = new Promise<void>((resolve) => {
    failDetail = resolve;
  });
  await page.route(
    (url) => url.pathname === detail,
    async (route) => {
      await pendingDetail;
      await route.fulfill({ status: 503 });
    },
    { times: 1 },
  );
  try {
    const firstCards = page.waitForResponse((response) => new URL(response.url()).pathname === `${detail}/cards`);
    await open.click();
    expect((await firstCards).status()).toBe(200);
    expect([...reads].sort()).toEqual([detail, `${detail}/cards`]);
    await expect(page.getByRole('list', { name: 'Cards' })).toHaveCount(0);
  } finally {
    failDetail();
  }
  await expect(page.getByRole('alert')).toContainText('This saved reviewer couldn’t load');
  await expect(page).toHaveURL(new URL(linkedSet, page.url()).href);

  await page.getByRole('button', { name: 'Retry saved reviewer', exact: true }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Published test set', exact: true })).toBeFocused();
  await expect(page.getByText('Paused', { exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Cards' }).getByRole('button', { name: /Test question/ })).toBeVisible();
  expect([...reads].sort()).toEqual([detail, detail, `${detail}/cards`]);
  await page.getByRole('link', { name: 'Back to Library', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
});

test('saved cards can be searched and opened read-only on a phone and tablet', async ({ page, pilot }) => {
  pilot.addSaveableSet();
  await register(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await page.getByRole('link', { name: 'Open Library' }).click();
  await page.setViewportSize({ width: 320, height: 568 });
  const { items: saved } = await (await page.request.get('/api/v1/me/saved-sets')).json();
  const { items } = await (await page.request.get(`/api/v1/me/saved-sets/${saved[0].id}/cards`)).json();
  const question = items[0].question;
  await expect(page.getByRole('heading', { name: 'Published test set', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Library collections' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Back to Library', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Help', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Remove from Library/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Public preview/ })).toHaveCount(0);
  const about = page.getByRole('button', { name: 'About this reviewer' });
  await expect(about).toHaveAttribute('aria-expanded', 'false');
  const closedGradient = await about.evaluate((button) => getComputedStyle(button).backgroundImage);
  await about.click();
  await expect(about).toHaveAttribute('aria-expanded', 'true');
  await expect(about).not.toHaveCSS('background-image', closedGradient);
  await expect(page.getByText(saved[0].description, { exact: true })).toBeVisible();
  await about.click();
  await expect(about).toHaveCSS('background-image', closedGradient);
  await page.getByRole('button', { name: 'Reviewer settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Reviewer settings' });
  await expect(settings.getByRole('button', { name: /Remove from Library/ })).toBeVisible();
  const preview = settings.getByRole('link', { name: 'Public preview: Published test set', exact: true });
  await expect(preview).toHaveAccessibleDescription('Open the shareable page for this reviewer.');
  await expect(preview).toHaveAttribute('href', '/sets/published-test-set');
  await expect(settings.getByText('Public preview', { exact: true })).toHaveCount(1);
  await settings.getByRole('button', { name: 'Close reviewer settings' }).click();
  await expect(page.getByRole('button', { name: 'Reviewer settings' })).toBeFocused();
  const row = page.getByRole('list', { name: 'Cards' }).getByRole('button', { name: question, exact: false });
  await row.click();
  const reader = page.getByRole('dialog', { name: question });
  await expect(reader.getByText(items[0].answer, { exact: true })).toBeVisible();
  await expect(reader.getByRole('button', { name: /Edit|Delete|Rate/ })).toHaveCount(0);
  await reader.getByRole('button', { name: 'Back to cards' }).click();
  await expect(row).toBeFocused();
  await page.getByRole('button', { name: 'Search cards', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search cards' });
  await expect(search).toBeFocused();
  await expect(about).toBeHidden();
  await search.fill('no matching question');
  await search.press('Enter');
  await expect(page.getByText('No cards match your search.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear card search', exact: true }).click();
  await expect(search).toBeFocused();
  await expect(row).toBeVisible();
  await page.setViewportSize({ width: 920, height: 900 });
  await expect(page.getByRole('group', { name: 'Cards header', exact: true }).getByRole('searchbox')).toBeVisible();
  const selectedCard = page.getByRole('region', { name: 'Selected card' });
  await expect(selectedCard.getByRole('heading', { name: question })).toBeVisible();
  await row.focus();
  await page.keyboard.press('Tab');
  await expect(selectedCard).toBeFocused();
  const tileBefore = (await about.boundingBox())!;
  await about.click();
  const description = page.getByText(saved[0].description, { exact: true });
  await expect(description).toBeVisible();
  const [tileAfter, descriptionBox, cardBox] = await Promise.all([
    about.boundingBox(),
    description.boundingBox(),
    selectedCard.boundingBox(),
  ]);
  expect(tileAfter!.y).toBe(tileBefore.y);
  expect(descriptionBox!.y).toBeGreaterThan(tileAfter!.y + tileAfter!.height);
  expect(descriptionBox!.y).toBeLessThan(cardBox!.y);
  expect(descriptionBox!.x).toBeGreaterThanOrEqual(cardBox!.x);
  await about.click();
  await expect(description).toBeHidden();
  await page.getByRole('button', { name: 'Reviewer settings' }).click();
  const pane = page.getByRole('region', { name: 'Reviewer settings' });
  const remove = pane.getByRole('button', { name: /Remove from Library/ });
  const pause = pane.getByRole('switch', { name: 'Reviews' });
  const previewLink = pane.getByRole('link', { name: /Public preview/ });
  const [removeBounds, pauseBounds, previewBounds] = await Promise.all([
    remove.boundingBox(),
    pause.boundingBox(),
    previewLink.boundingBox(),
  ]);
  for (const action of [removeBounds!, pauseBounds!]) {
    expect(action.x).toBeGreaterThan(previewBounds!.x);
    expect(action.x + action.width).toBeLessThan(previewBounds!.x + previewBounds!.width);
    expect(action.width).toBeGreaterThan(previewBounds!.width * 0.8);
    expect(action.height).toBeGreaterThanOrEqual(48);
  }
  await pane.getByRole('button', { name: 'Close reviewer settings' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(920);
  await page.getByRole('link', { name: 'Back to Library', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Open Published test set' })).toBeFocused();
});

test('wide saved reviewer search retains composing text when due cards finish loading', async ({ page, pilot }) => {
  pilot.addSaveableSet();
  await register(page, pilot.signupUrl);
  await page.setViewportSize({ width: 920, height: 900 });
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  const link = page.getByRole('link', { name: 'Open Library' });
  await expect(link).toBeVisible();

  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => /^\/api\/v1\/me\/saved-sets\/[^/]+\/cards$/.test(url.pathname),
    async (route) => {
      await pending;
      const response = await route.fetch();
      const data = await response.json();
      await route.fulfill({
        response,
        json: { ...data, progress: { ...data.progress, dueCards: 1 }, dueCardIds: [data.items[0].id] },
      });
    },
    { times: 1 },
  );
  try {
    await page.goto((await link.getAttribute('href'))!);
    const search = page.getByRole('searchbox', { name: 'Search cards' });
    const dueGroup = page.getByRole('list', { name: 'Cards' }).getByRole('heading', { name: /^Due now/ });
    await expect(search).toBeVisible();
    await expect(dueGroup).toHaveCount(0);
    await search.focus();
    await search.dispatchEvent('compositionstart');
    await search.fill('Test question');
    release();
    await expect(dueGroup).toBeVisible();
    await expect(search).toBeFocused();
    await expect(search).toHaveValue('Test question');
    await search.dispatchEvent('compositionend');
    await expect(page).toHaveURL((url) => url.searchParams.get('cardQuery') === 'Test question');
    await expect(page.getByRole('list', { name: 'Cards' }).getByText('Test question')).toBeVisible();
  } finally {
    release();
  }
});

test('saved set reviews can pause from Today and resume from Reviewer settings @student-journey', async ({
  page,
  pilot,
}, info) => {
  pilot.addSaveableSet();
  await register(page, pilot.signupUrl);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await page.getByRole('link', { name: 'Open Library' }).click();
  const detail = page.url();
  const start = page.getByRole('link', { name: 'Start review: Published test set' });
  await start.click();
  await expect(page.getByRole('button', { name: 'Show answer' })).toBeVisible();
  await page.getByRole('link', { name: 'Finish for now' }).click();
  await expect(page.getByRole('link', { name: 'Continue', exact: true })).toBeVisible();

  await page.goto(detail);
  await page.getByRole('button', { name: 'Reviewer settings' }).click();
  const sheet = page.getByRole('dialog', { name: 'Reviewer settings' });
  const reviews = sheet.getByRole('switch', { name: 'Reviews' });
  await reviews.press('Enter');
  await expect(reviews).toHaveAttribute('aria-checked', 'false');
  await expect(reviews).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.screenshot({ path: info.outputPath('paused-set-phone.png') });
  await sheet.getByRole('button', { name: 'Close reviewer settings' }).click();
  await expect(start).toHaveCount(0);
  await expect(page.getByText('Paused', { exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Cards' }).getByRole('button', { name: /Test question/ })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Library', exact: true }).click();
  const active = page.getByRole('button', { name: 'Review status: Active' });
  await expect(active).toHaveCSS('color', 'rgb(24, 100, 171)');
  await active.click();
  await page.getByRole('button', { name: 'Paused 1', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Review status: Paused' })).toBeFocused();
  await expect(page.getByRole('link', { name: 'Open Published test set' })).toBeVisible();
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your review', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your cards are paused' })).toBeVisible();
  await expect(page.getByText('Published test set', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Continue', exact: true })).toHaveCount(0);

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(detail);
  await expect(page.getByText('Paused', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Reviewer settings' }).click();
  const settings = page.getByRole('region', { name: 'Reviewer settings' });
  await settings.getByRole('switch', { name: 'Reviews' }).click();
  await expect(settings.getByRole('switch', { name: 'Reviews' })).toHaveAttribute('aria-checked', 'true');
  await expect(start).toBeVisible();
  await page.screenshot({ path: info.outputPath('resumed-set-desktop.png') });

  await settings.getByRole('switch', { name: 'Reviews' }).click();
  const resume = page.getByRole('button', { name: 'Resume reviews', exact: true });
  await resume.press('Enter');
  await expect(start).toBeFocused();

  await settings.getByRole('switch', { name: 'Reviews' }).click();
  await expect(resume).toBeVisible();
  await page.route('**/api/v1/me/saved-sets/*/cards**', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, progress: { ...body.progress, dueCards: 0, newCards: 0 } } });
  });
  await resume.press('Enter');
  await expect(page.getByRole('button', { name: 'Reviewer settings', exact: true })).toBeFocused();
});

test('removal refreshes Library, supports resaving, and recovers a lost response @student-journey', async ({
  page,
  context,
  pilot,
}, info) => {
  pilot.addSaveableSet();
  await page.clock.install();
  const username = await register(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await page.getByRole('link', { name: 'Open Library', exact: true }).click();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByRole('button', { name: 'Reviewer settings' }).click();
  const remove = page.getByRole('button', { name: 'Remove from Library', exact: true });
  const confirm = page.getByRole('button', { name: 'Remove', exact: true });
  await expect(remove).toHaveCSS('color', 'rgb(201, 42, 42)');
  await expect(remove.locator('svg')).toBeVisible();
  await remove.focus();
  await page.keyboard.press('Enter');
  const keep = page.getByRole('button', { name: 'Keep', exact: true });
  await expect(page.getByRole('region', { name: 'Remove from Library?' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Remove from Library', exact: true })).toHaveCount(0);
  await expect(page.getByText('Your study progress stays saved.', { exact: true })).toHaveCount(0);
  await expect(keep).toBeFocused();
  await expect(keep).toHaveAccessibleDescription(/Your progress is kept/);
  await expect(confirm).toHaveCSS('font-size', await keep.evaluate((button) => getComputedStyle(button).fontSize));
  await expect(confirm).toBeInViewport({ ratio: 1 });
  expect(
    await confirm.evaluate((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }),
  ).toBe(true);
  expect((await (await page.request.get('/api/v1/me/saved-sets')).json()).items).toHaveLength(1);
  await page.keyboard.press('Tab');
  await expect(confirm).toBeFocused();
  await page.keyboard.press('Enter');
  const notice = page.getByRole('status').filter({ hasText: 'Removed “Published test set”' });
  await expect(notice).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Published test set', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Saved reviewers', exact: true })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('library-removed-phone.png'), fullPage: true });
  await page.clock.fastForward(6_000);
  await expect(notice).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeFocused();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Saved reviewers', exact: true })).toHaveCount(0);
  await openAccount(page);
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'How it works', exact: true })).toHaveCount(0);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await page.getByRole('link', { name: 'Open Library', exact: true }).click();
  await page.getByRole('button', { name: 'Reviewer settings' }).click();
  let lost = false;
  await page.route('**/api/v1/me/saved-sets/actions', async (route) => {
    if (route.request().method() === 'POST' && !lost) {
      lost = true;
      const response = await route.fetch();
      expect(response.status()).toBe(204);
      await route.abort('connectionreset');
    } else await route.continue();
  });
  await remove.click();
  await confirm.click();
  await expect(page.getByRole('alert')).toContainText('couldn’t confirm removal');
  await expect(page.getByRole('heading', { name: 'Published test set', exact: true })).toBeVisible();
  expect((await (await page.request.get('/api/v1/me/saved-sets')).json()).items).toHaveLength(0);
  await page.getByRole('button', { name: 'Try removing again', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Saved reviewers', exact: true })).toHaveCount(0);
  await page.unroute('**/api/v1/me/saved-sets/actions');
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await page.getByRole('link', { name: 'Open Library', exact: true }).click();
  await page.getByRole('button', { name: 'Reviewer settings' }).click();
  await expect(remove).toBeVisible();
  const { pathname, search } = new URL(page.url());
  const reviewerPath = pathname + search;
  await context.clearCookies();
  await remove.click();
  await confirm.click();
  await expect(page).toHaveURL(
    (url) => url.pathname === '/sign-in' && url.searchParams.get('returnTo') === reviewerPath,
  );
  await signIn(page, username);
  await expect(page).toHaveURL(new URL(reviewerPath, page.url()).href);
  await expect(page.getByRole('heading', { name: 'Published test set', exact: true })).toBeVisible();
  expect((await (await page.request.get('/api/v1/me/saved-sets')).json()).items).toHaveLength(1);
});

test('an open reviewer removal confirmation cannot remove a replacement membership', async ({ page, pilot }) => {
  pilot.addSaveableSet();
  await register(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await page.getByRole('link', { name: 'Open Library', exact: true }).click();
  await page.getByRole('button', { name: 'Reviewer settings' }).click();
  await page.getByRole('button', { name: 'Remove from Library', exact: true }).click();
  const confirmation = page.getByRole('region', { name: 'Remove from Library?' });
  await expect(confirmation.getByRole('button', { name: 'Keep' })).toBeFocused();
  const { items } = await (await page.request.get('/api/v1/me/saved-sets')).json();
  const original = items[0];
  const { headerName, token } = await (await page.request.get('/api/v1/auth/csrf')).json();
  const headers = { [headerName]: token };
  const save = `/api/v1/sets/${original.id}/save`;
  await expect(await page.request.delete(save, { headers })).toBeOK();
  const replaced = await page.request.post(save, { headers });
  await expect(replaced).toBeOK();
  const replacement = await replaced.json();
  expect(replacement.savedAt).not.toBe(original.savedAt);

  await confirmation.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('This reviewer changed in another tab.');
  const list = await (await page.request.get('/api/v1/me/saved-sets')).json();
  expect(list.items).toMatchObject([{ id: original.id, savedAt: replacement.savedAt }]);
  await expect(page.getByRole('button', { name: 'Back to reviewer' })).toBeFocused();
});

test('onboarding samples offer practice and reject direct saves', async ({ page, pilot }) => {
  await register(page, pilot.signupUrl);
  const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
  for (const key of ['tag-ulan-na', 'totoo-ba-yan', 'watawat-at-lupang-hinirang']) {
    const summary = await (await page.request.get(`/api/v1/public-sets/${key}`)).json();
    expect(summary.saveAllowed).toBe(false);
    await page.goto(`/s/${summary.shareCode}`);
    await expect(page.getByRole('link', { name: 'Try 5 cards' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save to Library' })).toHaveCount(0);
    const response = await page.request.post(`/api/v1/sets/${Number.parseInt(summary.shareCode, 36)}/save`, {
      headers: { [csrf.headerName]: csrf.token },
    });
    expect(response.status()).toBe(404);
  }
  await page.goto('/library');
  await expect(page.getByRole('heading', { name: 'Saved reviewers', exact: true })).toHaveCount(0);
});

test('signing in from a private Library link returns to Library @student-journey', async ({ page, pilot }) => {
  const name = await register(page, pilot.signupUrl);
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto('/library');
  await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Flibrary$/);
  await signIn(page, name);
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByRole('heading', { name: 'Saved reviewers', exact: true })).toHaveCount(0);
});

test('retired-set removal warns, supports keyboard cancellation and fits narrow screens', async ({
  page,
  pilot,
}, info) => {
  pilot.addSaveableSet('retirement');
  await register(page, pilot.signupUrl);
  await page.goto('/sets/retirement-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await expect(page.getByRole('link', { name: 'Open Library', exact: true })).toBeVisible();
  pilot.retireTestSet();
  await page.getByRole('link', { name: 'Open Library', exact: true }).click();
  await page.getByRole('button', { name: 'Reviewer settings' }).click();
  const remove = page.getByRole('button', { name: 'Remove from Library', exact: true });
  let writes = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/v1/me/saved-sets/actions') writes += 1;
  });
  await remove.focus();
  await page.keyboard.press('Enter');
  const keep = page.getByRole('button', { name: 'Keep', exact: true });
  await expect(keep).toBeFocused();
  await expect(page.getByText(/you won’t be able to save it again/)).toBeVisible();
  for (const [label, width, height, scale] of [
    ['phone', 360, 800, 100],
    ['tablet', 640, 900, 100],
    ['desktop', 1280, 900, 100],
    ['enlarged', 320, 568, 200],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = `${size}%`;
    }, scale);
    const settings = page.getByRole(label === 'desktop' ? 'region' : 'dialog', {
      name: 'Reviewer settings',
      exact: true,
    });
    await expect(settings).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    for (const name of ['Keep', 'Remove']) {
      const button = settings.getByRole('button', { name, exact: true });
      await expect.poll(async () => (await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(48);
    }
    await page.screenshot({ path: info.outputPath(`retired-remove-${label}.png`), fullPage: true });
  }
  await keep.click();
  await expect(remove).toBeFocused();
  await expect(remove).toHaveAccessibleDescription('Your study progress stays saved.');
  expect(writes).toBe(0);
  await page.keyboard.press('Enter');
  await expect(keep).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Remove', exact: true })).toBeFocused();
  const refreshedLibrary = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/v1/me/saved-sets' && response.ok(),
  );
  await page.keyboard.press('Enter');
  expect((await (await refreshedLibrary).json()).items).toEqual([]);
  await expect(page.getByRole('heading', { name: 'Saved reviewers', exact: true })).toHaveCount(0);
  expect(writes).toBe(1);
});

test('a visitor who finishes a trial creates an account and saves that reviewer @student-journey', async ({
  page,
  pilot,
}) => {
  pilot.addSaveableSet();
  await openSignup(page, pilot.signupUrl);
  const reviewer = await (await page.request.get('/api/v1/public-sets/published-test-set')).json();
  const cards = [1, 2, 3, 4, 5].map((card) => ({
    key: `card-${card}`,
    question: `Question ${card}?`,
    answer: 'Answer',
  }));
  await page.route('**/api/v1/public-sets/published-test-set/demo-cards', (route) =>
    route.fulfill({
      json: {
        setTitle: reviewer.title,
        publisherName: 'Revue',
        shareCode: reviewer.shareCode,
        saveAllowed: true,
        cards,
      },
    }),
  );
  await page.goto('/sets/published-test-set/try');
  for (let card = 0; card < 5; card++) {
    await page.getByRole('button', { name: 'Show answer' }).click();
    await page.getByRole('button', { name: /^Good:/ }).click();
  }

  await page.getByRole('link', { name: 'Save this reviewer' }).click();
  await page.getByRole('textbox', { name: 'Username' }).fill(`trial_${randomUUID().replaceAll('-', '').slice(0, 20)}`);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await skipRecoveryEmail(page);

  await expect(page).toHaveURL(/\/sets\/published-test-set$/);
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await expect(page.getByRole('link', { name: 'Open Library', exact: true })).toBeVisible();
});

test('a tagged link counts its open, trial and signup once @student-journey', async ({ browser, pilot }) => {
  const tag = `e2e-${randomUUID().slice(0, 8)}`;
  const reviewer = 'watawat-at-lupang-hinirang';
  pilot.addLinkTag(tag);
  // The server doesn't count a browser that says it is headless.
  const probe = await browser.newPage();
  const userAgent = (await probe.evaluate(() => navigator.userAgent)).replace('Headless', '');
  await probe.close();
  const context = await browser.newContext({ baseURL: pilot.origin, userAgent });
  const page = await context.newPage();
  const { shareCode } = await (await page.request.get(`/api/v1/public-sets/${reviewer}`)).json();

  await page.goto(`/s/${shareCode}?from=${tag}`);
  await page.getByRole('link', { name: 'Try 5 cards' }).click();
  for (let card = 0; card < 5; card++) {
    await page.getByRole('button', { name: 'Show answer' }).click();
    await page.getByRole('button', { name: /^Good:/ }).click();
  }
  await expect(page.getByRole('heading', { name: 'You practiced 5 cards.' })).toBeVisible();
  await page.goto(`/s/${shareCode}?from=${tag}`);
  await expect(page.getByRole('link', { name: 'Try 5 cards' })).toBeVisible();
  await register(page, pilot.signupUrl);

  await expect
    .poll(() => pilot.funnelTotals(tag))
    .toEqual([`open ${reviewer} 1`, `signup ${reviewer} 1`, `trial_finish ${reviewer} 1`, `trial_start ${reviewer} 1`]);
  await context.close();
});

test('explicit save survives sign-in return, duplicate save, reload and another learner @student-journey', async ({
  page,
  browser,
  pilot,
}) => {
  pilot.addSaveableSet();
  const name = await register(page, pilot.signupUrl);
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Saved reviewers', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Create a deck', exact: true })).toBeVisible();
  await openAccount(page);
  await signOut(page);
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto('/sign-in?returnTo=%2Fsets%2Fpublished-test-set');
  await signIn(page, name);
  await expect(page).toHaveURL(/\/sets\/published-test-set$/);
  await expect(page.getByRole('button', { name: 'Save to Library' })).toBeVisible();
  expect((await (await page.request.get('/api/v1/me/saved-sets')).json()).items).toHaveLength(0);

  const saveButton = page.getByRole('button', { name: 'Save to Library' });
  const openLibrary = page.getByRole('link', { name: 'Open Library', exact: true });
  await saveButton.focus();
  await expect(saveButton).toBeFocused();
  const saveSlot = await saveButton.boundingBox();
  await page.keyboard.press('Enter');
  await expect(openLibrary).toBeFocused();
  expect(await openLibrary.boundingBox()).toEqual(saveSlot);
  await expect(openLibrary).toHaveAccessibleDescription('Saved to your Library');
  await expect(openLibrary.getByText('Saved', { exact: true })).toBeVisible();
  await page.clock.install();
  await page.reload();
  await expect(openLibrary.getByText('Saved', { exact: true })).toBeVisible();
  const membershipUrl = '**/api/v1/sets/*/save';
  let releaseMembership!: () => void;
  const waitForRelease = new Promise<void>((resolve) => {
    releaseMembership = resolve;
  });
  await page.route(
    membershipUrl,
    async (route) => {
      await waitForRelease;
      await route.continue();
    },
    { times: 1 },
  );
  const refreshedMembership = page.waitForResponse(membershipUrl);
  try {
    await openLibrary.focus();
    await page.clock.fastForward(31_000);
    await Promise.all([
      page.waitForRequest(membershipUrl),
      page.evaluate(() => window.dispatchEvent(new Event('visibilitychange'))),
    ]);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(openLibrary).toBeFocused();
    await expect(openLibrary.getByText('Saved', { exact: true })).toBeVisible();
  } finally {
    releaseMembership();
  }
  await refreshedMembership;
  await openLibrary.click();
  await expect(page.getByRole('heading', { name: 'Published test set' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Published test set' })).toBeVisible();
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole('link', { name: 'Public preview: Published test set' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  const saved = await (await page.request.get('/api/v1/me/saved-sets')).json();
  expect(saved.items).toHaveLength(1);
  const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
  const duplicate = await page.request.post(`/api/v1/sets/${saved.items[0].id}/save`, {
    headers: { [csrf.headerName]: csrf.token },
  });
  expect(duplicate.ok()).toBe(true);
  expect((await duplicate.json()).savedAt).toBe(saved.items[0].savedAt);

  const other = await browser.newContext();
  try {
    const otherPage = await other.newPage();
    await register(otherPage, pilot.signupUrl);
    await otherPage.goto(`${pilot.origin}/library`);
    await expect(otherPage.getByRole('heading', { name: 'Saved reviewers', exact: true })).toHaveCount(0);
    expect((await (await otherPage.request.get(`${pilot.origin}/api/v1/me/saved-sets`)).json()).items).toHaveLength(0);
  } finally {
    await other.close();
  }
});

test('lost save response is unconfirmed until a duplicate-safe retry, with expired-session recovery @student-journey', async ({
  page,
  context,
  pilot,
}, info) => {
  pilot.addSaveableSet();
  await register(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await expect(page.getByRole('button', { name: 'Save to Library' })).toBeVisible();
  let interrupted = false;
  await page.route('**/api/v1/sets/*/save', async (route) => {
    if (route.request().method() === 'POST' && !interrupted) {
      interrupted = true;
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      await route.abort('connectionreset');
    } else await route.continue();
  });
  await page.getByRole('button', { name: 'Save to Library' }).press('Enter');
  await expect(page.getByRole('alert')).toContainText('couldn’t confirm');
  await expect(page.getByRole('button', { name: 'Try saving again' })).toBeFocused();
  await expect(page.getByText('Saved', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('save-unknown-phone.png'), fullPage: true });
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'Open Library' })).toBeFocused();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  expect((await (await page.request.get('/api/v1/me/saved-sets')).json()).items).toHaveLength(1);
  await page.unroute('**/api/v1/sets/*/save');

  await page.goto('/library');
  await context.clearCookies();
  await page.reload();
  await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Flibrary$/);
  await expect(page.getByRole('heading', { name: 'Published test set' })).toHaveCount(0);
});

test('Library read failures retain an explicit retry instead of showing an empty library', async ({ page, pilot }) => {
  await register(page, pilot.signupUrl);
  await page.route(savedSetsPath, (route) => route.abort('connectionreset'));
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('saved reviewers couldn’t load');
  await expect(page.getByRole('heading', { name: 'Saved reviewers', exact: true })).toHaveCount(0);
  await page.unroute(savedSetsPath);
  await page.getByRole('button', { name: 'Retry saved reviewers' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Create a deck', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Saved reviewers', exact: true })).toHaveCount(0);
  const createDeck = page.getByRole('link', { name: 'Create a deck', exact: true });
  const emptyActionStyle = await createDeck.getAttribute('class');
  await page.route('**/api/v1/decks', (route) => route.fulfill({ status: 503 }));
  await page.reload();
  const retry = page.getByRole('button', { name: 'Retry decks' });
  await expect(retry).toBeVisible();
  await expect(retry).toHaveClass(/\bneutral-glass-control\b/);
  await expect(createDeck).toHaveAttribute('class', emptyActionStyle!);
  await expect(createDeck).toHaveAttribute('href', '/library/decks/new');
  const panel = page.getByRole('alert').locator('..');
  for (const width of [768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(panel).toHaveCSS('max-width', '480px');
    await expect
      .poll(() =>
        panel.evaluate((element) => {
          const left = Number.parseFloat(getComputedStyle(element).marginLeft);
          const right = Number.parseFloat(getComputedStyle(element).marginRight);
          return { hasGutter: left > 0, centered: Math.abs(left - right) <= 1 };
        }),
      )
      .toEqual({ hasGutter: true, centered: true });
  }
});

test('the collection switch opens Saved by keyboard and keeps its count beside the label', async ({
  page,
  pilot,
}, info) => {
  await page.setViewportSize({ width: 375, height: 667 });
  pilot.addSaveableSet();
  await register(page, pilot.signupUrl);
  const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
  for (const title of ['Biology', 'Chemistry', 'Physics']) {
    expect(
      (
        await page.request.post('/api/v1/decks', {
          data: { title },
          headers: { [csrf.headerName]: csrf.token },
        })
      ).status(),
    ).toBe(201);
  }
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await page.getByRole('link', { name: 'Open Library' }).click();
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  const createDeck = page.getByRole('link', { name: 'Create a deck', exact: true });
  await expect(createDeck).toHaveCSS('width', '48px');
  const shelf = page.getByRole('button', { name: 'Saved 1', exact: true });
  const help = page.getByRole('link', { name: 'Help', exact: true });
  expect(Math.abs(await lowercaseOffsetBelowMiddle(shelf))).toBeLessThanOrEqual(0.5);
  await expect(help).toHaveCount(0);
  await shelf.focus();
  await page.keyboard.press('Enter');
  await expect(shelf).toHaveAttribute('aria-pressed', 'true');
  await expect(shelf).toHaveCSS('border-bottom-width', '0px');
  await expect(shelf).toBeFocused();
  await expect(createDeck).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Open Published test set' })).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(shelf).toHaveAttribute('aria-pressed', 'true');
  await expect(shelf).toHaveCSS('border-bottom-color', 'rgb(24, 100, 171)');
  expect(Math.abs(await lowercaseOffsetBelowMiddle(shelf))).toBeLessThanOrEqual(0.5);
  const [label, count] = await Promise.all([
    shelf.getByText('Saved', { exact: true }).boundingBox(),
    shelf.getByText('1', { exact: true }).boundingBox(),
  ]);
  expect(count!.x).toBeGreaterThanOrEqual(label!.x + label!.width);
  expect(Math.abs(count!.y + count!.height / 2 - (label!.y + label!.height / 2))).toBeLessThan(1);
  await expect(help).toBeVisible();

  for (const [label, width, height, scale] of [
    ['phone', 360, 800, 100],
    ['tablet', 768, 1024, 100],
    ['desktop', 1440, 900, 100],
    ['enlarged', 320, 568, 200],
    ['landscape', 740, 360, 100],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = `${size}%`;
    }, scale);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: info.outputPath(`library-${label}.png`), fullPage: true });
    for (const label of ['Library', 'Wins', 'Account']) {
      const link = page.getByRole('link', { name: label, exact: true });
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(48);
      const colors = await link.evaluate((element) => {
        const style = getComputedStyle(element);
        return { text: style.color, background: style.backgroundColor };
      });
      expect(colors.text).not.toBe(colors.background);
    }
  }
});

test('Saved keeps Search, the stack on phones and the grid from tablets as it grows to two reviewers', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 1366, height: 673 });
  pilot.addSaveableSet();
  pilot.addSaveableSet('secondary');
  await register(page, pilot.signupUrl);
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Open Library' })).toBeVisible();
  await page.goto('/library?shelf=saved');

  const search = page.getByRole('searchbox', { name: 'Search reviewers', exact: true });
  const reviewer = page.getByRole('link', { name: 'Open Published test set', exact: true });
  const inStack = page.locator('.deck-carousel-stage').getByRole('link', { name: 'Open Published test set' });
  const inGrid = page.locator('.collection-grid').getByRole('link', { name: 'Open Published test set' });
  await expect(reviewer).toBeVisible();
  await page.setViewportSize({ width: 390, height: 763 });
  await expect(search).toBeVisible();
  await expect(inStack).toBeVisible();
  for (const viewport of [
    { width: 768, height: 1024 },
    { width: 1366, height: 673 },
  ]) {
    await page.setViewportSize(viewport);
    await expect(search).toBeVisible();
    await expect(inGrid).toBeVisible();
    await expect(page.locator('.deck-carousel-stage')).toHaveCount(0);
  }
  await expectSavedHeadingHoldsOnlyActions(page);
  await search.fill('missing');
  await expect(page.getByText('No saved reviewers match your search.')).toBeVisible();
  await search.clear();

  await page.goto('/sets/second-test-set');
  await page.getByRole('button', { name: 'Save to Library', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Open Library' })).toBeVisible();
  await page.goto('/library?shelf=saved');
  await expect(page.getByRole('link', { name: 'Open Second test reviewer', exact: true })).toBeVisible();
  await expect(search).toBeVisible();
  await expect(page.locator('.collection-grid').getByRole('link')).toHaveCount(2);
});

test('Library lists refresh at 30 seconds or after a browser return', async ({ page, pilot }) => {
  await register(page, pilot.signupUrl);
  const reads: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/v1/decks' || path === '/api/v1/me/saved-sets') reads.push(path);
  });
  const tabs = page.getByRole('navigation', { name: 'Your workspace' });
  const library = tabs.getByRole('link', { name: 'Library' });
  const wins = tabs.getByRole('link', { name: 'Wins' });
  const loadedAt = (await page.evaluate(() => Date.now())) + 1_000;
  await page.clock.setFixedTime(new Date(loadedAt));
  const savedSets = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/v1/me/saved-sets');
  await library.click();
  await (await savedSets).finished();
  await expect(page.getByRole('link', { name: 'Create a deck' })).toBeVisible();
  await wins.click();
  await page.clock.setFixedTime(new Date(loadedAt + 29_999));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await library.click();
  await expect(page.getByRole('link', { name: 'Create a deck' })).toBeVisible();
  expect(reads.sort()).toEqual(['/api/v1/decks', '/api/v1/me/saved-sets']);
  await wins.click();
  await page.clock.setFixedTime(new Date(loadedAt + 30_000));
  const [decksAtExpiry, setsAtExpiry] = await Promise.all([
    page.waitForResponse('**/api/v1/decks'),
    page.waitForResponse((response) => new URL(response.url()).pathname === '/api/v1/me/saved-sets'),
    library.click(),
  ]);
  await Promise.all([decksAtExpiry.finished(), setsAtExpiry.finished()]);
  expect(reads).toHaveLength(4);
  await wins.click();
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
  });
  await library.click();
  await expect.poll(() => reads.filter((path) => path === '/api/v1/decks').length).toBe(3);
  await expect.poll(() => reads.filter((path) => path === '/api/v1/me/saved-sets').length).toBe(3);
});

test('Saved reviewers status starts a new page and preserves search', async ({ page, pilot }) => {
  await register(page, pilot.signupUrl);
  await page.route(savedSetsPath, (route) => {
    const filters = new URL(route.request().url()).searchParams;
    const paused = filters.get('paused') === 'true';
    const later = filters.has('after');
    return route.fulfill({
      json: {
        items: [
          {
            id: paused ? '3' : later ? '2' : '1',
            title: paused ? 'Biology past exam' : later ? 'Biology finals' : 'Biology basics',
            setKey: 'watawat-at-lupang-hinirang',
            cardCount: 5,
            reviewsPaused: paused,
          },
        ],
        nextCursor: paused || later ? null : '1',
        counts: { active: 2, paused: 1 },
      },
    });
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/library?shelf=saved');
  await expect(page.getByRole('searchbox')).toBeHidden();
  await page.getByRole('button', { name: 'Search reviewers on this page', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search reviewers on this page' });
  await expect(search).toBeFocused();
  await search.fill('Biology');
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeHidden();
  await search.blur();
  await expect(page.getByRole('button', { name: 'Search reviewers on this page: Biology' })).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Open Biology finals' })).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await page.getByRole('button', { name: 'Review status: Active' }).press('Enter');
  const paused = page.getByRole('button', { name: 'Paused 1', exact: true });
  const box = (await paused.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  await paused.press('Enter');
  await expect(page.getByRole('link', { name: 'Open Biology past exam' })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Search reviewers' })).toHaveValue('Biology');
  expect(new URL(page.url()).searchParams.has('after')).toBe(false);
  await expect(page.getByRole('button', { name: 'Previous', exact: true })).toHaveCount(0);
});

test('a failed Active shelf keeps the Saved status switch available', async ({ page, pilot }) => {
  await register(page, pilot.signupUrl);
  await page.route(savedSetsPath, (route) => {
    if (new URL(route.request().url()).searchParams.get('paused') !== 'true') {
      return route.fulfill({ status: 503 });
    }
    return route.fulfill({
      json: {
        items: [
          {
            id: '1',
            title: 'Paused reviewer',
            setKey: 'watawat-at-lupang-hinirang',
            cardCount: 5,
            reviewsPaused: true,
          },
        ],
        nextCursor: null,
        counts: { active: 1, paused: 1 },
      },
    });
  });

  await page.goto('/library?shelf=saved&setStatus=paused');
  const pausedReviewer = page.getByRole('link', { name: 'Open Paused reviewer' });
  await expect(pausedReviewer).toBeVisible();
  await page.getByRole('button', { name: 'Review status: Paused' }).click();
  await page.getByRole('button', { name: 'Active 1', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Retry saved reviewers' })).toBeVisible();
  const activeStatus = page.getByRole('button', { name: 'Review status: Active' });
  await expect(activeStatus).toBeFocused();
  await activeStatus.press('Enter');
  await page.getByRole('button', { name: 'Paused', exact: true }).press('Enter');
  await expect(pausedReviewer).toBeVisible();
});

test('Library preserves its page through a preview and offers Previous after a failed read', async ({
  page,
  pilot,
}) => {
  await register(page, pilot.signupUrl);
  let failSecondPage = true;
  const secondSet = {
    id: '2',
    title: 'Totoo Ba Yan?',
    setKey: 'totoo-ba-yan',
    description: 'A saved set.',
    publisherName: 'Revue',
    cardCount: 5,
    retired: false,
    saveAllowed: true,
  };
  await page.route('**/api/v1/me/saved-sets/2', (route) => route.fulfill({ json: secondSet }));
  await page.route(savedSetsPath, async (route) => {
    const secondPage = new URL(route.request().url()).searchParams.has('after');
    if (secondPage && failSecondPage) {
      await route.fulfill({ status: 503 });
      return;
    }
    await route.fulfill({
      json: {
        items: [
          secondPage
            ? secondSet
            : { ...secondSet, id: '1', title: 'Watawat at Lupang Hinirang', setKey: 'watawat-at-lupang-hinirang' },
        ],
        nextCursor: secondPage ? null : '1',
      },
    });
  });
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('alert')).toContainText('saved reviewers couldn’t load');
  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(page.getByRole('link', { name: 'Open Watawat at Lupang Hinirang' })).toBeVisible();

  failSecondPage = false;
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('link', { name: 'Open Totoo Ba Yan?' }).click();
  await page.getByRole('button', { name: 'Reviewer settings' }).click();
  await page.getByRole('link', { name: 'Public preview: Totoo Ba Yan?' }).click();
  await expect(page).toHaveURL(/\/sets\/totoo-ba-yan$/);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Totoo Ba Yan?' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Totoo Ba Yan?' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Library', exact: true }).click();
  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(page.getByRole('link', { name: 'Open Watawat at Lupang Hinirang' })).toBeVisible();
});

test('Saved reviewers keep their place, preview return and blue identity in the stack and desktop grid', async ({
  page,
  pilot,
}) => {
  await register(page, pilot.signupUrl);
  const sets = Array.from({ length: 12 }, (_, index) => ({
    id: String(index + 1),
    title: index === 1 ? 'Totoo Ba Yan?' : `Study set ${index + 1}`,
    setKey: index === 1 ? 'totoo-ba-yan' : 'watawat-at-lupang-hinirang',
    cardCount: 5,
    description: 'Practice cards',
    publisherName: 'Revue',
    saveAllowed: true,
    retired: false,
    savedAt: '2026-11-15T00:00:00Z',
  }));
  await page.route(savedSetsPath, (route) => route.fulfill({ json: { items: sets, nextCursor: null } }));
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/library');
  await page.getByRole('button', { name: 'Next reviewer: Totoo Ba Yan?' }).click();
  const selected = page.getByRole('link', { name: 'Open Totoo Ba Yan?' });
  await expect(selected.locator('.saved-set-icon')).toHaveCSS('color', 'rgb(24, 100, 171)');
  await selected.press('Enter');
  await page.getByRole('button', { name: 'Reviewer settings' }).click();
  await page.getByRole('link', { name: 'Public preview: Totoo Ba Yan?' }).click();
  await expect(page.getByRole('heading', { name: 'Totoo Ba Yan?' })).toBeVisible();
  await expect(page.locator('.set-detail-header .reviewer-glass-icon')).toHaveCSS('color', 'rgb(24, 100, 171)');
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await page.getByRole('link', { name: 'Back to Library', exact: true }).click();
  await expect(selected).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('.collection-grid').getByRole('link')).toHaveCount(12);
  await expect(page.locator('.deck-carousel-stage')).toHaveCount(0);
  const actions = page.getByRole('button', { name: 'Library actions', exact: true });
  const search = page.getByRole('searchbox', { name: 'Search reviewers', exact: true });
  await expect(actions).toBeVisible();
  const [actionsBounds, searchBounds] = await Promise.all([actions.boundingBox(), search.boundingBox()]);
  expect(actionsBounds!.y + actionsBounds!.height).toBeLessThanOrEqual(searchBounds!.y);
  await expectSavedHeadingHoldsOnlyActions(page);
  await expect(selected.locator('.saved-set-icon')).toHaveCSS('color', 'rgb(24, 100, 171)');
  const more = page.getByRole('button', { name: 'More actions for Totoo Ba Yan?', exact: true });
  const tileBounds = (await selected.boundingBox())!;
  const moreBounds = (await more.boundingBox())!;
  await page.mouse.move(tileBounds.x + tileBounds.width / 2, tileBounds.y + tileBounds.height / 2);
  await page.mouse.down();
  await expect.poll(async () => (await selected.boundingBox())!.width / tileBounds.width).toBeCloseTo(0.95, 2);
  const pressedTile = (await selected.boundingBox())!;
  const pressedMore = (await more.boundingBox())!;
  expect(pressedMore.width / moreBounds.width).toBeCloseTo(pressedTile.width / tileBounds.width, 2);
  expect((pressedMore.x - pressedTile.x) / (moreBounds.x - tileBounds.x)).toBeCloseTo(0.95, 2);
  await page.mouse.move(0, 0);
  await page.mouse.up();
  await page.setViewportSize({ width: 390, height: 763 });
  const nextReviewer = page.getByRole('button', { name: 'Next reviewer: Study set 3' });
  const nextCard = page.locator('.deck-carousel-card').filter({ has: nextReviewer });
  await nextReviewer.hover();
  await expect.poll(() => nextCard.evaluate((card) => getComputedStyle(card, '::after').opacity)).toBe('0.08');
  const shade = await nextCard.evaluate((card) => {
    const surface = getComputedStyle(card);
    const overlay = getComputedStyle(card, '::after');
    return {
      height: parseFloat(overlay.height),
      innerHeight: card.clientHeight,
      radius: parseFloat(overlay.borderBottomLeftRadius),
      cardRadius: parseFloat(surface.borderBottomLeftRadius),
      overflow: surface.overflow,
    };
  });
  expect(shade.height).toBeCloseTo(shade.innerHeight, 0);
  expect(shade.cardRadius).toBeGreaterThan(0);
  expect(shade.overflow).toBe('clip');
  expect(shade.radius).toBe(0);
  await page.mouse.down();
  await expect.poll(() => nextCard.evaluate((card) => getComputedStyle(card, '::after').opacity)).toBe('0.1');
  await page.mouse.up();
  const thirdSet = page.getByRole('link', { name: 'Open Study set 3', exact: true });
  await expect(thirdSet).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('.deck-carousel-stage')).toHaveCount(0);
  await expect(page.locator('.collection-grid').getByRole('link', { name: 'Open Study set 3' })).toBeVisible();
});

test('deck and reviewer icons show due counts on tablet tiles and the phone stack', async ({ page, pilot }) => {
  pilot.addSaveableSet();
  await register(page, pilot.signupUrl);
  const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
  for (const title of ['Biology', 'Chemistry']) {
    await page.request.post('/api/v1/decks', { data: { title }, headers: { [csrf.headerName]: csrf.token } });
  }
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Open Library' })).toBeVisible();
  const decks = (await (await page.request.get('/api/v1/decks')).json()).items as { id: string; title: string }[];
  const saved = (await (await page.request.get('/api/v1/me/saved-sets?limit=50&paused=false')).json()).items as {
    id: string;
  }[];
  const biologyId = decks.find((deck) => deck.title === 'Biology')!.id;
  await page.route(
    (url) => url.pathname === '/api/v1/cards/due',
    async (route) => {
      const response = await route.fetch();
      const queue = await response.json();
      queue.topics = [
        { id: `deck-${biologyId}`, title: 'Biology', dueCards: 7 },
        { id: `set-${saved[0].id}`, title: 'Published test set', dueCards: 120 },
      ];
      await route.fulfill({ response, json: queue });
    },
  );

  await page.setViewportSize({ width: 744, height: 1089 });
  await page.goto('/library');
  const biology = page.getByRole('link', { name: 'Open Biology', exact: true });
  const badge = biology.locator('.collection-due-badge');
  await expect(badge).toHaveText('7');
  await expect(biology).toHaveAccessibleDescription(/, 7 due$/);
  await expect(
    page.getByRole('link', { name: 'Open Chemistry', exact: true }).locator('.collection-due-badge'),
  ).toHaveCount(0);
  const [icon, mark] = await Promise.all([biology.locator('.collection-icon').boundingBox(), badge.boundingBox()]);
  expect(mark!.x).toBeGreaterThan(icon!.x + icon!.width / 2);
  expect(mark!.y).toBeLessThan(icon!.y);

  await page.getByRole('button', { name: /^Saved/ }).click();
  const reviewer = page.getByRole('link', { name: 'Open Published test set', exact: true });
  await expect(reviewer.locator('.collection-due-badge')).toHaveText('99+');
  await expect(reviewer).toHaveAccessibleDescription(/, 120 due/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(744);

  await page.setViewportSize({ width: 390, height: 763 });
  await page.getByRole('button', { name: /^My decks/ }).click();
  const front = page.getByRole('link', { name: 'Open Biology', exact: true });
  await expect(front.locator('.collection-due-badge')).toHaveText('7');
  await expect(front).toHaveAccessibleDescription(/, 7 due$/);
  const next = page.getByRole('button', { name: 'Next deck: Chemistry' });
  await expect(next).toBeVisible();
  await expect(page.locator('.deck-carousel-preview-art .collection-due-badge').filter({ visible: true })).toHaveCount(
    0,
  );
  const [stackTitle, stackBadge] = await Promise.all([
    front.locator('.deck-carousel-title').boundingBox(),
    front.locator('.collection-due-badge').boundingBox(),
  ]);
  expect(stackBadge!.x + stackBadge!.width).toBeLessThanOrEqual(stackTitle!.x);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('My decks lists the decks with the most cards due first, then the decks made earliest', async ({
  page,
  pilot,
}) => {
  await register(page, pilot.signupUrl);
  const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
  for (const title of ['Alpha', 'Beta', 'Gamma', 'Delta']) {
    await page.request.post('/api/v1/decks', { data: { title }, headers: { [csrf.headerName]: csrf.token } });
  }
  const decks = (await (await page.request.get('/api/v1/decks')).json()).items as { id: string; title: string }[];
  const idOf = (title: string) => decks.find((deck) => deck.title === title)!.id;
  await page.route(
    (url) => url.pathname === '/api/v1/cards/due',
    async (route) => {
      const response = await route.fetch();
      const queue = await response.json();
      queue.topics = [
        { id: `deck-${idOf('Delta')}`, title: 'Delta', dueCards: 2 },
        { id: `deck-${idOf('Gamma')}`, title: 'Gamma', dueCards: 9 },
        { id: `deck-${idOf('Beta')}`, title: 'Beta', dueCards: 2 },
      ];
      await route.fulfill({ response, json: queue });
    },
  );
  const expected = ['Gamma', 'Beta', 'Delta', 'Alpha'].map(idOf);

  await page.setViewportSize({ width: 744, height: 1089 });
  await page.goto('/library');
  const tiles = page.locator('.collection-grid [data-library-deck]');
  await expect(tiles).toHaveCount(4);
  expect(await tiles.evaluateAll((links) => links.map((link) => (link as HTMLElement).dataset.libraryDeck))).toEqual(
    expected,
  );

  await page.setViewportSize({ width: 390, height: 763 });
  await page.goto('/library');
  await expect(page.getByRole('link', { name: 'Open Gamma', exact: true }).filter({ visible: true })).toBeVisible();
});

test('tabs and buttons move with a small bounce, and only fade with reduced motion', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await register(page, pilot.signupUrl);
  const bar = page.getByRole('navigation', { name: 'Your workspace' });
  const pillMotion = (tab: string) =>
    bar.evaluate((navigation, label) => {
      const link = [...navigation.querySelectorAll('a')].find(({ textContent }) => textContent.trim() === label)!;
      return new Promise<{ name: string; peak: number }>((resolve) => {
        const readPill = () => {
          if (link.getAttribute('aria-current') !== 'page') return void requestAnimationFrame(readPill);
          const pill = document
            .getAnimations()
            .find(({ effect }) => (effect as KeyframeEffect).pseudoElement === '::before' && effect!.getTiming());
          if (!pill) return void requestAnimationFrame(readPill);
          const name = pill instanceof CSSTransition ? pill.transitionProperty : (pill as CSSAnimation).animationName;
          const frames = Array.from({ length: 43 }, (_, frame) => {
            pill.currentTime = frame * 10;
            return new DOMMatrixReadOnly(getComputedStyle(navigation, '::before').transform).m41;
          });
          pill.finish();
          resolve({ name, peak: Math.max(...frames) });
        };
        link.click();
        readPill();
      });
    }, tab);
  const pillOffset = () =>
    bar.evaluate((navigation) => new DOMMatrixReadOnly(getComputedStyle(navigation, '::before').transform).m41);

  await expect.poll(() => bar.evaluate((navigation) => navigation.getAnimations({ subtree: true }).length)).toBe(0);
  await pillMotion('Today');
  const slide = await pillMotion('Browse');
  expect(slide.name).toBe('transform');
  expect(slide.peak).toBeGreaterThan((await pillOffset()) + 1);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [tab, fade] of [
    ['Library', 'tab-fade-2'],
    ['Wins', 'tab-fade-4'],
    ['Account', 'tab-fade-5'],
  ]) {
    const motion = await pillMotion(tab);
    expect(motion.name).toBe(fade);
    expect(motion.peak).toBe(await pillOffset());
  }
  await openAccount(page);
  const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
  await signOut.hover();
  await page.mouse.down();
  await expect(signOut).toHaveCSS('transform', 'none');
  expect(await signOut.evaluate((button) => getComputedStyle(button, '::after').opacity)).toBe('0.1');
  expect(await signOut.evaluate((button) => getComputedStyle(button, '::after').transitionDuration)).toBe('0s');
  await page.mouse.move(0, 0);
  await page.mouse.up();
});
