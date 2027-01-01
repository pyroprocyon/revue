import type { Page } from '@playwright/test';
import { test, expect, openSignup, skipRecoveryEmail, registrationHeaders, chooseFromMoreActions } from './fixtures';
import { historyCards } from '../src/test/fixtures';
import type { PublicSet } from '../src/features/catalog/application/publicContent';
import { LAST_LEARNER_KEY, SIGNED_IN_HINT_KEY } from '../src/shared/navigation/signedInHint';
import { pausedReviewKey } from '../src/shared/navigation/learnerBrowserData';

test('Home starts without downloading the deck controls or the sign-in form', async ({ page }) => {
  const scripts: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('.js')) scripts.push(new URL(request.url()).pathname);
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(scripts.filter((path) => path.startsWith('/assets/index-'))).toHaveLength(1);
  expect(scripts.filter((path) => /^\/assets\/(deck-controls|AccountForm)-/.test(path))).toEqual([]);
});

test('a remembered learner opens Today without downloading the sign-in form', async ({ page }) => {
  const scripts: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('.js')) scripts.push(new URL(request.url()).pathname);
  });
  await page.addInitScript((hint) => localStorage.setItem(hint, 'true'), SIGNED_IN_HINT_KEY);
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'remembered_learner' } }));
  await page.route(/\/api\/v1\/(cards\/due|me\/exams)/, (route) => route.fulfill({ status: 503 }));
  await page.goto('/today', { waitUntil: 'networkidle' });
  await expect(page.getByRole('navigation', { name: 'Your workspace' })).toBeVisible();
  expect(scripts.filter((path) => path.startsWith('/assets/TodayOverview-'))).toHaveLength(1);
  expect(scripts.filter((path) => path.startsWith('/assets/AccountForm-'))).toEqual([]);
});

test('a public reviewer starts downloading before the shared app finishes loading', async ({ page }) => {
  let releaseShell!: () => void;
  const shell = new Promise<void>((resolve) => {
    releaseShell = resolve;
  });
  await page.route('**/assets/vendor-*.js', async (route) => {
    await shell;
    await route.continue();
  });
  const reviewerCode = page.waitForResponse((response) => /\/assets\/SetPage-.*\.js$/.test(response.url()));
  try {
    const [, chunk] = await Promise.all([
      page.goto('/sets/watawat-at-lupang-hinirang', { waitUntil: 'commit' }),
      reviewerCode,
    ]);
    expect(chunk.ok()).toBe(true);
  } finally {
    releaseShell();
  }
  await expect(page.getByRole('heading', { name: 'Watawat at Lupang Hinirang', exact: true })).toBeVisible();
});

for (const { path, heading, chunkName } of [
  { path: '/sign-in', heading: 'Welcome back', chunkName: 'AccountForm' },
  { path: '/register', heading: 'Create your account', chunkName: 'RegisterPage' },
  { path: '/i', heading: 'Join Revue', chunkName: 'JoinPage' },
]) {
  test(`${path} loads its account form in parallel with the shared app`, async ({ page }) => {
    if (path === '/register') await registrationHeaders(page.request);
    let releaseShell!: () => void;
    const shell = new Promise<void>((resolve) => {
      releaseShell = resolve;
    });
    await page.route('**/assets/vendor-*.js', async (route) => {
      await shell;
      await route.continue();
    });
    const form = page.waitForResponse(`**/assets/${chunkName}-*.js`, { timeout: 5_000 });
    try {
      const [, chunk] = await Promise.all([page.goto(path, { waitUntil: 'commit' }), form]);
      expect(chunk.ok()).toBe(true);
    } finally {
      releaseShell();
    }
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
  });
}

test('an available trial downloads its code before the first tap on a shared reviewer', async ({ page }) => {
  const summary = await page.request.get('/api/v1/public-sets/watawat-at-lupang-hinirang');
  expect(summary.ok()).toBe(true);
  const { shareCode, setKey } = (await summary.json()) as PublicSet;
  const trialChunks: string[] = [];
  page.on('request', (request) => {
    const name = /\/assets\/(TrialPage|FlashCard)-[^/]+\.js$/.exec(new URL(request.url()).pathname)?.[1];
    if (name) trialChunks.push(name);
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Get that ‘I know this’ feeling.' })).toBeVisible();
  expect(trialChunks).toHaveLength(0);

  let releaseTrialCode!: () => void;
  const trialCode = new Promise<void>((resolve) => {
    releaseTrialCode = resolve;
  });
  await page.route('**/assets/TrialPage-*.js', async (route) => {
    await trialCode;
    await route.continue();
  });
  try {
    await page.goto(`/s/${shareCode}`, { waitUntil: 'commit' });
    const tryCards = page.getByRole('link', { name: 'Try 5 cards', exact: true });
    await expect(tryCards).toBeVisible();
    await expect.poll(() => [...trialChunks].sort()).toEqual(['FlashCard', 'TrialPage']);
    await tryCards.click();
    await expect(page.getByRole('link', { name: 'Opening trial…', exact: true })).toBeVisible();
  } finally {
    releaseTrialCode();
  }
  await expect(page).toHaveURL(`/sets/${setKey}/try`);
  await expect(page.getByRole('button', { name: 'Show answer' })).toBeVisible();
  expect(trialChunks).toHaveLength(2);
});

test('leaving a reviewer cancels a trial that is still opening', async ({ page }) => {
  let releaseTrialCode!: () => void;
  const trialCode = new Promise<void>((resolve) => {
    releaseTrialCode = resolve;
  });
  await page.route('**/assets/TrialPage-*.js', async (route) => {
    await trialCode;
    await route.continue();
  });
  try {
    await page.goto('/sets/watawat-at-lupang-hinirang', { waitUntil: 'commit' });
    await page.getByRole('link', { name: 'Try 5 cards', exact: true }).click();
    await page.getByRole('link', { name: 'Opening trial…', exact: true }).waitFor();
    await page.getByRole('link', { name: 'All reviewers', exact: true }).click();
    const code = page.waitForResponse('**/assets/TrialPage-*.js');
    releaseTrialCode();
    expect(await (await code).finished()).toBeNull();
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
    await expect(page).toHaveURL('/sets');
  } finally {
    releaseTrialCode();
  }
});

test('a direct trial downloads its card styles before the shared app finishes loading', async ({ page }) => {
  let releaseShell!: () => void;
  const shell = new Promise<void>((resolve) => {
    releaseShell = resolve;
  });
  await page.route('**/assets/vendor-*.js', async (route) => {
    await shell;
    await route.continue();
  });
  const styles = page.waitForResponse('**/assets/FlashCard-*.css', { timeout: 5_000 });
  try {
    const [, response] = await Promise.all([
      page.goto('/sets/watawat-at-lupang-hinirang/try', { waitUntil: 'commit' }),
      styles,
    ]);
    expect(response.ok()).toBe(true);
  } finally {
    releaseShell();
  }
  await expect(page.getByRole('button', { name: 'Show answer', exact: true })).toBeVisible();
});

test('a direct review starts downloading before the shared app finishes loading', async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem(key, 'true'), SIGNED_IN_HINT_KEY);
  let releaseShell!: () => void;
  const shell = new Promise<void>((resolve) => {
    releaseShell = resolve;
  });
  await page.route('**/assets/vendor-*.js', async (route) => {
    await shell;
    await route.continue();
  });
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/me', async (route) => {
    await pending;
    await route.fulfill({ status: 401 });
  });
  const reviewCode = page.waitForEvent('response', (response) => /\/assets\/ReviewPage-.*\.js$/.test(response.url()));
  try {
    const [, chunk] = await Promise.all([page.goto('/review/deck-1', { waitUntil: 'commit' }), reviewCode]);
    expect(chunk.ok()).toBe(true);
    releaseShell();
    await expect(page.getByRole('link', { name: 'Finish for now' })).toBeVisible();
    await expect(page.locator('[data-card-frame]')).toHaveCount(0);
  } finally {
    releaseShell();
    release();
  }
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});

for (const { address, queueRead, heading } of [
  { address: '/today', queueRead: '/api/v1/cards/due?summaryOnly=true&pausedTopic=deck-7', heading: 'Your review' },
  {
    address: '/Review/deck-7/start',
    queueRead: '/api/v1/cards/due?topic=deck-7&includeNew=true',
    heading: 'No cards ready right now',
  },
]) {
  test(`${address} reads its study queue before the shared app finishes loading`, async ({ page }) => {
    await page.addInitScript(
      ({ hint, lastLearner, paused }) => {
        localStorage.setItem(hint, 'true');
        localStorage.setItem(lastLearner, 'startup_learner');
        localStorage.setItem(paused, 'deck-7');
      },
      { hint: SIGNED_IN_HINT_KEY, lastLearner: LAST_LEARNER_KEY, paused: pausedReviewKey('startup_learner') },
    );
    let profileReads = 0;
    await page.route('**/api/v1/me', (route) => {
      profileReads++;
      return route.fulfill({ json: { username: 'startup_learner' } });
    });
    const queueReads: string[] = [];
    await page.route('**/api/v1/cards/due?*', (route) => {
      const { pathname, search } = new URL(route.request().url());
      queueReads.push(`${pathname}${search} for ${route.request().headers()['x-revue-learner']}`);
      return route.fulfill({
        headers: { 'X-Revue-Learner': 'startup_learner' },
        json: { totalCards: 0, availableCards: 0, dueCards: 0, newCards: 0, cards: [] },
      });
    });
    let releaseShell!: () => void;
    const shell = new Promise<void>((resolve) => {
      releaseShell = resolve;
    });
    await page.route('**/assets/vendor-*.js', async (route) => {
      await shell;
      await route.continue();
    });
    try {
      await page.goto(address, { waitUntil: 'commit' });
      await expect.poll(() => queueReads).toEqual([`${queueRead} for undefined`]);
    } finally {
      releaseShell();
    }
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    expect(queueReads).toHaveLength(1);
    expect(profileReads).toBe(1);
  });
}

test('a deck downloads its editor while the cards are loading', async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem(key, 'true'), SIGNED_IN_HINT_KEY);
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'startup_learner' } }));
  await page.route('**/api/v1/cards/due*', (route) =>
    route.fulfill({ json: { totalCards: 0, availableCards: 0, dueCards: 0, newCards: 0, cards: [] } }),
  );
  const editorFiles: string[] = [];
  const requests: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/v1/me' || path === '/api/v1/decks/7/cards') requests.push(path);
    if (/\/assets\/DeckContent-.*\.js$/.test(path)) {
      requests.push('view');
      editorFiles.push(path);
    }
  });
  await page.goto('/today');
  await expect(page.getByRole('heading', { name: 'Your review', exact: true })).toBeVisible();
  expect(editorFiles).toHaveLength(0);
  requests.length = 0;

  let releaseCards!: () => void;
  const cards = new Promise<void>((resolve) => {
    releaseCards = resolve;
  });
  await page.route('**/api/v1/decks/7/cards', async (route) => {
    await cards;
    await route.fulfill({ status: 503 });
  });
  try {
    await page.goto('/library/decks/7', { waitUntil: 'commit' });
    await expect(page.getByText('Loading your deck…')).toBeVisible();
    await expect.poll(() => editorFiles.length).toBe(1);
    expect(requests[0]).toBe('/api/v1/me');
    expect(requests.slice(1).sort()).toEqual(['/api/v1/decks/7/cards', 'view']);
  } finally {
    releaseCards();
  }
  await expect(page.getByRole('alert')).toContainText('Your deck couldn’t load');
});

test('Library reads the selected shelf while its view code is still loading', async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem(key, 'true'), SIGNED_IN_HINT_KEY);
  const requests: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/v1/me' || path === '/api/v1/decks') requests.push(path);
    if (/\/assets\/LibraryPage-.*\.js$/.test(path)) requests.push('view');
  });
  const learner = { 'X-Revue-Learner': 'startup_learner' };
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'startup_learner' } }));
  await page.route('**/api/v1/me/saved-sets?*', (route) =>
    route.fulfill({ headers: learner, json: { items: [], nextCursor: null } }),
  );
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      headers: learner,
      json: { totalCards: 0, availableCards: 0, dueCards: 0, newCards: 0, cards: [] },
    }),
  );
  let deckReads = 0;
  await page.route('**/api/v1/decks', (route) => {
    deckReads++;
    return route.fulfill({
      headers: learner,
      json: { items: [{ id: '7', title: 'Cell Biology', cardCount: 1, archived: false }] },
    });
  });
  let release!: () => void;
  const view = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/assets/LibraryPage-*.js', async (route) => {
    await view;
    await route.continue();
  });
  try {
    await page.goto('/library', { waitUntil: 'commit' });
    await expect.poll(() => deckReads).toBe(1);
    await expect(page.getByText('Loading your Library…')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open Cell Biology' })).toHaveCount(0);
    expect(requests[0]).toBe('/api/v1/me');
    expect(requests.slice(1).sort()).toEqual(['/api/v1/decks', 'view']);
  } finally {
    release();
  }
  await expect(page.getByRole('link', { name: 'Open Cell Biology' })).toBeVisible();
  expect(deckReads).toBe(1);
});

test('Library loads deck actions only on request and responds while the module arrives', async ({ page }) => {
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'startup_learner' } }));
  await page.route('**/api/v1/me/saved-sets?*', (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route('**/api/v1/decks', (route) =>
    route.fulfill({ json: { items: [{ id: '7', title: 'Cell Biology', cardCount: 1, archived: false }] } }),
  );
  let actionRequests = 0;
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/assets/DeckActionsDialog-*.js', async (route) => {
    actionRequests++;
    await wait;
    await route.continue();
  });
  const more = page.getByRole('button', { name: 'More actions for Cell Biology' });
  try {
    await page.goto('/library');
    await expect(more).toBeVisible();
    expect(actionRequests).toBe(0);
    await more.click();
    const dialog = page.getByRole('dialog', { name: 'Cell Biology' });
    await expect(dialog.getByText('Loading deck actions…', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(more).toBeFocused();
    release();
    await more.click();
    await expect(dialog.getByRole('button', { name: 'Rename' })).toBeVisible();
    expect(actionRequests).toBe(1);
  } finally {
    release();
  }
});

test('a deck shows its cards before loading the editing and settings panels', async ({ page }) => {
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'startup_learner' } }));
  await page.route('**/api/v1/decks/7/cards', (route) =>
    route.fulfill({
      json: {
        deck: { id: '7', title: 'Cell Biology', cardCount: 1, archived: false },
        progress: { dueCards: 0, newCards: 1, nextReviewDate: null },
        items: [{ id: '71', version: 1, question: 'What is osmosis?', answer: 'Water crossing a membrane.' }],
        dueCardIds: [],
        nextCursor: null,
      },
    }),
  );
  const panels = new Set<string>();
  page.on('request', (request) => {
    const name = /\/assets\/(CardForm|DeckSettings)-[^/]+\.js$/.exec(new URL(request.url()).pathname)?.[1];
    if (name) panels.add(name);
  });
  await page.goto('/library/decks/7');
  await expect(page.getByRole('link', { name: 'Start review' })).toBeVisible();
  await expect(page.getByText('What is osmosis?', { exact: true })).toBeVisible();
  expect([...panels]).toEqual([]);
  await chooseFromMoreActions(page, 'Deck settings');
  await expect(page.getByRole('heading', { name: 'Deck settings', exact: true })).toBeFocused();
  expect([...panels]).toEqual(['DeckSettings']);
  await page.getByRole('button', { name: 'Close deck settings' }).click();
  let release!: () => void;
  const editor = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/assets/CardForm-*.js', async (route) => {
    await editor;
    await route.continue();
  });
  try {
    await page.getByRole('button', { name: 'Add cards', exact: true }).click();
    await page.getByRole('button', { name: 'Add card', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'New card', exact: true });
    await expect(dialog.getByText('Loading card editor…')).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);

    await page.setViewportSize({ width: 1440, height: 900 });
    const selectedCard = page.getByRole('region', { name: 'Selected card', exact: true });
    await expect(selectedCard).toBeVisible();
    await page.locator('[data-card-row]').filter({ hasText: 'What is osmosis?' }).click();
    const edit = selectedCard.getByRole('button', { name: 'Edit card', exact: true });
    await edit.press('Enter');
    const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
    await cancel.press('Enter');
    await expect(edit).toBeFocused();
  } finally {
    release();
  }
});

for (const viewport of [
  { width: 320, height: 568 },
  { width: 1440, height: 900 },
]) {
  test(`a stale Library chunk shows loading feedback during reload and counts no crash at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const crashReports: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/api/v1/page-crashes')) crashReports.push(request.url());
    });
    await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'startup_learner' } }));
    await page.route('**/api/v1/cards/due*', (route) =>
      route.fulfill({ json: { totalCards: 0, availableCards: 0, dueCards: 0, newCards: 0, cards: [] } }),
    );
    await page.route('**/api/v1/decks', (route) =>
      route.fulfill({ json: { items: [{ id: '7', title: 'Cell Biology', cardCount: 1, archived: false }] } }),
    );
    await page.route('**/api/v1/me/saved-sets?*', (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
    await page.goto('/today');
    await expect(page.getByRole('heading', { name: 'Your review', exact: true })).toBeVisible();

    let reloadFeedback: unknown;
    await page.exposeFunction('recordReloadFeedback', (feedback: unknown) => {
      reloadFeedback = feedback;
    });
    await page.evaluate(() => {
      const { recordReloadFeedback } = window as typeof window & {
        recordReloadFeedback: (feedback: unknown) => Promise<void>;
      };
      // Playwright waits for the new document. Capture the committed UI before the old document unloads.
      window.addEventListener(
        'beforeunload',
        () => {
          const status = [...document.querySelectorAll('output')].find(
            (output) => output.textContent === 'Reloading this page…',
          );
          const bounds = status?.getBoundingClientRect();
          const text = document.body.innerText;
          void recordReloadFeedback({
            statusInViewport:
              !!bounds &&
              bounds.height > 0 &&
              bounds.width > 0 &&
              bounds.top >= 0 &&
              bounds.bottom <= innerHeight &&
              bounds.left >= 0 &&
              bounds.right <= innerWidth,
            showsError: text.includes('Something went wrong') || text.includes('Try again'),
          });
        },
        { once: true },
      );
    });

    let reloadingLibrary = false;
    let releaseReload!: () => void;
    const heldReload = new Promise<void>((resolve) => {
      releaseReload = resolve;
    });
    await page.route('**/library', async (route) => {
      reloadingLibrary = true;
      await heldReload;
      await route.continue();
    });
    await page.route('**/assets/LibraryPage-*.js', (route) =>
      reloadingLibrary ? route.continue() : route.fulfill({ status: 404 }),
    );
    const staleChunk = page.waitForResponse(
      (response) => /\/assets\/LibraryPage-.*\.js$/.test(response.url()) && response.status() === 404,
    );
    try {
      const reload = page.waitForRequest(
        (request) => request.isNavigationRequest() && request.url().endsWith('/library'),
      );
      await page
        .getByRole('navigation', { name: 'Your workspace' })
        .getByRole('link', { name: 'Library' })
        .click({ noWaitAfter: true });
      await Promise.all([staleChunk, reload]);
      await expect.poll(() => reloadFeedback).toEqual({ statusInViewport: true, showsError: false });
    } finally {
      releaseReload();
    }
    await expect(page).toHaveURL(/\/library$/);
    await expect(page.getByRole('link', { name: /Cell Biology/ })).toBeVisible();
    expect(
      await page.evaluate(() => (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).type),
    ).toBe('reload');
    expect(crashReports).toEqual([]);
  });
}

test('a slow account chunk keeps the workspace in place and a repeated failure offers manual retry', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'startup_learner' } }));
  let failChunk!: () => void;
  const pending = new Promise<void>((resolve) => {
    failChunk = resolve;
  });
  await page.route('**/assets/AccountPage-*.js', async (route) => {
    await pending;
    await route.abort('failed');
  });
  let accountDocuments = 0;
  page.on('request', (request) => {
    if (request.isNavigationRequest() && new URL(request.url()).pathname === '/account') accountDocuments++;
  });
  const nav = page.getByRole('navigation', { name: 'Your workspace' });
  const heading = page.getByRole('heading', { name: 'Account', exact: true });
  let loadingHeading: Awaited<ReturnType<typeof heading.boundingBox>>;
  try {
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    await expect(nav.getByRole('link', { name: 'Account' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByText('Loading this page…')).toBeVisible();
    loadingHeading = await heading.boundingBox();
  } finally {
    failChunk();
  }
  await expect(page.getByRole('heading', { name: 'Something went wrong', exact: true })).toBeFocused();
  expect(accountDocuments).toBe(2);
  await page.unroute('**/assets/AccountPage-*.js');
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(heading).toBeFocused();
  const loadedHeading = (await heading.boundingBox())!;
  expect({ x: loadedHeading.x, y: loadedHeading.y }).toEqual({ x: loadingHeading!.x, y: loadingHeading!.y });
});

test('a slow tab keeps the header steady and fades in the content once it arrives', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'transition_learner' } }));
  await page.route('**/api/v1/me/aces', (route) => route.fulfill({ status: 503 }));
  await page.route('**/api/v1/me/saved-sets?*', (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/decks', async (route) => {
    await pending;
    await route.fulfill({ json: { items: [{ id: '7', title: 'Cell Biology', cardCount: 6, archived: false }] } });
  });
  await page.goto('/account');
  await page.getByRole('heading', { name: 'Your account' }).waitFor();
  const nav = page.getByRole('navigation', { name: 'Your workspace' });
  const library = nav.getByRole('link', { name: 'Library' });
  try {
    await library.click();
    await expect(library).toHaveAttribute('aria-current', 'page');
    const heading = page.getByRole('heading', { name: 'Library' });
    await expect(heading).toBeFocused();
    await expect(page.locator('.workspace-page')).toHaveCSS('animation-name', 'none');
    await expect(page.getByText('Loading your Library…')).toBeVisible();
    await expect(page.getByText('Cell Biology', { exact: true })).toHaveCount(0);
    release();
    await expect(page.getByText('Cell Biology', { exact: true })).toBeVisible();
    await expect(page.locator('.library-collections')).toHaveCSS('animation-name', 'loading-reveal');
    await expect(heading).toBeFocused();
    await expect(page.getByText('Loading your Library…')).toHaveCount(0);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await nav.getByRole('link', { name: 'Wins' }).click();
    await library.click();
    await expect(page.getByText('Cell Biology', { exact: true })).toBeVisible();
    await expect(page.locator('.library-collections')).toHaveCSS('animation-name', 'none');
  } finally {
    release();
  }
});

test('a slow direct trial keeps its exit in place while the first card loads', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let releaseChunk!: () => void;
  const chunk = new Promise<void>((resolve) => {
    releaseChunk = resolve;
  });
  await page.route('**/assets/TrialPage-*.js', async (route) => {
    await chunk;
    await route.continue();
  });
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/public-sets/watawat-at-lupang-hinirang/demo-cards', async (route) => {
    await pending;
    await route.fulfill({ json: historyCards });
  });
  const exit = page.getByRole('button', { name: 'Exit trial' });
  const skeleton = page.locator('[data-loading-shape="study"] .loading-card');
  try {
    await page.goto('/sets/watawat-at-lupang-hinirang/try', { waitUntil: 'commit' });
    const loadingPage = page.getByText('Loading…', { exact: true });
    await expect(loadingPage).toBeVisible();
    expect(await loadingPage.evaluate((status) => getComputedStyle(status, '::before').backgroundColor)).toBe(
      'rgb(24, 100, 171)',
    );
    releaseChunk();
    await expect(exit).toBeVisible();
    const loadingCards = page.getByText('Loading the cards…');
    await expect(loadingCards).toBeVisible();
    expect(await loadingCards.evaluate((status) => getComputedStyle(status, '::before').backgroundColor)).toBe(
      'rgb(24, 100, 171)',
    );
    await page.evaluate(() => document.fonts.ready);
    const waitingPosition = await exit.boundingBox();
    const placeholder = (await skeleton.boundingBox())!;
    release();
    await expect(page.getByRole('heading', { name: 'Question 1?' })).toBeFocused();
    expect(await exit.boundingBox()).toEqual(waitingPosition);
    const card = (await page.locator('.review-card-content > .review-card-frame').boundingBox())!;
    expect({ top: card.y, height: card.height }).toEqual({ top: placeholder.y, height: placeholder.height });
    await expect(page.getByText('Loading the cards…')).toHaveCount(0);
  } finally {
    releaseChunk();
    release();
  }
});

test('a failed trial load offers a blue retry and returns to the first card by keyboard', async ({ page }) => {
  const cards = '**/api/v1/public-sets/watawat-at-lupang-hinirang/demo-cards';
  let fail = true;
  await page.route(cards, (route) => route.fulfill(fail ? { status: 500 } : { json: historyCards }));
  await page.clock.install();
  await page.goto('/sets/watawat-at-lupang-hinirang/try');

  const retry = page.getByRole('button', { name: 'Try again' });
  await expect
    .poll(async () => {
      await page.clock.fastForward(4_000);
      return retry.isVisible();
    })
    .toBe(true);
  await expect(retry).toHaveCSS('background-color', 'rgb(24, 100, 171)');
  await retry.focus();
  await expect(retry).toHaveCSS('outline-color', 'rgb(24, 100, 171)');
  fail = false;
  await retry.press('Enter');

  await expect(page.getByRole('heading', { name: 'Question 1?' })).toBeFocused();
  await expect(page.locator('[data-card-frame]').getByText('Card 1 of 5')).toBeVisible();
});

test('the trial revalidates prefetched cards without downloading the same body twice', async ({ page, pilot }) => {
  const network = await page.context().newCDPSession(page);
  await network.send('Network.enable');
  const trials = new Set<string>();
  const statuses: { id: string; status: number }[] = [];
  network.on('Network.requestWillBeSent', ({ requestId, request }) => {
    if (request.url.endsWith('/demo-cards')) trials.add(requestId);
  });
  network.on('Network.responseReceivedExtraInfo', ({ requestId, statusCode }) => {
    statuses.push({ id: requestId, status: statusCode });
  });
  await page.goto(`${pilot.origin}/sets/watawat-at-lupang-hinirang`);
  await expect
    .poll(() => statuses.filter((response) => trials.has(response.id)).map((response) => response.status))
    .toEqual([200]);
  await page.getByRole('link', { name: 'Try 5 cards', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Show answer' })).toBeVisible();
  await expect
    .poll(() => statuses.filter((response) => trials.has(response.id)).map((response) => response.status))
    .toEqual([200, 304]);
});

test('entering the signup form prepares one form token and signup rotates it before deck creation', async ({
  page,
  pilot,
}) => {
  const tokenPath = '/api/v1/auth/csrf';
  let requests = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === tokenPath) requests++;
  });
  await openSignup(page, pilot.signupUrl);
  const username = page.getByLabel('Username', { exact: true });
  expect(requests).toBe(0);
  await username.focus();
  await expect.poll(() => requests).toBe(1);
  await username.fill('form_' + crypto.randomUUID().slice(0, 12));
  expect(requests).toBe(1);
  const password = crypto.randomUUID();
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await skipRecoveryEmail(page);
  await page.getByRole('link', { name: 'Create a deck' }).click();
  const name = page.getByLabel('Name', { exact: true });
  await name.focus();
  expect(requests).toBe(1);
  await page.route('**' + tokenPath, (route) => route.fulfill({ status: 503 }), { times: 1 });
  const failedPreparation = page.waitForResponse((response) => new URL(response.url()).pathname === tokenPath);
  await name.fill('First draft');
  expect((await failedPreparation).status()).toBe(503);
  await name.fill('Exam prep');
  expect(requests).toBe(2);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'New card' })).toBeVisible();
  expect(requests).toBe(3);
});

async function holdSessionCheck(page: Page, verification: 'succeeds' | 'fails' = 'succeeds') {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    '**/api/v1/me',
    async (route) => {
      await pending;
      if (verification === 'succeeds') await route.continue();
      else await route.fulfill({ status: 500 });
    },
    { times: 1 },
  );
  return release;
}

function countReads(page: Page, path: string) {
  const reads = { count: 0 };
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === path) reads.count++;
  });
  return reads;
}

async function openSignInOf(page: Page, username: string, path: string) {
  const password = crypto.randomUUID();
  const registered = await page.request.post('/api/v1/auth/register', {
    form: { username, password },
    headers: await registrationHeaders(page.request),
  });
  await expect(registered).toBeOK();
  await page.context().clearCookies();
  await page.goto(path);
  await page.getByLabel('Username or email', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
}

for (const verification of ['succeeds', 'fails'] as const) {
  test(`sign-in keeps Today private while verification is pending and handles it when it ${verification}`, async ({
    page,
  }) => {
    const duePath = '/api/v1/cards/due';
    const dueReads = countReads(page, duePath);
    await openSignInOf(page, 'nav_' + crypto.randomUUID().slice(0, 12), '/sign-in');
    const release = await holdSessionCheck(page, verification);
    try {
      const due = page.waitForResponse((response) => new URL(response.url()).pathname === duePath);
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      const response = await due;
      expect(response.status()).toBe(200);
      await response.finished();
      await expect(page.locator('a[href="/library/decks/new"]')).toHaveCount(0);
    } finally {
      release();
    }
    if (verification === 'fails') {
      await expect(page.getByRole('heading', { name: 'Your account couldn’t load' })).toBeVisible();
      await expect(page.locator('a[href="/library/decks/new"]')).toHaveCount(0);
      await page.getByRole('button', { name: 'Try again' }).click();
    }
    await page.getByRole('link', { name: 'Create a deck' }).click();
    await expect(page.getByRole('textbox', { name: 'Name' })).toBeVisible();
    if (verification === 'succeeds') expect(dueReads.count).toBe(1);
  });
}

test('signing in to Browse overlaps the subject index with account verification', async ({ page, pilot }) => {
  pilot.addSaveableSet();
  const subjectPath = '/api/v1/public-sets/catalog/subjects';
  const subjectReads = countReads(page, subjectPath);
  await openSignInOf(page, 'browse_' + crypto.randomUUID().slice(0, 12), '/sign-in?returnTo=%2Fpublished');
  const release = await holdSessionCheck(page);
  try {
    const subjects = page.waitForResponse((response) => new URL(response.url()).pathname === subjectPath);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    expect((await subjects).status()).toBe(200);
    await expect(page.getByRole('heading', { name: 'Reviewers' })).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.getByRole('link', { name: 'Open History' })).toBeVisible();
  expect(subjectReads.count).toBe(1);
});

test('signup overlaps the email question with account verification', async ({ page, pilot }) => {
  const emailPath = '/api/v1/me/email';
  const emailReads = countReads(page, emailPath);
  await openSignup(page, pilot.signupUrl);
  await page.getByLabel('Username', { exact: true }).fill('ask_' + crypto.randomUUID().slice(0, 12));
  await page.getByLabel('Password', { exact: true }).fill(crypto.randomUUID());
  const release = await holdSessionCheck(page);
  try {
    const email = page.waitForResponse((response) => new URL(response.url()).pathname === emailPath);
    await page.getByRole('button', { name: 'Create account' }).click();
    expect((await email).status()).toBe(200);
    await expect(page.getByRole('heading', { name: 'Add a recovery email' })).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.getByRole('heading', { name: 'Add a recovery email' })).toBeFocused();
  expect(emailReads.count).toBe(1);
});
