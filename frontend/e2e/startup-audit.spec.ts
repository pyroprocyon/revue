import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import type { Browser, BrowserContext, Request } from '@playwright/test';
import { historyCards, historySet } from '../src/test/fixtures';
import { expect, test, openSignup } from './fixtures';

const profile = {
  viewport: { width: 375, height: 667 },
  latencyMs: 400,
  downloadBytesPerSecond: 50 * 1024,
  uploadBytesPerSecond: 50 * 1024,
  cpuSlowdown: 4,
  samplesPerRoute: 3,
};

type Storage = Awaited<ReturnType<BrowserContext['storageState']>>;
type Route = {
  name: string;
  path: string;
  readySelector: string;
  settledSelector?: string;
  storage?: Storage;
};

const homeRoute: Route = {
  name: 'Home',
  path: '/',
  readySelector: 'main h1',
  settledSelector: 'nav[aria-label="Account"] a[href="/join"], .landing-menu:has(a[href="/join"]) > button',
};
const reviewerPreviewRoute: Route = {
  name: 'Reviewer preview',
  path: '/sets/watawat-at-lupang-hinirang',
  readySelector: '.set-detail-question',
};
const saveablePreviewRoute: Route = {
  name: 'Saveable reviewer preview',
  path: '/sets/published-test-set',
  readySelector: '.set-detail-header h1',
  settledSelector: '.set-detail-study a[href^="/sign-in?returnTo="]',
};
const reviewCardHeading = '[data-card-frame] .review-front h2';

test('startup audit waits for Home account actions after the heading is ready', async ({ page }) => {
  await page.setViewportSize(profile.viewport);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/auth/session', async (route) => {
    await pending;
    await route.fulfill({ json: { signedIn: false } });
  });
  await page.addInitScript(observeStartup, homeRoute);
  try {
    await page.goto(homeRoute.path);
    await page.waitForFunction(() => performance.getEntriesByName('startup-ready').length > 0);
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeHidden();
    expect(await page.evaluate(() => performance.getEntriesByName('startup-settled').length)).toBe(0);
    release();
    await page.waitForFunction(() => performance.getEntriesByName('startup-settled').length > 0);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Create account' })).toBeVisible();
  } finally {
    release();
  }
});

test('startup audit measures standalone loading feedback during review sign-in checks', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/me', async (route) => {
    await pending;
    await route.fulfill({ json: { username: 'startup_learner' } });
  });
  await page.route('**/api/v1/cards/due*', (route) =>
    route.fulfill({
      json: {
        totalCards: 1,
        availableCards: 1,
        dueCards: 1,
        newCards: 0,
        nextReviewDate: null,
        cards: [
          {
            ...historyCards.cards[0],
            id: '1',
            memoryHook: null,
            setTitle: historyCards.setTitle,
            publisherName: historyCards.publisherName,
            contentVersion: 1,
            version: 1,
          },
        ],
      },
    }),
  );
  await page.addInitScript(observeStartup, { readySelector: reviewCardHeading });
  try {
    await page.goto('/review/deck-1');
    await expect(page.getByText('Loading your account…')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Browse reviewers' })).toBeVisible();
    await expect(page.locator(reviewCardHeading)).toHaveCount(0);
    await page.waitForFunction(() => performance.getEntriesByName('startup-placeholder-on').length > 0);
    release();
    await page.waitForFunction(() => performance.getEntriesByName('startup-settled').length > 0);
    const visibleMs = await page.evaluate(() => {
      const start = performance.getEntriesByName('startup-placeholder-on')[0].startTime;
      const end = performance.getEntriesByName('startup-placeholder-off')[0].startTime;
      return end - start;
    });
    expect(visibleMs).toBeGreaterThan(0);
  } finally {
    release();
  }
});

test('Library startup stays unsettled until the saved reviewers finish loading', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'startup_learner' } }));
  await page.route('**/api/v1/decks', (route) =>
    route.fulfill({ json: { items: [{ id: '7', title: 'Biology notes', cardCount: 1, archived: false }] } }),
  );
  await page.route('**/api/v1/me/saved-sets?*', async (route) => {
    await pending;
    await route.fulfill({ json: { items: [], nextCursor: null } });
  });
  await page.addInitScript(observeStartup, { readySelector: '.library-collections [href="/library/decks/7"]' });
  try {
    await page.goto('/library');
    await page.waitForFunction(() => performance.getEntriesByName('startup-ready').length > 0);
    await expect(page.getByRole('link', { name: 'Open Biology notes' })).toBeVisible();
    await expect(page.getByText('Loading saved reviewers…')).toBeVisible();
    expect(await page.evaluate(() => performance.getEntriesByName('startup-settled').length)).toBe(0);
    await page.waitForFunction(() => performance.getEntriesByName('startup-placeholder-on').length > 0);
    release();
    await page.waitForFunction(() => performance.getEntriesByName('startup-settled').length > 0);
    await expect(page.getByText('Loading saved reviewers…')).toBeHidden();
  } finally {
    release();
  }
});

function holdResponse() {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { pending, release };
}

test('cold Library verifies the session while the app bundle downloads', async ({ page }) => {
  const app = holdResponse();
  await page.addInitScript(() => localStorage.setItem('revue.signed-in-hint', 'true'));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'startup_learner' } }));
  await page.route('**/assets/index-*.js', async (route) => {
    await app.pending;
    await route.continue();
  });
  try {
    const [profile] = await Promise.all([
      page.waitForResponse('**/api/v1/me', { timeout: 5000 }),
      page.goto('/library', { waitUntil: 'commit' }),
    ]);
    expect(profile.ok()).toBe(true);
  } finally {
    app.release();
  }
});

test('cold Library starts its shelf reads and page code while the app bundle downloads', async ({ page }) => {
  const app = holdResponse();
  const shelfReads: string[] = [];
  await page.addInitScript(() => localStorage.setItem('revue.signed-in-hint', 'true'));
  await page.route('**/assets/index-*.js', async (route) => {
    await app.pending;
    await route.continue();
  });
  const learner = { 'X-Revue-Learner': 'startup_learner' };
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'startup_learner' } }));
  await page.route('**/api/v1/decks', (route) => {
    shelfReads.push(`decks for ${route.request().headers()['x-revue-learner']}`);
    return route.fulfill({
      headers: learner,
      json: { items: [{ id: '7', title: 'Biology notes', cardCount: 1, archived: false }] },
    });
  });
  await page.route('**/api/v1/me/saved-sets?*', (route) => {
    const { search } = new URL(route.request().url());
    shelfReads.push(`saved ${search} for ${route.request().headers()['x-revue-learner']}`);
    return route.fulfill({ headers: learner, json: { items: [], nextCursor: null } });
  });
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      headers: learner,
      json: { totalCards: 1, availableCards: 0, dueCards: 0, newCards: 0, cards: [] },
    }),
  );
  try {
    await page.goto('/library', { waitUntil: 'commit' });
    await expect.poll(() => shelfReads.length).toBe(2);
    await expect(page.locator('link[rel="modulepreload"][href*="/LibraryPage-"]')).not.toHaveCount(0);
  } finally {
    app.release();
  }
  await expect(page.getByRole('link', { name: 'Open Biology notes' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(shelfReads.toSorted()).toEqual(['decks for undefined', 'saved ?limit=50&paused=false for undefined']);
});

test('a rejected startup saved shelf read rechecks the signed-in learner', async ({ page }) => {
  const app = holdResponse();
  const shelfLearners: (string | undefined)[] = [];
  let profileReads = 0;
  await page.addInitScript(() => localStorage.setItem('revue.signed-in-hint', 'true'));
  await page.route('**/assets/index-*.js', async (route) => {
    await app.pending;
    await route.continue();
  });
  await page.route('**/api/v1/me', (route) =>
    route.fulfill({ json: { username: ++profileReads === 1 ? 'previous_learner' : 'current_learner' } }),
  );
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me/saved-sets?*', (route) => {
    const learner = route.request().headers()['x-revue-learner'];
    shelfLearners.push(learner);
    if (learner === 'previous_learner') return route.fulfill({ status: 403 });
    return route.fulfill({
      headers: { 'X-Revue-Learner': 'current_learner' },
      json: {
        items: [
          {
            ...historySet,
            id: '1',
            title: learner === 'current_learner' ? 'Current learner reviewer' : 'Unbound reviewer',
            retired: false,
            saveAllowed: true,
            savedAt: '2026-01-01T00:00:00Z',
          },
        ],
        nextCursor: null,
      },
    });
  });
  try {
    const [profile] = await Promise.all([
      page.waitForResponse('**/api/v1/me', { timeout: 5000 }),
      page.goto('/library?shelf=saved&after=qa-cursor', { waitUntil: 'commit' }),
    ]);
    expect(profile.ok()).toBe(true);
    app.release();
    await expect(page.getByRole('link', { name: 'Open Current learner reviewer' })).toBeVisible();
    await expect(page.getByText('Unbound reviewer', { exact: true })).toHaveCount(0);
    expect(shelfLearners).toEqual([undefined, 'previous_learner', 'current_learner']);
    expect(profileReads).toBe(2);
  } finally {
    app.release();
  }
});

test('cold reviewer preview reads its trial cards and the session while the app bundle downloads', async ({ page }) => {
  const app = holdResponse();
  const reads: string[] = [];
  await page.route('**/assets/index-*.js', async (route) => {
    await app.pending;
    await route.continue();
  });
  await page.route('**/api/v1/auth/session', (route) => {
    reads.push('session');
    return route.fulfill({ json: { signedIn: false } });
  });
  await page.route(`**/api/v1/public-sets/${historySet.setKey}/demo-cards`, (route) => {
    reads.push(`cards as ${route.request().headers().accept}`);
    return route.fulfill({ json: historyCards });
  });
  await page.addInitScript(observeStartup, reviewerPreviewRoute);
  try {
    await page.goto(reviewerPreviewRoute.path, { waitUntil: 'commit' });
    await expect.poll(() => reads.toSorted()).toEqual(['cards as application/json', 'session']);
  } finally {
    app.release();
  }
  await expect(page.getByRole('link', { name: 'Try 5 cards', exact: true })).toBeVisible();
  await page.waitForFunction(() => performance.getEntriesByName('startup-settled').length > 0);
  await page.waitForLoadState('networkidle');
  expect(reads.toSorted()).toEqual(['cards as application/json', 'session']);
});

test('cold Trial reads its cards and the session while the app bundle downloads', async ({ page }) => {
  const app = holdResponse();
  const reads: string[] = [];
  await page.route('**/assets/index-*.js', async (route) => {
    await app.pending;
    await route.continue();
  });
  await page.route('**/api/v1/auth/session', (route) => {
    reads.push('session');
    return route.fulfill({ json: { signedIn: false } });
  });
  await page.route(`**/api/v1/public-sets/${historySet.setKey}/demo-cards`, (route) => {
    reads.push(`cards as ${route.request().headers().accept}`);
    return route.fulfill({ json: historyCards });
  });
  try {
    await page.goto(`/sets/${historySet.setKey}/try`, { waitUntil: 'commit' });
    await expect.poll(() => reads.toSorted()).toEqual(['cards as application/json', 'session']);
  } finally {
    app.release();
  }
  await expect(page.locator(reviewCardHeading)).toHaveText(historyCards.cards[0].question);
  await page.waitForLoadState('networkidle');
  expect(reads.toSorted()).toEqual(['cards as application/json', 'session']);
});

test('a public startup session answer is checked again after another tab changes the session', async ({ page }) => {
  const app = holdResponse();
  let sessionReads = 0;
  await page.route('**/assets/index-*.js', async (route) => {
    await app.pending;
    await route.continue();
  });
  await page.route('**/api/v1/auth/session', (route) => {
    sessionReads++;
    return route.fulfill({ json: { signedIn: false } });
  });
  try {
    await page.goto('/help', { waitUntil: 'commit' });
    await expect.poll(() => sessionReads).toBe(1);
    await page.evaluate(() => localStorage.setItem('revue.session-revision', 'changed-in-another-tab'));
  } finally {
    app.release();
  }
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect.poll(() => sessionReads).toBe(2);
});

test('cold Home preloads its page and announces a slow public route', async ({ page }) => {
  const code = holdResponse();
  await page.route('**/assets/PublicRoutes-*.js', async (route) => {
    await code.pending;
    await route.continue();
  });
  try {
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.getByRole('status').filter({ hasText: 'Loading…' })).toBeVisible();
    await expect(page.locator('link[rel="modulepreload"][href*="/LandingPage-"]')).not.toHaveCount(0);
  } finally {
    code.release();
  }
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

for (const route of [
  {
    path: '/today',
    chunk: 'TodayOverview',
    readySelector: 'main h2',
    dataRequest: '**/api/v1/cards/due*',
    data: { totalCards: 0, availableCards: 0, dueCards: 0, newCards: 0, nextReviewDate: null, cards: [] },
  },
  {
    path: '/library',
    chunk: 'LibraryPage',
    readySelector: '.library-collections [href="/library/decks/7"]',
    dataRequest: '**/api/v1/decks',
    data: { items: [{ id: '7', title: 'Biology notes', cardCount: 1, archived: false }] },
  },
]) {
  test(`the ${route.path} placeholder stays visible through the code and data handoff`, async ({ page }) => {
    const code = holdResponse();
    const data = holdResponse();
    const today = route.path === '/today';
    const chunk = `**/assets/${route.chunk}-*.js`;
    await page.route('**/api/v1/me', (request) => request.fulfill({ json: { username: 'startup_learner' } }));
    await page.route(chunk, async (request) => {
      await code.pending;
      await request.continue();
    });
    if (!today) {
      await page.route('**/api/v1/me/saved-sets?*', (request) =>
        request.fulfill({ json: { items: [], nextCursor: null } }),
      );
    }
    await page.route(route.dataRequest, async (request) => {
      await data.pending;
      await request.fulfill({ json: route.data });
    });
    await page.addInitScript(observeStartup, route);
    try {
      await page.goto(route.path, { waitUntil: 'commit' });
      await page.waitForFunction(() => performance.getEntriesByName('startup-placeholder-on').length > 0);
      const firstResponse = page.waitForResponse(today ? route.dataRequest : chunk);
      (today ? data : code).release();
      expect((await firstResponse).ok()).toBe(true);
      await expect(
        page.waitForFunction(() => performance.getEntriesByName('startup-placeholder-off').length > 0, undefined, {
          timeout: 750,
        }),
      ).rejects.toThrow(/Timeout 750ms exceeded/);
      (today ? code : data).release();
      await page.waitForFunction(() => performance.getEntriesByName('startup-settled').length > 0);
      expect(await page.evaluate(() => performance.getEntriesByName('startup-placeholder-off').length)).toBe(1);
    } finally {
      code.release();
      data.release();
    }
  });
}

test('a saved reviewer keeps its loading feedback through details, browser code and cards', async ({ page }) => {
  const detail = holdResponse();
  const code = holdResponse();
  const cards = holdResponse();
  const detailRequest = '**/api/v1/me/saved-sets/1';
  const cardsRequest = '**/api/v1/me/saved-sets/1/cards';
  await page.route('**/assets/LibraryPage-*.js', (route) => route.abort());
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'startup_learner' } }));
  await page.route(detailRequest, async (route) => {
    await detail.pending;
    await route.fulfill({
      json: { ...historySet, id: '1', retired: false, saveAllowed: true, savedAt: '2026-11-15T00:00:00Z' },
    });
  });
  await page.route('**/assets/SavedSetBrowser-*.js', async (route) => {
    await code.pending;
    await route.continue();
  });
  await page.route(cardsRequest, async (route) => {
    await cards.pending;
    await route.fulfill({
      json: {
        deck: { id: '1', title: historySet.title, cardCount: 5, archived: false },
        progress: { dueCards: 0, newCards: 5, nextReviewDate: null },
        items: [{ id: '7', question: 'Who led the defense?', answer: 'Lapulapu', version: 1, contentVersion: 1 }],
        dueCardIds: [],
        nextCursor: null,
      },
    });
  });
  await page.addInitScript(observeStartup, { readySelector: '#saved-set-title' });
  try {
    const cardsStarted = page.waitForRequest(cardsRequest);
    await page.goto('/library?shelf=saved&set=1', { waitUntil: 'commit' });
    await cardsStarted;
    await expect(page.getByText('Loading the saved reviewer…')).toBeVisible();
    await page.waitForFunction(() => performance.getEntriesByName('startup-placeholder-on').length > 0);
    const detailLoaded = page.waitForResponse(detailRequest);
    detail.release();
    expect((await detailLoaded).ok()).toBe(true);
    await expect(
      page.waitForFunction(() => performance.getEntriesByName('startup-placeholder-off').length > 0, undefined, {
        timeout: 750,
      }),
    ).rejects.toThrow(/Timeout 750ms exceeded/);

    code.release();
    await expect(page.getByRole('heading', { name: historySet.title, exact: true })).toBeVisible();
    await expect(page.getByText('Loading cards…', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => performance.getEntriesByName('startup-settled').length)).toBe(0);
    cards.release();
    await page.waitForFunction(() => performance.getEntriesByName('startup-settled').length > 0);
    expect(await page.evaluate(() => performance.getEntriesByName('startup-placeholder-off').length)).toBe(1);
  } finally {
    detail.release();
    code.release();
    cards.release();
  }
});

for (const scenario of ['deck', 'saved reviewer', 'deck after session change'] as const) {
  test(`cold ${scenario} reads cards while the app bundle downloads`, async ({ page }) => {
    const code = holdResponse();
    const saved = scenario === 'saved reviewer';
    const changesLearner = scenario === 'deck after session change';
    const path = saved ? '/library?shelf=saved&set=1' : '/library/decks/1';
    const cards = saved ? '/api/v1/me/saved-sets/1/cards' : '/api/v1/decks/1/cards';
    const question = 'Which question was loaded first?';
    const previousQuestion = 'Which question belonged to the previous account?';
    let profileReads = 0;
    let cardReads = 0;
    await page.addInitScript(() => localStorage.setItem('revue.signed-in-hint', 'true'));
    await page.route('**/assets/vendor-*.js', async (route) => {
      await code.pending;
      await route.continue();
    });
    await page.route('**/api/v1/me', (route) => {
      profileReads += 1;
      const username = changesLearner && profileReads > 1 ? 'current_learner' : 'startup_learner';
      return route.fulfill({ json: { username } });
    });
    const echo = (request: Request) => ({
      'X-Revue-Learner': request.headers()['x-revue-learner'] ?? 'startup_learner',
    });
    await page.route('**/api/v1/me/saved-sets/1', (route) =>
      route.fulfill({
        headers: echo(route.request()),
        json: { ...historySet, id: '1', retired: false, saveAllowed: true },
      }),
    );
    await page.route(`**${cards}`, (route) => {
      cardReads += 1;
      const cardQuestion = changesLearner && cardReads === 1 ? previousQuestion : question;
      return route.fulfill({
        headers: echo(route.request()),
        json: {
          deck: { id: '1', title: 'Startup practice', cardCount: 1, archived: false },
          progress: { dueCards: 0, newCards: 1, nextReviewDate: null },
          items: [{ id: '1', question: cardQuestion, answer: 'A startup test answer.', version: 1, contentVersion: 1 }],
          dueCardIds: [],
          nextCursor: null,
        },
      });
    });
    try {
      const earlyRead = page.waitForResponse(`**${cards}`, { timeout: 5_000 });
      await page.goto(path, { waitUntil: 'commit' });
      const response = await earlyRead;
      expect(response.request().headers()['x-revue-learner']).toBeUndefined();
      if (changesLearner) {
        await page.evaluate(() => localStorage.setItem('revue.session-revision', 'updated-session'));
      }
      code.release();
      await expect(page.getByText(question, { exact: true }).first()).toBeVisible();
      await expect(page.getByText(previousQuestion, { exact: true })).toHaveCount(0);
      expect(profileReads).toBe(changesLearner ? 2 : 1);
      expect(cardReads).toBe(changesLearner ? 2 : 1);
    } finally {
      code.release();
    }
  });
}

for (const saved of [false, true]) {
  test(`a rejected startup ${saved ? 'saved reviewer' : 'deck'} read rechecks the signed-in learner`, async ({
    page,
  }) => {
    const collection = saved ? '/api/v1/me/saved-sets/1' : '/api/v1/decks/1';
    const path = saved ? '/library?shelf=saved&set=1' : '/library/decks/1';
    const question = 'Which question belongs to the current learner?';
    const unboundQuestion = 'This question came from an unbound read.';
    const cardLearners: (string | undefined)[] = [];
    const detailLearners: (string | undefined)[] = [];
    let profileReads = 0;
    await page.addInitScript(() => localStorage.setItem('revue.signed-in-hint', 'true'));
    await page.route('**/api/v1/me', (route) =>
      route.fulfill({ json: { username: ++profileReads === 1 ? 'previous_learner' : 'current_learner' } }),
    );
    await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
    const signedIn = { 'X-Revue-Learner': 'current_learner' };
    await page.route(`**${collection}`, (route) => {
      detailLearners.push(route.request().headers()['x-revue-learner']);
      return route.fulfill({ headers: signedIn, json: { ...historySet, id: '1', retired: false, saveAllowed: true } });
    });
    await page.route(`**${collection}/cards`, (route) => {
      const learner = route.request().headers()['x-revue-learner'];
      cardLearners.push(learner);
      if (learner === 'previous_learner') return route.fulfill({ status: 403 });
      return route.fulfill({
        headers: signedIn,
        json: {
          deck: { id: '1', title: 'Startup practice', cardCount: 1, archived: false },
          progress: { dueCards: 0, newCards: 1, nextReviewDate: null },
          items: [
            {
              id: '1',
              question: learner === 'current_learner' ? question : unboundQuestion,
              answer: 'A startup test answer.',
              version: 1,
              contentVersion: 1,
            },
          ],
          dueCardIds: [],
          nextCursor: null,
        },
      });
    });
    await page.goto(path);
    await expect(page.getByText(question, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(unboundQuestion, { exact: true })).toHaveCount(0);
    expect(cardLearners).toEqual([undefined, 'previous_learner', 'current_learner']);
    if (saved) expect(detailLearners).toEqual([undefined, 'previous_learner', 'current_learner']);
  });
}

test('reviewer preview stays unsettled until trial availability is known', async ({ page }) => {
  const availability = holdResponse();
  await page.route('**/api/v1/public-sets/watawat-at-lupang-hinirang/demo-cards', async (route) => {
    await availability.pending;
    await route.fulfill({ status: 404 });
  });
  await page.addInitScript(observeStartup, reviewerPreviewRoute);
  try {
    await page.goto(reviewerPreviewRoute.path);
    const tryTrial = page.getByRole('link', { name: 'Try 5 cards', exact: true });
    await expect(tryTrial).toBeVisible();
    await page.waitForFunction(() => performance.getEntriesByName('startup-ready').length > 0);
    expect(await page.evaluate(() => performance.getEntriesByName('startup-settled').length)).toBe(0);
    availability.release();
    await expect(page.getByText('This trial is unavailable right now.', { exact: true })).toBeVisible();
    await expect(tryTrial).toHaveCount(0);
    await page.waitForFunction(() => performance.getEntriesByName('startup-settled').length > 0);
  } finally {
    availability.release();
  }
});

test('saveable reviewer startup waits for a usable save action after a failed membership read', async ({
  page,
  pilot,
}) => {
  pilot.addSaveableSet();
  await page.route('**/api/v1/sets/*/save', (route) => route.fulfill({ status: 500 }), { times: 1 });
  await page.addInitScript(observeStartup, saveablePreviewRoute);
  await page.goto(saveablePreviewRoute.path);
  await page.waitForFunction(() => performance.getEntriesByName('startup-ready').length > 0);
  await expect(page.getByText('Saved status couldn’t load.')).toBeVisible();
  expect(await page.evaluate(() => performance.getEntriesByName('startup-settled').length)).toBe(0);
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByRole('link', { name: 'Sign in to save' })).toBeVisible();
  await page.waitForFunction(() => performance.getEntriesByName('startup-settled').length > 0);
});

test('reports cold mobile startup on simulated 3G', async ({ browser, pilot }, info) => {
  test.setTimeout(480_000);
  const learner = await seedLearner(browser, pilot.origin);
  pilot.addSaveableSet();
  const selectedRoutes = process.env.REVUE_STARTUP_ROUTES?.split(',');
  const reviewer =
    !selectedRoutes || selectedRoutes.includes('Saved reviewer')
      ? await seedSavedReviewer(browser, pilot.origin)
      : undefined;
  const routes: Route[] = [
    homeRoute,
    reviewerPreviewRoute,
    saveablePreviewRoute,
    {
      name: 'Trial',
      path: '/sets/watawat-at-lupang-hinirang/try',
      readySelector: reviewCardHeading,
    },
    {
      name: 'Sign in',
      path: '/sign-in',
      readySelector: 'main input[type="password"]',
      settledSelector: '#account-form button[type="submit"]:enabled',
    },
    {
      name: 'Today',
      path: '/today',
      storage: learner.storage,
      readySelector: 'main h2',
    },
    {
      name: 'Library',
      path: '/library',
      storage: learner.storage,
      readySelector: `.library-collections [href="${learner.deck}"]`,
    },
    {
      name: 'Deck',
      path: learner.deck,
      storage: learner.storage,
      readySelector: `main [href="${learner.review}"]`,
    },
    {
      name: 'Review',
      path: learner.review,
      storage: learner.storage,
      readySelector: reviewCardHeading,
    },
  ];
  if (reviewer) {
    routes.push({
      name: 'Saved reviewer',
      path: reviewer.path,
      storage: reviewer.storage,
      readySelector: '.deck-card-list [data-card-row]',
    });
  }

  const results = [];
  const measuredRoutes = routes.filter(({ name }) => !selectedRoutes || selectedRoutes.includes(name));
  if (selectedRoutes && measuredRoutes.length !== new Set(selectedRoutes).size) {
    throw new Error('REVUE_STARTUP_ROUTES contains an unknown route');
  }
  for (const route of measuredRoutes) {
    const samples = await test.step(route.name, async () => {
      const runs = [];
      for (let run = 0; run < profile.samplesPerRoute; run++) {
        runs.push(await measureRoute(browser, pilot.origin, route));
      }
      return runs;
    });
    results.push({
      name: route.name,
      path: route.path,
      signedIn: Boolean(route.storage),
      median: {
        firstPaintMs: median(samples.map((sample) => sample.firstPaintMs)),
        largestPaintMs: median(samples.map((sample) => sample.largestPaintMs)),
        readyMs: median(samples.map((sample) => sample.readyMs)),
        settledMs: median(samples.map((sample) => sample.settledMs)),
        placeholderMs: median(samples.map((sample) => sample.placeholderMs)),
        layoutShiftTotal: median(samples.map((sample) => sample.layoutShiftTotal)),
        javascriptBytes: median(samples.map((sample) => sample.javascriptBytes)),
        styleBytes: median(samples.map((sample) => sample.styleBytes)),
        fontBytes: median(samples.map((sample) => sample.fontBytes)),
        profileRequests: median(samples.map((sample) => sample.profileRequests)),
        publicSessionRequests: median(samples.map((sample) => sample.publicSessionRequests)),
        studyQueueRequests: median(samples.map((sample) => sample.studyQueueRequests)),
      },
      samples,
    });
  }
  const destination = process.env.REVUE_STARTUP_REPORT_DIR;
  const report = destination ? resolve(destination, 'startup-3g.json') : info.outputPath('startup-3g.json');
  const reportDirectory = dirname(report);
  const temporaryReport = join(reportDirectory, `.startup-3g-${randomUUID()}.tmp`);
  await mkdir(reportDirectory, { recursive: true });
  try {
    await writeFile(
      temporaryReport,
      JSON.stringify({ browser: browser.version(), profile, routes: results }, null, 2) + '\n',
    );
    await rename(temporaryReport, report);
  } finally {
    await rm(temporaryReport, { force: true });
  }
  await info.attach('startup-3g', { path: report, contentType: 'application/json' });
  console.table(results.map(({ name, median }) => ({ route: name, ...median })));
  console.log(`3G report saved to ${report}`);
});

async function seedLearner(browser: Browser, origin: string) {
  const context = await browser.newContext({ viewport: profile.viewport });
  try {
    const page = await context.newPage();
    const password = randomUUID();
    await openSignup(page, `${origin}/register`);
    await page.getByLabel('Username', { exact: true }).fill(`perf_${randomUUID().slice(0, 12)}`);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByLabel('Confirm password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.getByRole('link', { name: 'Create a deck', exact: true }).click();
    await page.getByLabel('Name', { exact: true }).fill('Biology notes');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await page.getByLabel('Question', { exact: true }).fill('What is osmosis?');
    await page.getByLabel('Answer', { exact: true }).fill('Water crossing a membrane.');
    await page.getByRole('button', { name: 'Save card', exact: true }).click();
    const editor = page.getByRole('dialog', { name: 'New card' });
    await editor.getByRole('button', { name: 'Close new card editor', exact: true }).click();
    const review = await page.getByRole('link', { name: 'Start review', exact: true }).getAttribute('href');
    if (!review) throw new Error('Seeded deck is missing its review link');
    return { deck: new URL(page.url()).pathname, review, storage: await context.storageState() };
  } finally {
    await context.close();
  }
}

async function seedSavedReviewer(browser: Browser, origin: string) {
  const context = await browser.newContext({ viewport: profile.viewport });
  try {
    const page = await context.newPage();
    const password = randomUUID();
    await openSignup(page, `${origin}/register`);
    await page.getByLabel('Username', { exact: true }).fill(`perf_saved_${randomUUID().slice(0, 10)}`);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByLabel('Confirm password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await page.waitForURL((url) => url.pathname !== '/register');
    await page.goto(`${origin}/sets/published-test-set`);
    await page.getByRole('button', { name: 'Save to Library', exact: true }).click();
    const path = await page.getByRole('link', { name: 'Open Library', exact: true }).getAttribute('href');
    if (!path) throw new Error('Seeded reviewer is missing its Library link');
    return { path, storage: await context.storageState() };
  } finally {
    await context.close();
  }
}

async function measureRoute(browser: Browser, origin: string, route: Route) {
  const context = await browser.newContext({
    viewport: profile.viewport,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
    storageState: route.storage,
  });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: profile.latencyMs,
      downloadThroughput: profile.downloadBytesPerSecond,
      uploadThroughput: profile.uploadBytesPerSecond,
      connectionType: 'cellular3g',
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpuSlowdown });

    const assets = new Map<string, string>();
    const transfers: { path: string; bytes: number }[] = [];
    let profileRequests = 0;
    let publicSessionRequests = 0;
    let studyQueueRequests = 0;
    cdp.on('Network.requestWillBeSent', ({ requestId, request }) => {
      const url = new URL(request.url);
      if (url.origin !== origin) return;
      if (/\.(js|css|woff2)$/.test(url.pathname)) assets.set(requestId, url.pathname);
      if (url.pathname === '/api/v1/me') profileRequests++;
      if (url.pathname === '/api/v1/auth/session') publicSessionRequests++;
      if (url.pathname === '/api/v1/cards/due') studyQueueRequests++;
    });
    cdp.on('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
      const path = assets.get(requestId);
      if (path) transfers.push({ path, bytes: encodedDataLength });
    });

    await page.addInitScript(observeStartup, {
      readySelector: route.readySelector,
      settledSelector: route.settledSelector,
    });
    await page.goto(`${origin}${route.path}`, { waitUntil: 'commit' });
    await page.waitForFunction(() => performance.getEntriesByName('startup-ready', 'mark').length > 0, undefined, {
      timeout: 20_000,
    });
    const startupScripts = transfers.filter(({ path }) => path.endsWith('.js'));
    const javascriptBytes = startupScripts.reduce((bytes, script) => bytes + script.bytes, 0);
    await page.waitForFunction(() => performance.getEntriesByName('startup-settled', 'mark').length > 0, undefined, {
      timeout: 20_000,
    });
    const paints = await page.evaluate(async () => {
      await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 2200))]);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const ready = performance.getEntriesByName('startup-ready', 'mark')[0].startTime;
      const settled = performance.getEntriesByName('startup-settled', 'mark')[0].startTime;
      const starts = performance.getEntriesByName('startup-placeholder-on', 'mark');
      const ends = performance.getEntriesByName('startup-placeholder-off', 'mark');
      return {
        readyMs: Math.round(ready),
        settledMs: Math.round(settled),
        placeholderMs: Math.round(starts.reduce((total, start, i) => total + (ends[i].startTime - start.startTime), 0)),
        layoutShiftTotal: performance
          .getEntriesByType('mark')
          .reduce(
            (total, entry) =>
              entry.name === 'startup-layout-shift' ? total + (entry as PerformanceMark).detail : total,
            0,
          ),
        firstPaintMs: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0),
        largestPaintMs: Math.round(performance.getEntriesByName('startup-lcp', 'mark').at(-1)?.startTime ?? 0),
      };
    });
    expect(paints.firstPaintMs, `${route.name} should record first contentful paint`).toBeGreaterThan(0);
    expect(paints.largestPaintMs, `${route.name} should record largest contentful paint`).toBeGreaterThan(0);
    return {
      ...paints,
      javascriptBytes,
      styleBytes: transferredBytes(transfers, '.css'),
      fontBytes: transferredBytes(transfers, '.woff2'),
      profileRequests,
      publicSessionRequests,
      studyQueueRequests,
      scripts: startupScripts,
    };
  } finally {
    await context.close();
  }
}

function observeStartup({ readySelector, settledSelector }: Pick<Route, 'readySelector' | 'settledSelector'>) {
  new PerformanceObserver((list) => {
    const candidate = list.getEntries().at(-1);
    if (candidate) performance.mark('startup-lcp', { startTime: candidate.startTime });
  }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as (PerformanceEntry & { hadRecentInput: boolean; value: number })[]) {
      if (!entry.hadRecentInput) performance.mark('startup-layout-shift', { detail: entry.value });
    }
  }).observe({ type: 'layout-shift', buffered: true });

  function hasVisibleElement(selector: string) {
    return Array.from(document.querySelectorAll(selector)).some(
      (element) =>
        element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility === 'visible' &&
        !element.closest('[inert]'),
    );
  }

  let ready = false;
  let loadingVisible = false;
  function sampleLoading() {
    const visible = hasVisibleElement('[data-loading-shape], [data-loading-indicator], .loading-status');
    if (visible !== loadingVisible) {
      performance.mark(visible ? 'startup-placeholder-on' : 'startup-placeholder-off');
      loadingVisible = visible;
    }
    if (!ready && hasVisibleElement(readySelector)) {
      performance.mark('startup-ready');
      ready = true;
    }
    if (
      ready &&
      !visible &&
      !document.querySelector('[data-loading-slot]') &&
      (!settledSelector || hasVisibleElement(settledSelector))
    ) {
      performance.mark('startup-settled');
    } else {
      requestAnimationFrame(sampleLoading);
    }
  }
  requestAnimationFrame(sampleLoading);
}

function transferredBytes(transfers: { path: string; bytes: number }[], extension: string) {
  return transfers.reduce((total, asset) => total + (asset.path.endsWith(extension) ? asset.bytes : 0), 0);
}

function median(values: number[]) {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
}
