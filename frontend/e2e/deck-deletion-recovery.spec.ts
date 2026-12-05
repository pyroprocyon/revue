import { test, expect } from './fixtures';
import { createDeckWithCard, registerDeckLearner, seedActionDecks } from './deck-fixtures';

test('reloading direct Deck Settings after a lost delete still offers Undo', async ({ page, pilot }, info) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Geology', 'What is a mineral?', 'A naturally occurring solid.');
  await page.reload();
  await page.getByRole('button', { name: 'Deck settings' }).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  const deletion = page.getByRole('region', { name: 'Delete deck?' });
  await expect(deletion.getByRole('button', { name: 'Keep', exact: true })).toHaveAccessibleDescription(
    'Undo is available for one minute.',
  );

  let committed!: () => void;
  const deleted = new Promise<void>((resolve) => {
    committed = resolve;
  });
  let finishResponse!: () => void;
  const held = new Promise<void>((resolve) => {
    finishResponse = resolve;
  });
  await page.route(
    '**/api/v1/decks/deletions',
    async (route) => {
      expect((await route.fetch()).status()).toBe(200);
      committed();
      await held;
      await route.abort().catch(() => {});
    },
    { times: 1 },
  );

  try {
    await deletion.getByRole('button', { name: 'Delete' }).click();
    await deleted;
    await page.reload();
  } finally {
    finishResponse();
  }
  const toast = page.locator('.revue-toast').filter({ hasText: 'Deck deleted.' });
  await expect(toast.getByText('Geology')).toBeVisible();
  await page.screenshot({ path: info.outputPath('single-delete-phone.png') });
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('heading', { name: 'Geology', level: 1 })).toBeVisible();
  await expect(page.getByText('What is a mineral?').first()).toBeVisible();
});

test('a reload recovers Undo when the first read beats the delete commit', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Biology', 'What is a cell?', 'The basic unit of life.');
  await page.reload();
  await page.getByRole('button', { name: 'Deck settings' }).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();

  type SubmittedDelete = { headers: Record<string, string>; body: unknown };
  let submitted!: (request: SubmittedDelete) => void;
  const submission = new Promise<SubmittedDelete>((resolve) => {
    submitted = resolve;
  });
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let attempted = false;
  await page.route('**/api/v1/decks/deletions', async (route) => {
    if (!attempted) {
      attempted = true;
      await route.abort('failed');
      return;
    }
    submitted({ headers: await route.request().allHeaders(), body: route.request().postDataJSON() });
    await held;
    await route.abort().catch(() => {});
  });
  // Model a retry already sent to the server. Its database write is held until after the reload's first read.
  await page.getByRole('region', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  const { headers, body } = await submission;
  const firstRead = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/v1/decks' && response.request().method() === 'GET',
  );
  try {
    await page.reload();
    const preCommitRead = await firstRead;
    expect((await preCommitRead.json()).items).toMatchObject([{ title: 'Biology' }]);
    await expect(page.getByText('What is a cell?').first()).toBeVisible();
  } finally {
    release();
  }
  await expect(
    await page.request.post('/api/v1/decks/deletions', {
      headers: {
        'Idempotency-Key': headers['idempotency-key'],
        'X-XSRF-TOKEN': headers['x-xsrf-token'],
        'X-Revue-Learner': headers['x-revue-learner'],
      },
      data: body,
    }),
  ).toBeOK();
  const toast = page.locator('.revue-toast').filter({ hasText: 'Deck deleted.' });
  await expect(toast.getByText('Biology')).toBeVisible();
  await expect(page.getByText('What is a cell?')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Deck settings' })).toHaveCount(0);
  const otherTab = await page.context().newPage();
  try {
    await otherTab.goto('/library');
    await otherTab.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(otherTab.getByText('Deck restored.')).toBeVisible();
    await page.bringToFront();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByText('What is a cell?').first()).toBeVisible();
    await expect(toast).toHaveCount(0);
  } finally {
    await otherTab.close();
  }
});

test('a delete that commits after scheduled recovery can still be checked', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Field notes', 'What is erosion?', 'The movement of sediment.');
  const deck = new URL(page.url()).pathname;
  await page.reload();
  await page.clock.install();
  await page.getByRole('button', { name: 'Deck settings' }).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();

  let submitted!: (request: { headers: Record<string, string>; body: unknown }) => void;
  const submission = new Promise<Parameters<typeof submitted>[0]>((resolve) => {
    submitted = resolve;
  });
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/decks/deletions', async (route) => {
    submitted({ headers: await route.request().allHeaders(), body: route.request().postDataJSON() });
    await held;
    await route.abort().catch(() => {});
  });

  await page.getByRole('region', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  const { headers, body } = await submission;
  try {
    await page.reload();
    await expect(page.getByText('What is erosion?', { exact: true }).first()).toBeVisible();
    for (const delay of [750, 2_000, 6_000, 12_000, 20_000]) {
      const read = page.waitForResponse(
        (response) => new URL(response.url()).pathname === '/api/v1/decks' && response.request().method() === 'GET',
      );
      await page.clock.fastForward(delay);
      expect((await (await read).json()).undoableDeletions).toEqual([]);
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
    }
  } finally {
    release();
  }
  const check = page.getByRole('button', { name: 'Check again', exact: true });
  await expect(check).toBeVisible();
  await expect(
    await page.request.post('/api/v1/decks/deletions', {
      headers: {
        'Idempotency-Key': headers['idempotency-key'],
        'X-XSRF-TOKEN': headers['x-xsrf-token'],
        'X-Revue-Learner': headers['x-revue-learner'],
      },
      data: body,
    }),
  ).toBeOK();
  await check.click();
  await expect(page.getByText('What is erosion?', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page).toHaveURL(deck);
  await expect(page.getByText('What is erosion?', { exact: true }).first()).toBeVisible();
});

test('a slow delete rechecks its Undo deadline', async ({ page, pilot }) => {
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Minerals', 'What is quartz?', 'A mineral.');
  await page.clock.install();
  await page.getByRole('button', { name: 'Deck settings' }).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  await page.route(
    '**/api/v1/decks/deletions',
    async (route) => {
      await page.clock.fastForward(7_500);
      await route.continue();
    },
    { times: 1 },
  );
  await page.getByRole('region', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeVisible();
  await expect(page.getByText('Make private flashcards for a class or exam.', { exact: true })).toBeVisible();
  const receipt = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/v1/decks' && response.request().method() === 'GET',
  );
  await page.clock.fastForward(54_000);
  await expect(undo).toBeVisible();
  expect((await (await receipt).json()).undoableDeletions).toHaveLength(1);
  await undo.click();
  await expect(page.getByText('Deck restored.', { exact: true })).toBeVisible();
});

test('a failed lookup after reloading a review still recovers confirmed deck Undo', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Review rocks', 'What is granite?', 'An igneous rock.');
  await createDeckWithCard(page, 'Restore minerals', 'What is quartz?', 'A mineral.');
  await page.getByRole('button', { name: 'Deck settings' }).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('region', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeVisible();
  await page.getByRole('link', { name: /Review rocks/ }).click();
  await page.getByRole('link', { name: 'Start review' }).click();
  await expect(page.getByRole('heading', { name: 'What is granite?' })).toBeVisible();

  await page.route('**/api/v1/decks', (route) => route.fulfill({ status: 503 }), { times: 1 });
  const failedLookup = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/v1/decks' && response.status() === 503,
  );
  await page.reload();
  await failedLookup;
  await expect(undo).toBeVisible();
  await undo.click();
  await expect(page.getByText('Deck restored.', { exact: true })).toBeVisible();
});

test('dismissing a checked expired deletion warning keeps it closed on another page', async ({ page, pilot }) => {
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Field notes', 'What is erosion?', 'The movement of sediment.');
  await page.clock.install();
  await page.getByRole('button', { name: 'Deck settings' }).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  await page.route('**/api/v1/decks/deletions', (route) => route.abort('failed'));
  const confirmation = page.getByRole('region', { name: 'Delete deck?' });
  await confirmation.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(confirmation.getByText(/couldn’t confirm/i)).toBeVisible();
  await page.clock.fastForward(91_000);
  await page.goto('/today');

  const warning = page.locator('.revue-toast').filter({ hasText: 'Couldn’t confirm the deck deletion.' });
  const dismiss = warning.getByRole('button', { name: 'Dismiss notification' });
  await dismiss.click();
  await page.getByRole('navigation', { name: 'Your workspace' }).getByRole('link', { name: 'Library' }).click();
  const check = warning.getByRole('button', { name: 'Check again' });
  await expect(check).toBeVisible();
  const lookup = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/v1/decks' && response.ok(),
  );
  await check.click();
  const list = await (await lookup).json();
  expect(list.items).toMatchObject([{ title: 'Field notes' }]);
  expect(list.undoableDeletions).toEqual([]);
  await expect(check).toBeVisible();
  await dismiss.click();
  await page.getByRole('navigation', { name: 'Your workspace' }).getByRole('link', { name: 'Today' }).click();
  await expect(page.getByRole('heading', { name: 'Your review', exact: true })).toBeVisible();
  await expect(warning).toHaveCount(0);
});

test('a newer confirmed delete recovers after reload alongside an older expired warning', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Review notes', 'What is granite?', 'An igneous rock.');
  await createDeckWithCard(page, 'Restore notes', 'What is quartz?', 'A mineral.');
  await createDeckWithCard(page, 'Unconfirmed notes', 'What is sand?', 'Small grains.');
  await page.clock.install();

  await page.getByRole('button', { name: 'Deck settings' }).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  const deletionRoute = '**/api/v1/decks/deletions';
  await page.route(deletionRoute, (route) => route.abort('failed'));
  const confirmation = page.getByRole('region', { name: 'Delete deck?' });
  await confirmation.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(confirmation.getByText(/couldn’t confirm/i)).toBeVisible();
  await page.unroute(deletionRoute);
  await page.clock.fastForward(91_000);

  await page.goto('/library');
  await page.getByRole('searchbox', { name: 'Search decks' }).fill('Restore notes');
  await page.getByRole('link', { name: /Restore notes/ }).click();
  await page.getByRole('button', { name: 'Deck settings' }).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  await confirmation.getByRole('button', { name: 'Delete', exact: true }).click();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search decks' }).fill('Review notes');
  await page.getByRole('link', { name: /Review notes/ }).click();
  await page.getByRole('link', { name: 'Start review' }).click();
  await expect(page.getByRole('heading', { name: 'What is granite?' })).toBeVisible();
  await page.reload();

  const warning = page.locator('.revue-toast').filter({ hasText: 'Couldn’t confirm the deck deletion.' });
  await expect(warning.getByRole('button', { name: 'Check again' })).toBeVisible();
  await expect(undo).toBeVisible();
  await warning.getByRole('button', { name: 'Dismiss notification' }).click();
  await expect(warning).toHaveCount(0);
  await undo.click();
  await expect(page.getByText('Deck restored.', { exact: true })).toBeVisible();
});

test('a live deck deletion can be undone from signed-in Help, including after a reload', async ({
  page,
  pilot,
  context,
}) => {
  await page.setViewportSize({ width: 1366, height: 673 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Field notes', 'What is erosion?', 'The movement of sediment.');
  await page.getByRole('button', { name: 'Deck settings' }).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('region', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeVisible();
  await page.getByRole('link', { name: 'Help', exact: true }).click();
  const help = page.getByRole('heading', { name: 'Help', exact: true });
  await expect(help).toBeVisible();
  await expect(undo).toBeVisible();
  await page.reload();
  await expect(help).toBeVisible();
  await undo.click();
  await expect(page.getByText('Deck restored.', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/help$/);

  await context.clearCookies();
  const privateReads: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/v1/me' || path === '/api/v1/decks') privateReads.push(path);
  });
  const guestSession = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/v1/auth/session');
  await page.reload();
  expect(await (await guestSession).json()).toMatchObject({ signedIn: false });
  await expect(help).toBeVisible();
  await expect(undo).toHaveCount(0);
  expect(privateReads).toEqual([]);
});

test('signed-in Help recovers a committed delete whose response was lost', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 1366, height: 673 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Pending notes', 'What is erosion?', 'The movement of sediment.');
  await page.getByRole('button', { name: 'Deck settings' }).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  let committed!: () => void;
  const deleted = new Promise<void>((resolve) => {
    committed = resolve;
  });
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let sent = false;
  await page.route('**/api/v1/decks/deletions', async (route) => {
    if (!sent) {
      sent = true;
      expect((await route.fetch()).status()).toBe(200);
      committed();
    }
    await held;
    await route.abort().catch(() => {});
  });
  try {
    await page
      .getByRole('region', { name: 'Delete deck?' })
      .getByRole('button', { name: 'Delete', exact: true })
      .click();
    await deleted;
    await page.goto('/help');
  } finally {
    release();
  }
  await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeVisible();
  await undo.click();
  await expect(page.getByText('Deck restored.', { exact: true })).toBeVisible();
});

test('Help offers Check again after the Undo profile lookup fails', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 1366, height: 673 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Retry notes', 'What is granite?', 'An igneous rock.');
  await page.getByRole('button', { name: 'Deck settings' }).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('region', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Help', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
  await page.route('**/api/v1/me', (route) => route.fulfill({ status: 503 }), { times: 1 });
  let deckReads = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/v1/decks') deckReads++;
  });

  await page.reload();
  const check = page.getByRole('button', { name: 'Check again' });
  await expect(check).toBeVisible();
  expect(deckReads).toBe(0);
  await check.click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(deckReads).toBeGreaterThan(0);
  await expect(page.getByText('Deck restored.', { exact: true })).toBeVisible();
});

test('dismissed deck Undo stays closed on Help and a new deletion gets its own notice', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 1366, height: 673 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Older notes', 'What is erosion?', 'The movement of sediment.');
  const olderDeck = new URL(page.url()).pathname;
  await createDeckWithCard(page, 'Newer notes', 'What is granite?', 'An igneous rock.');
  const newerDeck = new URL(page.url()).pathname;
  await page.goto(olderDeck);
  await page.getByRole('button', { name: 'Deck settings' }).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('region', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  const oldNotice = page.locator('.revue-toast').filter({ hasText: 'Older notes' });
  await oldNotice.getByRole('button', { name: 'Dismiss notification' }).click();
  await page.getByRole('navigation', { name: 'Your workspace' }).getByRole('link', { name: 'Today' }).click();
  await expect(page.getByRole('heading', { name: 'Your review' })).toBeVisible();
  await page.getByRole('link', { name: 'Help', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
  await expect(oldNotice).toHaveCount(0);

  await page.goto(newerDeck);
  await page.getByRole('button', { name: 'Deck settings' }).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('region', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  const newNotice = page.locator('.revue-toast').filter({ hasText: 'Newer notes' });
  await expect(newNotice.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  await expect(oldNotice).toHaveCount(0);
});

test('deck Undo stays tappable after a long review question scrolls the header away in landscape', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await registerDeckLearner(page, pilot.origin);
  const question = Array<string>(75).fill('Earth').join('\n');
  await createDeckWithCard(page, 'Review notes', question, 'Earth science');
  await createDeckWithCard(page, 'Restore notes', 'What is sand?', 'Small grains.');
  await page.getByRole('button', { name: 'Deck settings' }).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('region', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeVisible();
  await page.getByRole('link', { name: /Review notes/ }).click();
  await page.getByRole('link', { name: 'Start review' }).click();
  await page.setViewportSize({ width: 568, height: 320 });
  await page.getByRole('button', { name: 'Show answer' }).scrollIntoViewIfNeeded();
  await expect
    .poll(() => page.locator('.active-review-header').evaluate((header) => header.getBoundingClientRect().bottom))
    .toBeLessThan(0);
  await expect(undo).toBeInViewport({ ratio: 1 });
  await undo.click();
  await expect(page.getByText('Deck restored.', { exact: true })).toBeVisible();
});

test('deck Undo remains available during review without clearing the current answer', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Review this', 'What is granite?', 'An igneous rock.');
  await createDeckWithCard(page, 'Restore this', 'What is sand?', 'Small grains.');
  await page.getByRole('button', { name: 'Deck settings' }).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('region', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeVisible();
  await page.getByRole('link', { name: /Review this/ }).click();
  await page.getByRole('link', { name: 'Start review' }).click();
  await page.getByText('Write an answer', { exact: false }).click();
  const draft = page.getByRole('textbox', { name: 'Your answer (optional)' });
  await draft.fill('My answer before Undo');
  await expect(undo).toBeVisible();
  await expect(undo).toBeInViewport();
  await undo.click();
  await expect(page.getByText('Deck restored.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What is granite?' })).toBeVisible();
  await expect(draft).toHaveValue('My answer before Undo');
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(page.getByText('My answer before Undo', { exact: true })).toBeVisible();
});

test('a deck delete retry cannot use a replacement session', async ({ page, context, browser, pilot }) => {
  await seedActionDecks(page, pilot.origin);
  const original = await context.storageState();
  const replacement = await browser.newContext();
  try {
    const other = await replacement.newPage();
    await registerDeckLearner(other, pilot.origin);
    const { headerName, token } = await (await other.request.get(`${pilot.origin}/api/v1/auth/csrf`)).json();
    const created = await other.request.post(`${pilot.origin}/api/v1/decks`, {
      headers: { [headerName]: token },
      data: { title: 'Replacement account deck' },
    });
    expect(created.status()).toBe(201);

    await page.getByRole('button', { name: 'More actions for Philippine geography' }).click();
    await page.getByRole('button', { name: 'Select more', exact: true }).click();
    const selection = page.getByRole('dialog', { name: 'Select decks' });
    await selection.getByRole('checkbox', { name: /Statistics basics/ }).check();
    await selection.getByRole('button', { name: 'Delete', exact: true }).click();
    let originalRequestId: string | null = null;
    await page.route(
      '**/api/v1/decks/deletions',
      async (route) => {
        originalRequestId = await route.request().headerValue('Idempotency-Key');
        await context.addCookies(await replacement.cookies());
        await route.abort();
      },
      { times: 1 },
    );
    const denied = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/v1/decks/deletions') &&
        response.request().method() === 'POST' &&
        response.status() === 403,
    );
    await page.getByRole('button', { name: 'Delete 2 decks', exact: true }).click();
    const refused = await denied;
    expect(originalRequestId).toBeTruthy();
    expect(await refused.request().headerValue('Idempotency-Key')).toBe(originalRequestId);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('2 decks deleted.')).toHaveCount(0);
    const replacementDecks = await (await other.request.get('/api/v1/decks')).json();
    expect(replacementDecks.items).toMatchObject([{ title: 'Replacement account deck' }]);

    const prior = await browser.newContext({ storageState: original });
    try {
      const { items } = await (await prior.request.get(`${pilot.origin}/api/v1/decks`)).json();
      expect(items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ title: 'Philippine geography' }),
          expect.objectContaining({ title: 'Statistics basics' }),
        ]),
      );
    } finally {
      await prior.close();
    }
  } finally {
    await replacement.close();
  }
});

test('a browser without randomUUID can delete and restore a deck', async ({ page, pilot }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Crypto.prototype, 'randomUUID', { value: undefined });
  });
  await page.setViewportSize({ width: 390, height: 763 });
  await seedActionDecks(page, pilot.origin);

  const more = page.getByRole('button', { name: 'More actions for Philippine geography' });
  await more.click();
  await page.getByRole('dialog', { name: 'Philippine geography' }).getByRole('button', { name: 'Delete' }).click();
  const confirmation = page.getByRole('dialog', { name: 'Delete deck?' });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole('button', { name: 'Delete deck', exact: true }).click();
  const notice = page.locator('.revue-toast').filter({ hasText: 'Deck deleted.' });
  await notice.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByText('Deck restored.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Previous deck: Philippine geography' }).click();
  await expect(more).toBeVisible();
});
