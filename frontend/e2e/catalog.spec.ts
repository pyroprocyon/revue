import { test, expect, pauseClock } from './fixtures';
import type { Page } from '@playwright/test';
import type { PublicSet } from '../src/features/catalog/application/publicContent';
import { historyCards, historySet, natureSet, reviewerGroups } from '../src/test/fixtures';

function holdResponse() {
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { ready, release };
}

async function mockReviewers(page: Page, reviewers: (PublicSet & { subject: string })[]) {
  const subjects = new Map<string, PublicSet[]>();
  for (const reviewer of reviewers) {
    const topics = subjects.get(reviewer.subject) ?? [];
    topics.push(reviewer);
    subjects.set(reviewer.subject, topics);
    await page.route(`**/api/v1/public-sets/${reviewer.setKey}`, (route) => route.fulfill({ json: reviewer }));
  }
  await page.route('**/api/v1/public-sets/catalog/subjects', (route) =>
    route.fulfill({ json: Array.from(subjects, ([subject, topics]) => ({ subject, topicCount: topics.length })) }),
  );
  await page.route('**/api/v1/public-sets?published=true*', (route) => {
    const subject = new URL(route.request().url()).searchParams.get('subject');
    expect(subject).not.toBeNull();
    return route.fulfill({ json: subjects.get(subject ?? '') ?? [] });
  });
}

test('a reviewer link names its own drawn image with a teaser after the sample question', async ({ page, pilot }) => {
  const { setKey } = (await (
    await page.request.get(`${pilot.origin}/api/v1/public-sets/tag-ulan-na`)
  ).json()) as PublicSet;
  const html = await (await page.request.get(`/sets/${setKey}`)).text();
  const image = /<meta property="og:image" content="https:\/\/[^/"]+(\/api\/v1\/public-sets\/[^"]+\.jpg)" \/>/.exec(
    html,
  );
  const alt = /<meta property="og:image:alt" content="([^"]+)" \/>/.exec(html);
  expect(image, html).not.toBeNull();
  expect(alt?.[1]).toBeTruthy();

  const response = await page.request.get(image![1]!);
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('image/jpeg');
  expect(response.headers()['cache-control']).toBe('max-age=31536000, public, immutable');
  const jpeg = await response.body();
  expect([...jpeg.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  expect(jpeg.length).toBeGreaterThan(20_000);
});

test('a fresh reviewer link uses its published summary once', async ({ page, pilot }) => {
  const { setKey, shareCode, title, description } = (await (
    await page.request.get(`${pilot.origin}/api/v1/public-sets/watawat-at-lupang-hinirang`)
  ).json()) as PublicSet;
  const { cards } = (await (
    await page.request.get(`${pilot.origin}/api/v1/public-sets/watawat-at-lupang-hinirang/demo-cards`)
  ).json()) as { cards: { question: string }[] };
  const laterQuestions = cards.slice(1).map((card) => card.question);
  const summaryReads: string[] = [];
  const summaryPaths = [`/api/v1/public-sets/${setKey}`, `/api/v1/public-sets/share/${shareCode}/summary`];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (summaryPaths.includes(path)) summaryReads.push(path);
  });
  await page.route('**/demo-cards', (route) => route.abort());
  const setList = await (await page.request.get('/sets')).text();
  expect(setList).toContain(`<li><a href="/sets/${setKey}">${title}</a>`);
  for (const path of [`/s/${shareCode}`, `/sets/${setKey}`]) {
    const firstResponse = await (await page.request.get(path)).text();
    expect(firstResponse).toContain(`<main class="crawler-text">\n<h1>${title}</h1>`);
    await page.goto(path);
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(page.locator('.crawler-text')).toHaveCount(0);
    await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content', description);
    await expect(page).toHaveTitle(`${title} · Revue`);
    const canonical = page.locator('link[rel="canonical"]');
    if (path.startsWith('/s/')) {
      await expect(canonical).toHaveCount(0);
    } else {
      await expect(canonical).toHaveAttribute('href', `https://revuetayo.com/sets/${setKey}`);
    }
    const sample = page.getByRole('region', { name: 'Sample question' });
    await expect(sample).toHaveText(/\S/);
    expect(laterQuestions).toContain((await sample.textContent())?.trim());
    await expect(page.locator('meta[name="revue:reviewer"]')).toHaveCount(0);
    expect(summaryReads).toEqual([]);
  }
});

const desktopWithStudyBenefits = { width: 1440, height: 900 };

for (const { path, phrase: expectedPhrase } of [
  { path: '/', phrase: 'Get that ‘I know this’ feeling.' },
  { path: '/sets', phrase: 'Start here' },
]) {
  test(`the crawler text at ${path} says only what the page shows`, async ({ page }) => {
    const firstResponse = await (await page.request.get(path)).text();
    const crawlerText = /<main class="crawler-text">[\s\S]*?<\/main>/.exec(firstResponse)?.[0] ?? '';
    const { phrases, links } = await page.evaluate((html) => {
      const body = new DOMParser().parseFromString(html, 'text/html').body;
      const hasOwnText = (element: Element) =>
        [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
      const elements = [...body.querySelectorAll('*')].filter(hasOwnText);
      return {
        phrases: elements
          .filter((element) => element.tagName !== 'A')
          .map((element) => element.textContent?.trim() ?? ''),
        links: elements
          .filter((element) => element.tagName === 'A')
          .map((link) => ({ label: link.textContent?.trim() ?? '', href: link.getAttribute('href') ?? '' })),
      };
    }, crawlerText);
    expect(phrases).toContain(expectedPhrase);
    expect(links).not.toHaveLength(0);

    await page.setViewportSize(desktopWithStudyBenefits);
    await page.goto(path);
    await expect(page.locator('.crawler-text')).toHaveCount(0);
    for (const phrase of phrases) {
      await expect(page.getByText(phrase, { exact: true }).filter({ visible: true }).first(), phrase).toBeVisible();
    }
    for (const { label, href } of links) {
      const insideLink = page.locator(`a[href="${href}"], a[href="${href}"] *`);
      const linkLabel = page.getByText(label, { exact: true }).and(insideLink).filter({ visible: true });
      await expect(linkLabel.first(), label).toBeVisible();
    }
  });
}

test('in-app navigation names the tab after the open page and drops the first page canonical link', async ({
  page,
  pilot,
}) => {
  const { setKey, title } = (await (
    await page.request.get(`${pilot.origin}/api/v1/public-sets/watawat-at-lupang-hinirang`)
  ).json()) as PublicSet;
  await page.goto(`/sets/${setKey}`);
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(1);

  await page.getByRole('link', { name: 'All reviewers' }).click();
  await expect(page.getByRole('heading', { name: 'Reviewers', exact: true })).toBeVisible();
  await expect(page).toHaveTitle('Reviewers · Revue');
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);

  await page.getByRole('link', { name: new RegExp(`^${title}`) }).click();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(page).toHaveTitle(`${title} · Revue`);

  await page.locator('[data-home-link]').click();
  await expect(page).toHaveURL('/');
  await expect(page).toHaveTitle('Revue');
});

async function openHistoryFromReviewers(page: Page) {
  await page.goto('/sets');
  await page.getByRole('link', { name: /^Watawat at Lupang Hinirang/ }).click();
}

test('the Browse preview keeps both study buttons pinned and Copy link tappable on iPhone', async ({ page }) => {
  const question = 'What is the highest mountain in the Philippines?';
  const reviewer = {
    ...natureSet,
    subject: 'Geography',
    description: 'Five wonders of Philippine nature, from the top of Mount Apo to the middle of the Sulu Sea.',
    saveAllowed: true,
    sampleQuestion: question,
  };
  await page.setViewportSize({ width: 390, height: 664 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockReviewers(page, [reviewer]);
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'catalog_learner' } }));
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/public-sets/totoo-ba-yan', (route) => route.fulfill({ json: reviewer }));
  await page.route('**/api/v1/public-sets/totoo-ba-yan/demo-cards', (route) =>
    route.fulfill({
      json: {
        ...historyCards,
        cards: [historyCards.cards[0]!, { ...historyCards.cards[1]!, question }, ...historyCards.cards.slice(2)],
      },
    }),
  );
  await page.route('**/api/v1/sets/2/save', (route) => route.fulfill({ json: { saved: false } }));

  await page.goto('/published?subject=Geography');
  await page.getByRole('link', { name: 'Open Totoo Ba Yan?', exact: true }).click();
  await expect(page.getByText(question, { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  const study = page.getByRole('group', { name: 'Reviewer actions' });
  await expect(study).toHaveCSS('position', 'sticky');
  const trial = study.getByRole('link', { name: 'Try 5 cards' });
  await expect(trial).toHaveCSS('background-color', 'rgb(24, 100, 171)');
  await expect(trial).toHaveCSS('background-image', /^linear-gradient\(/);
  for (const control of [
    trial,
    study.getByRole('button', { name: 'Save to Library' }),
    page.getByRole('button', { name: 'Copy link' }),
  ]) {
    await expect(control).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() =>
        control.evaluate((element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        }),
      )
      .toBe(true);
  }
  const save = study.getByRole('button', { name: 'Save to Library' });
  expect((await trial.boundingBox())!.y).toBeGreaterThan((await save.boundingBox())!.y);
  await page.setViewportSize({ width: 744, height: 1089 });
  await expect.poll(async () => (await trial.boundingBox())!.x).toBeGreaterThan((await save.boundingBox())!.x);
});

test('Sign in to save opens the form when a save finds that the session ended', async ({ page }) => {
  const reviewer = { ...historySet, subject: 'History', saveAllowed: true };
  await mockReviewers(page, [reviewer]);
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'catalog_learner' } }));
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: false } }));
  await page.route('**/api/v1/public-sets/watawat-at-lupang-hinirang', (route) => route.fulfill({ json: reviewer }));
  await page.route('**/api/v1/sets/1/save', (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 401 }) : route.fulfill({ json: { saved: false } }),
  );

  await page.goto('/published?subject=History');
  await page.locator('a[href="/sets/watawat-at-lupang-hinirang"]').filter({ visible: true }).first().click();
  await page.getByRole('button', { name: 'Save to Library' }).click();
  await page.getByRole('link', { name: 'Sign in to save' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fsets%2Fwatawat-at-lupang-hinirang$/);
});

for (const [method, notification] of [
  ['GET', 'broadcast'],
  ['POST', 'broadcast'],
  ['POST', 'delayed storage event'],
] as const) {
  test(`an older ${method} 401 cannot replace a sign-in announced by ${notification}`, async ({ page, context }) => {
    const storageEvent = notification === 'delayed storage event';
    const otherTab = storageEvent ? await context.newPage() : undefined;
    if (storageEvent) {
      await otherTab!.route('**/session-change-fixture', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
      );
      await otherTab!.goto('/session-change-fixture');
      await page.addInitScript(() => {
        window.addEventListener('storage', function holdRevision(event) {
          if (event.key !== 'revue.session-revision') return;
          event.stopImmediatePropagation();
          window.removeEventListener('storage', holdRevision);
          window.addEventListener('release-session-change', () => dispatchEvent(new StorageEvent('storage', event)), {
            once: true,
          });
          document.documentElement.dataset.sessionChange = 'held';
        });
      });
      await page.route('**/api/v1/public-sets/catalog/groups', (route) => route.fulfill({ json: reviewerGroups }));
      await mockReviewers(page, [{ ...historySet, subject: 'History', saveAllowed: true }]);
    } else {
      await page.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', {
          get() {
            throw new DOMException('Storage blocked', 'SecurityError');
          },
        });
      });
    }
    let rejectOldRequest!: () => void;
    const oldRequest = new Promise<void>((resolve) => {
      rejectOldRequest = resolve;
    });
    let markOldRequestIntercepted!: () => void;
    const oldRequestIntercepted = new Promise<void>((resolve) => {
      markOldRequestIntercepted = resolve;
    });
    let learner = 'old_learner';
    let saved = false;
    let intercepted = false;
    await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
    await page.route('**/api/v1/auth/csrf', (route) =>
      route.fulfill({ json: { token: learner, headerName: 'X-XSRF-TOKEN', username: learner } }),
    );
    await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'new_learner' } }));
    // The server would refuse these reads, and Today and sign-in would then send each other back and forth.
    for (const read of ['**/api/v1/cards/due?*', '**/api/v1/me/exams']) {
      await page.route(read, (route) => route.fulfill({ status: 503 }));
    }
    await page.route('**/api/v1/public-sets/watawat-at-lupang-hinirang', (route) =>
      route.fulfill({ json: { ...historySet, saveAllowed: true } }),
    );
    await page.route('**/api/v1/sets/1/save', async (route) => {
      if (!intercepted && route.request().method() === method) {
        intercepted = true;
        markOldRequestIntercepted();
        await oldRequest;
        await route.fulfill({ status: 401 });
      } else if (route.request().method() === 'POST') {
        saved = route.request().headers()['x-xsrf-token'] === learner;
        await route.fulfill({ status: saved ? 200 : 403, json: {} });
      } else {
        await route.fulfill({ json: { saved } });
      }
    });
    const save = page.getByRole('button', { name: 'Save to Library' });
    try {
      const initial = page.waitForResponse('**/api/v1/auth/session');
      await openHistoryFromReviewers(page);
      await initial;
      if (method === 'POST') await save.click();
      await oldRequestIntercepted;

      learner = 'new_learner';
      if (otherTab) {
        await otherTab.evaluate(() => localStorage.setItem('revue.session-revision', 'new_learner'));
        await expect(page.locator('html')).toHaveAttribute('data-session-change', 'held');
        await page.getByRole('link', { name: 'Browse', exact: true }).click();
        await page.getByRole('link', { name: 'Open History', exact: true }).click();
        await page.getByRole('link', { name: 'Open Watawat at Lupang Hinirang', exact: true }).click();
        await expect(save).toBeEnabled();
        await page.evaluate(() => dispatchEvent(new Event('release-session-change')));
      } else {
        const verified = page.waitForResponse('**/api/v1/auth/session');
        await page.evaluate(() => {
          const channel = new BroadcastChannel('revue.session-revision');
          channel.postMessage('changed');
          channel.close();
        });
        expect(await (await verified).json()).toEqual({ signedIn: true });
      }
      const rejected = page.waitForResponse(
        (response) => response.url().endsWith('/sets/1/save') && response.status() === 401,
      );
      rejectOldRequest();
      await rejected;
      await expect(save).toBeEnabled();
      if (method === 'POST') {
        const newSave = page.waitForResponse(
          (response) => response.url().endsWith('/sets/1/save') && response.request().method() === 'POST',
        );
        await save.click();
        expect((await newSave).status()).toBe(200);
        await expect(page.getByText('Saved to your Library')).toBeVisible();
      }
      if (storageEvent) {
        await page.getByRole('button', { name: 'Back', exact: true }).click();
        await expect(page).toHaveURL(/\/published\?subject=History$/);
        await page.getByRole('link', { name: 'Today', exact: true }).click();
      } else {
        await page.getByRole('link', { name: 'Revue', exact: true }).click();
      }
      await expect(page).toHaveURL(/\/today$/);
    } finally {
      rejectOldRequest();
      await otherTab?.close();
    }
  });
}

for (const returnOldCards of ['before the summary', 'after opening the trial']) {
  test(`a trial replaces conflicting cards returned ${returnOldCards}`, async ({ page }) => {
    const path = '**/api/v1/public-sets/watawat-at-lupang-hinirang';
    const summary = holdResponse();
    const oldCards = holdResponse();
    const firstReadStarted = holdResponse();
    const question = 'The updated first question?';
    const updatedCards = [
      { ...historyCards.cards[0]!, question: 'The updated trial opener?' },
      { ...historyCards.cards[1]!, question },
      ...historyCards.cards.slice(2),
    ];
    let reads = 0;
    await page.route('**/api/v1/public-sets/catalog/groups', (route) => route.fulfill({ json: reviewerGroups }));
    await page.route(path, async (route) => {
      await summary.ready;
      await route.fulfill({ json: { ...historySet, sampleQuestion: question } });
    });
    await page.route(`${path}/demo-cards`, async (route) => {
      reads += 1;
      if (reads === 1) {
        firstReadStarted.release();
        await oldCards.ready;
        await route.fulfill({ json: historyCards });
      } else {
        await route.fulfill({ json: { ...historyCards, cards: updatedCards } });
      }
    });

    try {
      await page.goto('/sets');
      await page.getByRole('link', { name: /^Watawat at Lupang Hinirang/ }).click();
      await firstReadStarted.ready;
      if (returnOldCards === 'before the summary') {
        oldCards.release();
        await expect(page.getByText(historyCards.cards[1]!.question)).toBeVisible();
      }
      summary.release();
      const tryLink = page.getByRole('link', { name: 'Try 5 cards' });
      await expect(page.getByText(question, { exact: true })).toBeVisible();
      await tryLink.click();
      await expect(page).toHaveURL(/\/try$/);
      oldCards.release();
      await expect(page.getByRole('heading', { name: 'The updated trial opener?' })).toBeVisible();
    } finally {
      summary.release();
      oldCards.release();
    }
  });
}

for (const oldStatus of [404, 500]) {
  test(`a restored trial rechecks after an earlier card request returns ${oldStatus}`, async ({ page }) => {
    const path = '**/api/v1/public-sets/watawat-at-lupang-hinirang';
    const summary = holdResponse();
    const oldWithdrawal = holdResponse();
    const restoredCards = holdResponse();
    let reads = 0;
    const question = historyCards.cards[1]!.question;
    await page.route('**/api/v1/public-sets/catalog/groups', (route) => route.fulfill({ json: reviewerGroups }));
    await page.route(path, async (route) => {
      await summary.ready;
      await route.fulfill({ json: { ...historySet, title: 'Detailed preview', sampleQuestion: question } });
    });
    await page.route(`${path}/demo-cards`, async (route) => {
      const read = ++reads;
      if (read === 2) await oldWithdrawal.ready;
      if (read <= 2) {
        await route.fulfill({ status: read === 1 ? 404 : oldStatus });
        return;
      }
      await restoredCards.ready;
      await route.fulfill({ json: historyCards });
    });

    try {
      await page.goto('/sets');
      const preview = page.getByRole('link', { name: /^Watawat at Lupang Hinirang/ });
      const disabledTry = page.getByRole('button', { name: 'Try 5 cards' });
      await preview.click();
      await expect(disabledTry).toBeDisabled();
      await page.goBack();
      await preview.click();
      await expect.poll(() => reads).toBe(2);
      summary.release();
      await expect(page.getByRole('heading', { name: 'Detailed preview' })).toBeVisible();
      await expect(disabledTry).toBeDisabled();
      oldWithdrawal.release();
      await expect.poll(() => reads).toBe(3);
      await expect(disabledTry).toBeDisabled();
      restoredCards.release();
      await expect(page.getByText(question, { exact: true })).toBeVisible();
      await page.getByRole('link', { name: 'Try 5 cards' }).click();
      await expect(page.getByRole('heading', { name: historyCards.cards[0]!.question })).toBeVisible();
    } finally {
      summary.release();
      oldWithdrawal.release();
      restoredCards.release();
    }
  });
}

for (const withdrawal of ['an unavailable summary', 'a missing reviewer']) {
  test(`Forward waits for fresh cards after the preview reports ${withdrawal}`, async ({ page }) => {
    const path = '**/api/v1/public-sets/watawat-at-lupang-hinirang';
    const updatedTrial = holdResponse();
    const latestTrial = holdResponse();
    const question = 'The updated first question?';
    const cards = [{ ...historyCards.cards[0]!, question }, ...historyCards.cards.slice(1)];
    let reads = 0;
    let withdrawn = false;
    await page.route(path, (route) => {
      if (withdrawn && withdrawal === 'a missing reviewer') return route.fulfill({ status: 404 });
      return route.fulfill({
        json: {
          ...historySet,
          title: withdrawn ? 'Withdrawn reviewer' : historySet.title,
          trialAvailable: !withdrawn,
          cardCount: withdrawn ? 4 : historySet.cardCount,
          sampleQuestion: withdrawn ? undefined : question,
        },
      });
    });
    await page.route(`${path}/demo-cards`, async (route) => {
      const read = ++reads;
      if (read === 1) return route.fulfill({ json: historyCards });
      if (read === 2) {
        await updatedTrial.ready;
        return route.fulfill({ json: { ...historyCards, cards } });
      }
      await latestTrial.ready;
      return route.fulfill({ status: 404 });
    });

    try {
      await page.goto('/sets/watawat-at-lupang-hinirang/try');
      await expect(page.getByRole('heading', { name: historyCards.cards[0]!.question })).toBeVisible();
      await page.getByRole('button', { name: 'Exit trial' }).click();
      await expect(page.getByText(question, { exact: true })).toBeVisible();
      await expect.poll(() => reads).toBe(2);
      await page.getByRole('link', { name: 'Try 5 cards' }).click();
      updatedTrial.release();
      await expect(page.getByRole('heading', { name: question })).toBeVisible();

      withdrawn = true;
      await page.goBack();
      if (withdrawal === 'a missing reviewer') {
        await expect(page.getByRole('heading', { name: 'This reviewer isn’t available right now' })).toBeVisible();
      } else {
        await expect(page.getByRole('heading', { name: 'Withdrawn reviewer' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Try 5 cards' })).toBeDisabled();
      }
      await page.goForward();
      await expect(page).toHaveURL(/\/try$/);
      await expect(page.getByText('Loading the cards…')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Show answer' })).toHaveCount(0);
      latestTrial.release();
      await expect(page.getByRole('heading', { name: 'The 5-card trial isn’t available right now' })).toBeVisible();
    } finally {
      updatedTrial.release();
      latestTrial.release();
    }
  });
}

test('a delayed summary cannot re-enable a trial withdrawn during the same preview', async ({ page }) => {
  const path = '**/api/v1/public-sets/watawat-at-lupang-hinirang';
  let releaseSummary!: () => void;
  const summary = new Promise<void>((resolve) => {
    releaseSummary = resolve;
  });
  await page.route('**/api/v1/public-sets/catalog/groups', (route) => route.fulfill({ json: reviewerGroups }));
  await page.route(path, async (route) => {
    await summary;
    await route.fulfill({
      json: { ...historySet, title: 'Detailed preview', sampleQuestion: 'A withdrawn question?' },
    });
  });
  await page.route(`${path}/demo-cards`, (route) => route.fulfill({ status: 404 }));

  try {
    await page.goto('/sets');
    await page.getByRole('link', { name: /^Watawat at Lupang Hinirang/ }).click();
    await expect(page.getByRole('button', { name: 'Try 5 cards' })).toBeDisabled();
    releaseSummary();
    await expect(page.getByRole('heading', { name: 'Detailed preview' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try 5 cards' })).toBeDisabled();
    await expect(page.getByText('A withdrawn question?')).toHaveCount(0);
  } finally {
    releaseSummary();
  }
});

test('a successful trial opens after the device clock moves backward', async ({ page }) => {
  const path = '**/api/v1/public-sets/watawat-at-lupang-hinirang';
  await page.clock.setFixedTime(new Date('2026-01-15T12:00:00Z'));
  let releaseCards!: () => void;
  const cards = new Promise<void>((resolve) => {
    releaseCards = resolve;
  });
  await page.route(path, (route) => route.fulfill({ json: { ...historySet, sampleQuestion: 'Preview question?' } }));
  await page.route(`${path}/demo-cards`, async (route) => {
    await cards;
    await route.fulfill({ json: historyCards });
  });

  try {
    await openHistoryFromReviewers(page);
    await expect(page.getByText('Preview question?')).toBeVisible();
    await page.clock.setFixedTime(new Date('2026-01-15T11:55:00Z'));
    await page.getByRole('link', { name: 'Try 5 cards' }).click();
    releaseCards();
    const question = page.getByRole('heading', { name: historyCards.cards[0]!.question });
    await expect(question).toBeVisible();
    await page.reload();
    await expect(question).toBeVisible();
  } finally {
    releaseCards();
  }
});

test('a slow preview keeps its sample label and study actions in place', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  let showSample!: () => void;
  let showMembership!: () => void;
  const sampleResponse = new Promise<void>((resolve) => {
    showSample = resolve;
  });
  const membershipResponse = new Promise<void>((resolve) => {
    showMembership = resolve;
  });
  const question = historyCards.cards[1]!.question;
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/public-sets/watawat-at-lupang-hinirang', (route) =>
    route.fulfill({ json: { ...historySet, saveAllowed: true } }),
  );
  await page.route('**/api/v1/public-sets/watawat-at-lupang-hinirang/demo-cards', async (route) => {
    await sampleResponse;
    await route.fulfill({ json: historyCards });
  });
  await page.route('**/api/v1/sets/1/save', async (route) => {
    await membershipResponse;
    await route.fulfill({ json: { saved: false } });
  });
  const sample = page.getByRole('heading', { name: 'Sample question' });
  const actions = page.getByRole('group', { name: 'Reviewer actions' });
  const trial = actions.getByRole('link', { name: 'Try 5 cards' });
  const save = actions.getByRole('button', { name: 'Save to Library' });
  const copy = page.getByRole('button', { name: 'Copy link' });
  const slots = page.locator('[data-loading-slot="sample"], [data-loading-slot="save"]');
  const indicators = slots.locator('[data-loading-indicator]');
  try {
    await page.goto('/sets');
    await page.getByRole('link', { name: /^Watawat at Lupang Hinirang/ }).focus();
    await pauseClock(page);
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => {
        await page.clock.runFor(17);
        return slots.count();
      })
      .toBe(2);
    await expect(trial).toBeVisible();
    await expect(slots.locator('.loading-bar')).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    const initialActions = await actions.boundingBox();
    await page.clock.fastForward(400);
    await expect(indicators).toHaveCount(2);
    await expect(sample).toBeVisible();
    await expect(save).toHaveCount(0);
    const initialSample = await sample.boundingBox();
    await expect(copy).toBeHidden();
    expect(await actions.boundingBox()).toEqual(initialActions);

    await page.clock.resume();
    showSample();
    await expect(page.getByText(question, { exact: true })).toBeVisible();
    await expect(indicators).toHaveCount(1);
    expect(await sample.boundingBox()).toEqual(initialSample);
    expect(await actions.boundingBox()).toEqual(initialActions);
    await expect(copy).toBeVisible();
    showMembership();
    await expect(save).toBeEnabled();
    await expect(indicators).toHaveCount(0);
    expect(await actions.boundingBox()).toEqual(initialActions);
  } finally {
    showSample();
    showMembership();
  }
});

test('a long preview sample fits its card and keeps Copy link in place when the trial loads', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const question =
    '“Nag-heart siya sa story ko. May gusto to sakin.” “Beh, delulu ka na naman.” Anong ibig sabihin ng tropa mo?';
  const trial = holdResponse();
  await page.route('**/api/v1/public-sets/watawat-at-lupang-hinirang', (route) =>
    route.fulfill({ json: { ...historySet, sampleQuestion: question } }),
  );
  await page.route('**/api/v1/public-sets/watawat-at-lupang-hinirang/demo-cards', async (route) => {
    await trial.ready;
    await route.fulfill({
      json: {
        ...historyCards,
        cards: [historyCards.cards[0]!, { ...historyCards.cards[1]!, question }, ...historyCards.cards.slice(2)],
      },
    });
  });

  try {
    await page.goto('/sets');
    await page.getByRole('link', { name: /^Watawat at Lupang Hinirang/ }).click();
    const sample = page.getByRole('region', { name: 'Sample question' });
    await expect(sample).toHaveText(question);
    await page.evaluate(() => document.fonts.ready);
    expect(await sample.evaluate((area) => area.scrollHeight - area.clientHeight)).toBeLessThanOrEqual(1);
    const copy = page.getByRole('button', { name: 'Copy link' });
    await copy.focus();
    const initialCopy = await copy.boundingBox();

    trial.release();
    await expect(page.locator('[data-loading-slot="trial-availability"]')).toHaveCount(0);
    await expect(sample).toHaveText(question);
    expect(await copy.boundingBox()).toEqual(initialCopy);
    await expect(copy).toBeFocused();
  } finally {
    trial.release();
  }
});

for (const viewport of [
  { width: 390, height: 763 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
]) {
  test(`a long trial fallback lays out sharing once at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const question = 'Explain the significance of this event and describe its consequences. '.repeat(8).slice(0, 500);
    const trial = holdResponse();
    await page.route('**/api/v1/public-sets/watawat-at-lupang-hinirang', (route) =>
      route.fulfill({ json: { ...historySet, sampleQuestion: undefined } }),
    );
    await page.route('**/api/v1/public-sets/watawat-at-lupang-hinirang/demo-cards', async (route) => {
      await trial.ready;
      await route.fulfill({
        json: {
          ...historyCards,
          cards: [historyCards.cards[0]!, { ...historyCards.cards[1]!, question }, ...historyCards.cards.slice(2)],
        },
      });
    });
    try {
      await page.goto('/sets');
      await page.getByRole('link', { name: /^Watawat at Lupang Hinirang/ }).click();
      await expect(page.locator('[data-loading-slot="sample"]')).toBeVisible();
      const copy = page.getByRole('button', { name: 'Copy link' });
      await expect(copy).toBeHidden();
      trial.release();
      const sample = page.getByRole('region', { name: 'Sample question' });
      await expect(sample).toHaveText(question.trimEnd());
      await expect(copy).toBeVisible();
      expect(await sample.evaluate((area) => area.scrollHeight - area.clientHeight)).toBeLessThanOrEqual(1);
    } finally {
      trial.release();
    }
  });
}

const publicList = [
  {
    group: 'Start here',
    reviewers: [
      ['tag-ulan-na', 'cloud-rain-wind'],
      ['totoo-ba-yan', 'leaf'],
      ['watawat-at-lupang-hinirang', 'flag'],
    ],
  },
  {
    group: 'Pinoy Tambayan',
    reviewers: [
      ['bugtong-bugtong', 'puzzle'],
      ['gets-mo-ba-ang-gc', 'message-circle'],
      ['hulaan-ang-kanta', 'music'],
      ['ikaw-ang-ref', 'whistle'],
      ['may-discount-ka-ba', 'id-card'],
    ],
  },
  {
    group: 'Practical Math',
    reviewers: [
      ['aabot-pa-ba', 'clock'],
      ['kasya-ba', 'wallet'],
      ['magkano-ambag-ko', 'hand-coins'],
      ['sulit-ba-yung-promo', 'ticket-percent'],
    ],
  },
] as const;

test('the public list groups every reviewer with its own icon, across previews and reloads', async ({ page }) => {
  await page.goto('/sets');
  for (const { group, reviewers } of publicList) {
    const rows = page.getByRole('region', { name: group, exact: true }).getByRole('link');
    await expect(rows).toHaveCount(reviewers.length);
    for (const [index, [key, icon]] of reviewers.entries()) {
      await expect(rows.nth(index)).toHaveAttribute('href', `/sets/${key}`);
      await expect(rows.nth(index).locator(`.collection-icon svg.lucide-${icon}`)).toBeVisible();
    }
  }
  const links = page.getByRole('main').getByRole('list').getByRole('link');
  const iconBackgrounds = await links.locator('.collection-icon').evaluateAll((icons) => {
    return icons.map((icon) => getComputedStyle(icon).backgroundColor);
  });
  expect(new Set(iconBackgrounds).size).toBe(1);

  const hrefs = () => links.evaluateAll((items) => items.map((item) => item.getAttribute('href')));
  const listed = await hrefs();
  await links.filter({ hasText: 'Tag-ulan Na' }).click();
  await expect(page.getByRole('heading', { name: 'Tag-ulan Na', exact: true })).toBeVisible();
  await expect(page.locator('.set-detail-header svg.lucide-cloud-rain-wind')).toBeVisible();
  await page.goBack();
  await expect.poll(hrefs).toEqual(listed);
  await page.reload();
  await expect.poll(hrefs).toEqual(listed);
});

test('Back returns to the last reviewer tile in the first frame, without sliding down the list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/sets');
  const lastTile = page.getByRole('main').getByRole('list').getByRole('link').last();
  await lastTile.scrollIntoViewIfNeeded();
  const position = await page.evaluate(() => scrollY);
  expect(position).toBeGreaterThan(0);
  await lastTile.click();
  await expect(page.getByRole('link', { name: 'Try 5 cards' })).toBeVisible();
  const firstListFrame = page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        function observeFrame() {
          if (document.querySelector('.reviewer-tile')) resolve(scrollY);
          else requestAnimationFrame(observeFrame);
        }
        requestAnimationFrame(observeFrame);
      }),
  );
  await page.goBack();
  expect(Math.abs((await firstListFrame) - position)).toBeLessThanOrEqual(1);
});

for (const { width, height, textSize = 100, columns } of [
  { width: 320, height: 568, columns: 1 },
  { width: 390, height: 763, textSize: 200, columns: 1 },
  { width: 744, height: 1089, columns: 3 },
  { width: 1376, height: 988, columns: 3 },
]) {
  test(`reviewer tiles fit at ${width}px with ${textSize}% text`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/sets');
    await page.addStyleTag({ content: `html { font-size: ${textSize}%; }` });
    const tiles = page.getByRole('main').getByRole('list').getByRole('link');
    await expect(tiles.first()).toBeVisible();
    const clipped = await tiles.evaluateAll(
      (links) =>
        links.filter((link) => link.scrollWidth > link.clientWidth || link.getBoundingClientRect().height < 48).length,
    );
    expect(clipped).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const tileEdges = await page
      .getByRole('region', { name: 'Start here' })
      .getByRole('listitem')
      .evaluateAll((tiles) => tiles.map((tile) => Math.round(tile.getBoundingClientRect().left)));
    expect(new Set(tileEdges).size).toBe(columns);
  });
}

for (const width of [744, 1133, 1376]) {
  test(`no row of reviewer tiles leaves a hole at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1137 });
    await page.goto('/sets');
    for (const { group } of publicList) {
      const list = page.getByRole('region', { name: group }).getByRole('list');
      const emptyAtTheEnd = await list.evaluate((row) => {
        const listEnd = row.getBoundingClientRect().right;
        const rowEnds = new Map<number, number>();
        for (const tile of row.children) {
          const { top, right } = tile.getBoundingClientRect();
          rowEnds.set(Math.round(top), Math.max(right, rowEnds.get(Math.round(top)) ?? 0));
        }
        return Math.max(...[...rowEnds.values()].map((rowEnd) => listEnd - rowEnd));
      });
      expect(emptyAtTheEnd, group).toBeLessThan(1);
    }
  });
}

test('two reviewers keep the tile width of a full row on a wide screen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/v1/public-sets/catalog/groups', (route) => route.fulfill({ json: reviewerGroups }));
  await page.goto('/sets');
  const list = page.getByRole('main').getByRole('list');
  await expect(list.getByRole('listitem')).toHaveCount(2);
  const row = (await list.boundingBox())!;
  for (const tile of await list.getByRole('listitem').all())
    expect((await tile.boundingBox())!.width / row.width).toBeLessThan(0.34);
});

for (const layout of ['stack'] as const) {
  test(`returning to a topic ${layout} restores selection and scroll before the first rendered frame`, async ({
    page,
  }) => {
    const reviewers = Array.from({ length: 20 }, (_, index) => ({
      ...natureSet,
      setKey: `biology-${index}`,
      title: `Biology reviewer ${index}`,
      subject: 'Biology',
    }));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
    await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'catalog_learner' } }));
    await mockReviewers(page, reviewers);
    await page.route('**/api/v1/public-sets/biology-17', (route) => route.fulfill({ json: reviewers[17] }));
    await page.goto('/published?subject=Biology');
    await expect(page.getByRole('heading', { level: 1, name: 'Biology' })).toBeVisible();
    const topic = page.getByRole('link', { name: 'Open Biology reviewer 17', exact: true });
    const first = page.getByRole('link', { name: 'Open Biology reviewer 0', exact: true });
    await expect(first).toBeVisible();
    await first.focus();
    for (let index = 1; index <= 17; index++) {
      await page.keyboard.press('ArrowDown');
      await expect(page.getByRole('link', { name: `Open Biology reviewer ${index}`, exact: true })).toBeFocused();
    }
    const position = await page.evaluate(() => scrollY);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Biology reviewer 17' })).toBeVisible();

    const firstCatalogFrame = page.evaluate(
      () =>
        new Promise<{ scrollY: number; focused: boolean; paused: boolean }>((resolve) => {
          function observeFrame() {
            const topicLink = document.querySelector('a[data-library-deck="biology-17"]');
            if (topicLink)
              resolve({
                scrollY,
                focused: topicLink === document.activeElement,
                paused: topicLink.closest('[inert]') !== null,
              });
            else requestAnimationFrame(observeFrame);
          }
          requestAnimationFrame(observeFrame);
        }),
    );
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    const restored = await firstCatalogFrame;
    expect(Math.abs(restored.scrollY - position)).toBeLessThanOrEqual(1);
    if (!restored.paused) expect(restored.focused).toBe(true);
    await expect(topic).toBeFocused();
  });
}

for (const [layout, moveFocus] of [
  ['phone stack', false],
  ['phone stack', true],
] as const) {
  test(`retiring a restored topic in ${layout} keeps focus usable (focus moved: ${moveFocus})`, async ({ page }) => {
    const retired = { ...natureSet, setKey: 'retired-topic', title: 'Retired topic', subject: 'Biology' };
    const remaining = { ...natureSet, setKey: 'remaining-topic', title: 'Remaining topic', subject: 'Biology' };
    let finishRefresh!: () => void;
    const refreshing = new Promise<void>((resolve) => {
      finishRefresh = resolve;
    });
    let requests = 0;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
    await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'catalog_learner' } }));
    await mockReviewers(page, [retired, remaining]);
    await page.route('**/api/v1/public-sets?published=true*', async (route) => {
      if (++requests === 1) return route.fulfill({ json: [retired, remaining] });
      await refreshing;
      return route.fulfill({ json: [remaining] });
    });
    await page.route('**/api/v1/public-sets/retired-topic', (route) => route.fulfill({ json: retired }));
    const start = Date.now();
    await page.clock.setFixedTime(start);
    await page.goto('/published?subject=Biology');
    const topics = page.getByRole('region', { name: 'Topics' });
    const retiredLink = topics.getByRole('link', { name: 'Open Retired topic' });
    await retiredLink.click();
    await expect(page.getByRole('heading', { name: 'Retired topic', exact: true })).toBeVisible();
    await page.clock.setFixedTime(start + 61_000);
    await page.getByRole('button', { name: 'Back', exact: true }).click();

    const search = page.getByRole('searchbox', { name: 'Search topics' });
    try {
      await expect(retiredLink).toBeFocused();
      if (moveFocus) await search.focus();
    } finally {
      finishRefresh();
    }
    await expect(retiredLink).toHaveCount(0);
    await expect(moveFocus ? search : topics.getByRole('link', { name: 'Open Remaining topic' })).toBeFocused();
  });
}

for (const [layout, focus] of [
  ['phone stack', 'Search'],
  ['phone stack', 'next topic'],
] as const) {
  test(`retiring an earlier topic in ${layout} preserves selection and focus on ${focus}`, async ({ page }) => {
    const reviewers = ['Anatomy', 'Botany', 'Cells', 'DNA'].map((title) => ({
      ...natureSet,
      setKey: title.toLowerCase(),
      title,
      subject: 'Biology',
    }));
    let finishRefresh!: () => void;
    const refreshing = new Promise<void>((resolve) => {
      finishRefresh = resolve;
    });
    let requests = 0;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
    await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'catalog_learner' } }));
    await mockReviewers(page, reviewers);
    await page.route('**/api/v1/public-sets?published=true*', async (route) => {
      if (++requests === 1) return route.fulfill({ json: reviewers });
      await refreshing;
      return route.fulfill({ json: reviewers.slice(1) });
    });
    await page.route('**/api/v1/public-sets/botany', (route) => route.fulfill({ json: reviewers[1] }));
    const start = Date.now();
    await page.clock.setFixedTime(start);
    await page.goto('/published?subject=Biology');
    const topics = page.getByRole('region', { name: 'Topics' });
    const botany = topics.getByRole('link', { name: 'Open Botany', exact: true });
    const cells = topics.getByRole('link', { name: 'Open Cells', exact: true });
    const search = page.getByRole('searchbox', { name: 'Search topics' });
    await topics.getByRole('link', { name: 'Open Anatomy', exact: true }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(botany).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Botany', exact: true, level: 1 })).toBeVisible();
    await page.clock.setFixedTime(start + 61_000);
    await page.getByRole('button', { name: 'Back', exact: true }).click();

    try {
      await expect(botany).toBeFocused();
      await expect(topics.getByText('Anatomy', { exact: true }).first()).toBeAttached();
      if (focus === 'Search') await search.focus();
      if (focus === 'next topic') {
        await page.keyboard.press('ArrowDown');
        await expect(cells).toBeFocused();
      }
    } finally {
      finishRefresh();
    }
    const selected = focus === 'next topic' ? cells : botany;
    await expect(topics.getByText('Anatomy', { exact: true })).toHaveCount(0);
    await expect(selected).toBeInViewport();
    await expect(focus === 'Search' ? search : selected).toBeFocused();
    if (focus !== 'Search') {
      await page.keyboard.press('ArrowDown');
      const nextTopic = focus === 'next topic' ? 'DNA' : 'Cells';
      await expect(topics.getByRole('link', { name: `Open ${nextTopic}` })).toBeFocused();
    }
  });
}

test('the phone topic stack follows the visible snap when selection observations are delayed', async ({ page }) => {
  const titles = ['Bugtong-Bugtong', 'Defense Mo Bukas', 'Gets Mo Ba Yung Chat?', 'Hulaan ang Kanta', 'Ikaw ang Ref!'];
  await page.setViewportSize({ width: 412, height: 768 });
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'catalog_learner' } }));
  await mockReviewers(
    page,
    titles.map((title, index) => ({ ...historySet, title, setKey: `topic-${index}`, subject: 'Pinoy Tambayan' })),
  );
  await page.addInitScript(() => {
    const Observer = window.IntersectionObserver;
    window.IntersectionObserver = class extends Observer {
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        super((entries, observer) => {
          if (options?.root instanceof Element && options.root.hasAttribute('data-delay-selection')) return;
          callback(entries, observer);
        }, options);
      }
    };
  });
  await page.goto('/published?subject=Pinoy+Tambayan');
  const topics = page.getByRole('region', { name: 'Topics' });
  const scroller = topics.locator('.deck-carousel-scroller');
  await expect(topics.getByRole('link', { name: 'Open Bugtong-Bugtong' })).toBeVisible();
  const scrollToTopic = (index: number, delaySelection: boolean) =>
    scroller.evaluate(
      (element, options) => {
        const step = element.querySelector('.deck-carousel-snap-points > div')!.getBoundingClientRect().height;
        element.toggleAttribute('data-delay-selection', options.delaySelection);
        element.scrollTo({ top: options.index * step, behavior: 'instant' });
      },
      { index, delaySelection },
    );
  await scrollToTopic(2, false);
  await expect(topics.getByRole('link', { name: 'Open Gets Mo Ba Yung Chat?' })).toBeVisible();
  await scrollToTopic(3, true);
  const next = topics.getByRole('link', { name: 'Open Hulaan ang Kanta' });
  await expect(next.getByRole('heading')).toBeInViewport({ ratio: 1 });
  await expect(topics.getByRole('button', { name: 'Next topic: Ikaw ang Ref!' })).toBeInViewport({ ratio: 1 });
});

test('the subject stack shows a topic count on the front card only and reaches every subject', async ({ page }) => {
  const reviewers = Array.from({ length: 12 }, (_, index) => ({
    ...natureSet,
    setKey: `topic-${index}`,
    title: `Topic ${index}`,
    subject: `Subject ${String(index).padStart(2, '0')}`,
  }));
  reviewers.push({ ...reviewers[0], setKey: 'second-topic', title: 'A second topic' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'catalog_learner' } }));
  await mockReviewers(page, reviewers);
  await page.goto('/published');

  const stack = page.getByRole('region', { name: 'Subjects' });
  const first = stack.getByRole('link', { name: 'Open Subject 00' });
  await expect(first).toHaveAccessibleDescription('2 topics');
  const next = stack.getByRole('button', { name: 'Next subject: Subject 01' });
  await expect(next).toHaveAccessibleDescription('1 topic');
  const nextCard = stack.locator('.deck-carousel-preview-art').filter({ hasText: 'Subject 01' });
  await expect(nextCard).toBeInViewport();
  await expect(nextCard).toHaveText('Subject 01');
  await expect(stack.getByText(/of 12/)).toHaveCount(0);

  await first.focus();
  for (let number = 1; number < 12; number += 1) {
    await page.keyboard.press('ArrowDown');
    const subject = stack.getByRole('link', { name: `Open Subject ${String(number).padStart(2, '0')}` });
    await expect(subject).toBeFocused();
    await expect(subject).toHaveAccessibleDescription('1 topic');
  }
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: /Topic 11/ })).toBeVisible();
  await page.getByRole('link', { name: 'Reviewers', exact: true }).click();
  await expect(stack.getByRole('link', { name: 'Open Subject 11' })).toBeFocused();

  await page.setViewportSize({ width: 390, height: 400 });
  await page.reload();
  await next.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await next.click();
  await expect(stack.getByRole('link', { name: 'Open Subject 01' })).toBeVisible();
});

for (const layout of ['stack'] as const) {
  test(`the topic ${layout} fetches more near the end and searches the whole subject`, async ({ page }) => {
    const biology = { ...historySet, subject: 'Biology', title: 'Cell Biology' };
    const anatomy = { ...natureSet, subject: 'Biology', title: 'Human Anatomy' };
    const firstPage = [
      biology,
      ...Array.from({ length: 15 }, (_, index) => ({
        ...biology,
        title: `Practice topic ${index + 1}`,
        setKey: `practice-topic-${index + 1}`,
      })),
    ];
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
    await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'catalog_learner' } }));
    await page.route('**/api/v1/decks', (route) => route.fulfill({ json: { items: [] } }));
    await page.route('**/api/v1/me/saved-sets?*', (route) =>
      route.fulfill({
        json: {
          items: [{ ...biology, id: '7', reviewsPaused: false }],
          nextCursor: null,
          counts: { active: 1, paused: 0 },
        },
      }),
    );
    let keyReads = 0;
    await page.route('**/api/v1/me/saved-sets/keys', (route) => {
      keyReads++;
      return route.fulfill({ json: [biology.setKey] });
    });
    await mockReviewers(page, [...firstPage, anatomy]);
    const reads: { after: string | null; search: string | null }[] = [];
    let failSecondPage!: () => void;
    const pending = new Promise<void>((resolve) => {
      failSecondPage = resolve;
    });
    let nextPageReads = 0;
    await page.route('**/api/v1/public-sets?published=true*', async (route) => {
      const params = new URL(route.request().url()).searchParams;
      expect(params.get('subject')).toBe('Biology');
      const after = params.get('after');
      const search = params.get('q');
      reads.push({ after, search });
      if (search === 'Anatomy') {
        await route.fulfill({ json: [anatomy] });
      } else if (!after) {
        await route.fulfill({ json: firstPage, headers: { 'X-Next-Cursor': 'second-page' } });
      } else if (++nextPageReads === 1) {
        await pending;
        await route.fulfill({ status: 500 });
      } else {
        await route.fulfill({ json: [anatomy] });
      }
    });

    try {
      await page.goto('/library?shelf=saved');
      await expect(page.getByRole('link', { name: 'Open Cell Biology' })).toBeVisible();
      await page.getByRole('link', { name: 'Browse' }).click();
      const subject = page.getByRole('link', { name: 'Open Biology' });
      await expect(subject).toHaveAccessibleDescription('17 topics');
      expect(reads).toEqual([]);
      await subject.click();

      const first = page.getByRole('link', { name: 'Open Cell Biology' });
      await expect(first.getByText('Saved', { exact: true })).toBeVisible();
      expect(keyReads).toBe(0);
      const search = page.getByRole('searchbox', { name: 'Search topics' });
      await search.fill('Anatomy');
      const last = page.getByRole('link', { name: 'Open Human Anatomy' });
      await expect(last).toBeVisible();
      expect(reads).toEqual([
        { after: null, search: null },
        { after: null, search: 'Anatomy' },
      ]);
      await search.fill('');
      await expect(first).toBeVisible();

      const nearEnd = page.getByRole('link', { name: 'Open Practice topic 14', exact: true });
      await first.focus();
      for (let index = 1; index <= 14; index++) {
        await page.keyboard.press('ArrowDown');
        await expect(page.getByRole('link', { name: `Open Practice topic ${index}`, exact: true })).toBeFocused();
      }
      await expect.poll(() => nextPageReads).toBe(1);
      await expect(nearEnd).toBeVisible();
      failSecondPage();
      await expect(page.getByRole('alert')).toContainText('Topics couldn’t load');
      await expect(nearEnd).toBeVisible();
      await page.getByRole('button', { name: 'Try again' }).click();
      await expect(page.getByRole('alert')).toHaveCount(0);
      await nearEnd.focus();
      await page.keyboard.press('ArrowDown');
      await expect(page.getByRole('link', { name: 'Open Practice topic 15', exact: true })).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(last).toBeFocused();
      await expect(last).toBeVisible();
      expect(nextPageReads).toBe(2);
    } finally {
      failSecondPage();
    }
  });
}

test('wide Reviewers list subjects beside the selected subject’s reviewers', async ({ page }) => {
  const biology = { ...historySet, title: 'Cell Biology Basics', subject: 'Biology' };
  const computing = { ...natureSet, title: 'Data structures', subject: 'Computing' };
  const algorithms = { ...computing, setKey: 'algorithms', title: 'Algorithms' };
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'catalog_learner' } }));
  await mockReviewers(page, [biology, computing, algorithms]);
  await page.route('**/api/v1/me/saved-sets/keys', (route) => route.fulfill({ json: [algorithms.setKey] }));
  await page.goto('/published');

  const subjects = page.getByRole('list', { name: 'Subjects' });
  const biologyRow = subjects.getByRole('button', { name: /^Biology/ });
  const computingRow = subjects.getByRole('button', { name: /^Computing/ });
  await expect(page.getByRole('searchbox', { name: 'Search subjects' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Collection layout' })).toHaveCount(0);
  await expect(biologyRow).toHaveAttribute('aria-pressed', 'true');
  await expect(biologyRow).toContainText('1 topic');
  await expect(computingRow).toContainText('2 topics');
  await expect(page.getByRole('region', { name: 'Biology', exact: true })).toBeVisible();

  const subjectSearch = page.getByRole('searchbox', { name: 'Search subjects' });
  await subjectSearch.fill('comp');
  await expect(biologyRow).toHaveCount(0);
  await computingRow.click();
  await expect(page).toHaveURL(/subject=Computing/);
  await expect(page).toHaveURL(/subjectSearch=comp/);
  await expect(page).not.toHaveURL(/[?&]q=/);
  await expect(subjectSearch).toHaveValue('comp');
  await subjectSearch.clear();
  await expect(biologyRow).toBeVisible();
  await expect(computingRow).toHaveAttribute('aria-pressed', 'true');
  const topics = page.getByRole('list', { name: 'Topics' });
  const dataStructures = topics.getByRole('link', { name: /Data structures/ });
  const algorithmsLink = topics.getByRole('link', { name: /Algorithms/ });
  await expect(algorithmsLink.getByText('Saved', { exact: true })).toBeVisible();
  await expect(dataStructures.getByText('Saved', { exact: true })).toHaveCount(0);

  await dataStructures.click();
  await expect(page.getByRole('heading', { name: 'Data structures', level: 1 })).toBeVisible();
  await page.goBack();
  await expect(computingRow).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1280);
});

test('wide Reviewers keep the subject list when a link carries a phone topic search', async ({ page }) => {
  const biology = { ...historySet, title: 'Cell Biology Basics', subject: 'Biology' };
  const computing = { ...natureSet, title: 'Data structures', subject: 'Computing' };
  await page.setViewportSize({ width: 744, height: 1089 });
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'catalog_learner' } }));
  await mockReviewers(page, [biology, computing]);
  await page.goto('/published?subject=Biology&q=cell');

  const subjects = page.getByRole('list', { name: 'Subjects' });
  await expect(page.getByRole('searchbox', { name: 'Search subjects' })).toHaveValue('');
  await expect(subjects.getByRole('button', { name: /^Biology/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(subjects.getByRole('button', { name: /^Computing/ })).toBeVisible();
  await expect(page.getByText(/^No subjects match/)).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 763 });
  await expect(page.getByRole('searchbox', { name: 'Search topics' })).toHaveValue('cell');
});
