import { randomUUID } from 'node:crypto';
import type { Page, Request } from '@playwright/test';
import { test, expect, registrationHeaders, PASSWORD } from './fixtures';

const NEW_BUILD = 'ffffffffffffffff';

const PAGE_LEFT_MID_ANSWER = /disposed|closed/i;

async function answerWithBuild(page: Page, build: (request: Request) => string | undefined) {
  await page.route('**/api/**', async (route) => {
    try {
      const response = await route.fetch();
      const server = build(route.request());
      const headers = server ? { ...response.headers(), 'x-revue-build': server } : response.headers();
      await route.fulfill({ response, headers });
    } catch (error) {
      if (!PAGE_LEFT_MID_ANSWER.test(String(error))) throw error;
    }
  });
}

async function signUpWithDeck(page: Page, origin: string) {
  const username = `deck_${randomUUID().slice(0, 16)}`;
  const registration = await page.request.post(`${origin}/api/v1/auth/register`, {
    form: { username, password: PASSWORD },
    headers: await registrationHeaders(page.request, origin),
  });
  await expect(registration).toBeOK();
  const { headerName, token } = await (await page.request.get('/api/v1/auth/csrf')).json();
  const headers = { [headerName]: token, 'X-Revue-Learner': username };
  const deck = await page.request.post('/api/v1/decks', { headers, data: { title: 'Update checks' } });
  const { id }: { id: string } = await deck.json();
  return { id, headers };
}

function countPageLoads(page: Page) {
  const pageLoads: string[] = [];
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      pageLoads.push(new URL(request.url()).pathname);
    }
  });
  return pageLoads;
}

function newBuildAnswer(page: Page) {
  return page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.startsWith('/api/') && response.headers()['x-revue-build'] === NEW_BUILD,
  );
}

function reloadRecord(page: Page) {
  return page.evaluate(() => sessionStorage.getItem('revue.build-reload'));
}

async function leaveAndReturn(page: Page) {
  await page.evaluate(() => {
    let state: DocumentVisibilityState = 'hidden';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    state = 'visible';
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  });
}

test('an open page loads a newer server build when the next page reveals it, once per build', async ({ page }) => {
  let serverBuild: string | undefined;
  await answerWithBuild(page, () => serverBuild);
  const pageLoads = countPageLoads(page);
  const preview = page.getByRole('heading', { name: 'Watawat at Lupang Hinirang', exact: true });
  const tryTrial = page.getByRole('link', { name: 'Try 5 cards', exact: true });
  const firstQuestion = page.getByRole('button', { name: 'Show answer', exact: true });

  await page.goto('/sets/watawat-at-lupang-hinirang');
  await expect(tryTrial).toBeVisible();
  serverBuild = NEW_BUILD;
  await tryTrial.click();
  await expect
    .poll(() => pageLoads)
    .toEqual(['/sets/watawat-at-lupang-hinirang', '/sets/watawat-at-lupang-hinirang/try']);
  await expect(firstQuestion).toBeVisible();

  await page.getByRole('button', { name: 'Exit trial' }).click();
  await expect(preview).toBeVisible();
  await tryTrial.click();
  await expect(firstQuestion).toBeVisible();
  expect(pageLoads).toHaveLength(2);
});

test('a trial the learner started keeps its place when they return to the app after a deploy', async ({ page }) => {
  let serverBuild: string | undefined;
  await answerWithBuild(page, () => serverBuild);
  const pageLoads = countPageLoads(page);
  const showAnswer = page.getByRole('button', { name: 'Show answer', exact: true });
  await page.clock.install();
  await page.goto('/sets/watawat-at-lupang-hinirang/try');
  await showAnswer.click();
  await expect(showAnswer).toHaveCount(0);

  serverBuild = NEW_BUILD;
  const revealed = newBuildAnswer(page);
  await page.clock.fastForward(31_000);
  await leaveAndReturn(page);
  await revealed;

  await expect(showAnswer).toHaveCount(0);
  expect(await reloadRecord(page)).toBeNull();
  expect(pageLoads).toEqual(['/sets/watawat-at-lupang-hinirang/try']);
  await page.getByRole('button', { name: 'Exit trial' }).click();
  await expect
    .poll(() => pageLoads)
    .toEqual(['/sets/watawat-at-lupang-hinirang/try', '/sets/watawat-at-lupang-hinirang']);
});

test('discarding an unsaved card edit after a deploy moves on without a browser leave warning', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { id, headers } = await signUpWithDeck(page, pilot.origin);
  const imported = await page.request.post(`/api/v1/decks/${id}/import`, {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: { cards: [{ question: 'Saved question', answer: 'Saved answer' }] },
  });
  expect(imported.status()).toBe(201);

  let serverBuild: string | undefined;
  await answerWithBuild(page, () => serverBuild);
  const pageLoads = countPageLoads(page);
  const leaveWarnings: string[] = [];
  page.on('dialog', async (dialog) => {
    leaveWarnings.push(dialog.type());
    await dialog.dismiss();
  });
  await page.clock.install();
  await page.goto(`/library/decks/${id}`);
  await page
    .locator('[data-card-row]')
    .filter({ has: page.getByText('Saved question', { exact: true }) })
    .click();
  await page.getByRole('button', { name: 'Edit card', exact: true }).click();
  await page.getByLabel('Answer', { exact: true }).fill('Changed answer');

  serverBuild = NEW_BUILD;
  const revealed = newBuildAnswer(page);
  await page.clock.fastForward(31_000);
  await leaveAndReturn(page);
  await revealed;
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Discard your changes?' })
    .getByRole('button', { name: 'Discard changes', exact: true })
    .click();

  await expect(page).toHaveURL(/\/today$/);
  expect(await reloadRecord(page)).toBeNull();
  expect(leaveWarnings).toEqual([]);
  expect(pageLoads).toEqual([`/library/decks/${id}`]);
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await expect.poll(() => pageLoads).toEqual([`/library/decks/${id}`, '/library']);
  expect(leaveWarnings).toEqual([]);
});

test('a deploy reload right after a paste import still shows how many cards were imported', async ({ page, pilot }) => {
  const { id } = await signUpWithDeck(page, pilot.origin);
  let serverBuild: string | undefined;
  await answerWithBuild(page, () => serverBuild);
  const pageLoads = countPageLoads(page);
  await page.goto(`/library/decks/${id}/paste`);
  await page.getByLabel('Questions and answers').fill('What is a strait?\nA narrow channel of water.');
  await page.getByRole('button', { name: /^Preview / }).click();
  await expect(page.getByRole('heading', { name: 'Preview cards', level: 1 })).toBeFocused();

  serverBuild = NEW_BUILD;
  await page.getByRole('button', { name: 'Import 1 card', exact: true }).click();

  await expect.poll(() => pageLoads).toEqual([`/library/decks/${id}/paste`, `/library/decks/${id}`]);
  await expect(page.getByText('1 card imported.', { exact: true })).toBeVisible();
});

test('the deck page an import leads to keeps its notice when its own reads reveal a deploy', async ({
  page,
  pilot,
}) => {
  const { id } = await signUpWithDeck(page, pilot.origin);
  let importAnswered = false;
  await answerWithBuild(page, (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/import')) {
      importAnswered = true;
      return undefined;
    }
    return importAnswered ? NEW_BUILD : undefined;
  });
  const pageLoads = countPageLoads(page);
  await page.goto(`/library/decks/${id}/paste`);
  await page.getByLabel('Questions and answers').fill('What is a strait?\nA narrow channel of water.');
  await page.getByRole('button', { name: /^Preview / }).click();
  await expect(page.getByRole('heading', { name: 'Preview cards', level: 1 })).toBeFocused();

  const revealed = newBuildAnswer(page);
  await page.getByRole('button', { name: 'Import 1 card', exact: true }).click();
  await revealed;

  await expect(page.getByText('1 card imported.', { exact: true })).toBeVisible();
  expect(pageLoads).toEqual([`/library/decks/${id}/paste`]);
});

test('API answers, refusals included, name the build of the page the server sends', async ({ page }) => {
  await page.goto('/sets/watawat-at-lupang-hinirang');
  const pageBuild = await page.locator('meta[name="revue-build"]').getAttribute('content');
  expect(pageBuild).toMatch(/^[0-9a-f]{16}$/);

  const refusal = await page.request.get('/api/v1/me');
  expect(refusal.status()).toBe(401);
  expect(refusal.headers()['x-revue-build']).toBe(pageBuild);
  expect((await page.request.get('/today')).headers()['x-revue-build']).toBeUndefined();
});
