import type { Locator, Page, Request } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  test,
  expect,
  lowercaseOffsetBelowMiddle,
  openAccount,
  openAnswerField,
  moveClockPastSessionReuse,
  openSignup,
  skipRecoveryEmail,
  revealAndCheckTapsOnMissed,
  waitForCardTurn,
  PASSWORD,
} from './fixtures';
import { historyCards, historySet } from '../src/test/fixtures';
import { SIGNED_IN_HINT_KEY } from '../src/shared/navigation/signedInHint';

test('practice preview arranges the sample and actions for phone, tablet and desktop', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: async () => {} });
  });
  await page.setViewportSize({ width: 640, height: 900 });
  await page.goto('/sets/watawat-at-lupang-hinirang');
  const trial = page.getByRole('link', { name: 'Try 5 cards' });
  const dock = page.getByRole('group', { name: 'Reviewer actions' });
  const description = page.getByText(/Bakit June 12, hindi July 4\?/);
  const sample = page.getByRole('heading', { name: 'Sample question' });
  const share = page.getByRole('button', { name: 'Share', exact: true });
  const copy = page.getByRole('button', { name: 'Copy link' });
  await expect(page.getByText('Trial progress and ratings aren’t saved.')).toHaveCount(0);
  await expect(sample).toBeVisible();
  await expect(trial).toHaveCSS('background-image', /^linear-gradient\(/);
  await expect(dock).toHaveCSS('backdrop-filter', 'none');
  await expect(dock).toHaveCSS('border-top-width', '0px');
  await expect(dock).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(dock).toHaveCSS('box-shadow', 'none');
  await page.evaluate(() => document.fonts.ready);

  const tabletTrial = (await trial.boundingBox())!;
  const tabletSample = (await sample.boundingBox())!;
  const tabletDescription = (await description.boundingBox())!;
  const tabletTitle = (await page.locator('.set-detail-header h1').boundingBox())!;
  const sampleCard = (await page.locator('.set-detail-sample').boundingBox())!;
  expect(tabletTitle.x).toBe(32);
  expect(640 - sampleCard.x - sampleCard.width).toBe(32);
  expect(sampleCard.x).toBe(tabletTitle.x);
  expect(tabletSample.y).toBeGreaterThan(tabletDescription.y + tabletDescription.height);
  expect(tabletTrial.y - (sampleCard.y + sampleCard.height)).toBeCloseTo(34, 0);
  await expectSampleStackOnCard(page);
  const tabletShare = (await share.boundingBox())!;
  const tabletCopy = (await copy.boundingBox())!;
  expect(tabletCopy.x + tabletCopy.width).toBeCloseTo(sampleCard.x + sampleCard.width, 0);
  expect(tabletCopy.y + tabletCopy.height).toBeLessThan(tabletDescription.y);
  expect(tabletTrial.x + tabletTrial.width).toBeCloseTo(sampleCard.x + sampleCard.width, 0);
  expect(tabletShare.y).toBe(tabletCopy.y);
  expect(tabletShare.width).toBeCloseTo(tabletCopy.width);
  expect(tabletCopy.height).toBe(48);
  const publicAccent = await copy.evaluate((link) => getComputedStyle(link).getPropertyValue('--color-accent').trim());
  await expect(copy).toHaveCSS('--glass-edge-color', publicAccent);
  const companion = copy.locator('..');
  await expect(companion).not.toHaveCSS('background-image', 'none');
  await expect(companion).toHaveCSS('box-shadow', /1px 2px 1px 0px inset/);
  await expect(share).toHaveCSS('box-shadow', 'none');
  await expect(copy).toHaveCSS('box-shadow', 'none');
  await expect(companion).toHaveCSS('column-gap', '0px');
  await expect(share).toHaveCSS('border-top-width', '0px');
  await expect(copy).toHaveCSS('border-inline-start-width', '1px');

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('link', { name: 'All reviewers' }).focus();
  for (const control of [share, copy, trial]) {
    await page.keyboard.press('Tab');
    await expect(control).toBeFocused();
  }
  const sampleStack = page.locator('.set-detail-sample-stack');
  await expect(sampleStack).toBeVisible();
  const wideTitle = (await page.locator('.set-detail-header h1').boundingBox())!;
  const wideSample = (await page.locator('.set-detail-sample').boundingBox())!;
  const wideCopy = (await copy.boundingBox())!;
  const wideTrial = (await trial.boundingBox())!;
  expect(wideCopy.y + wideCopy.height).toBeLessThan(wideTitle.y);
  expect(wideTrial.y).toBeGreaterThan(wideTitle.y + wideTitle.height);
  expect(wideTrial.x + wideTrial.width).toBeCloseTo(wideCopy.x + wideCopy.width, 0);
  expect(wideSample.x).toBeGreaterThan(wideCopy.x + wideCopy.width);
  expect(wideSample.width).toBeCloseTo(576, 0);
  const contentTop = await page.getByRole('main').evaluate((main) => {
    return main.getBoundingClientRect().top + Number.parseFloat(getComputedStyle(main).paddingTop);
  });
  expect(wideCopy.y).toBeCloseTo(contentTop + 8, 0);
  expect(wideSample.y).toBeCloseTo(wideCopy.y, 0);
  await expectSampleStackOnCard(page);

  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  const doubledSample = (await page.locator('.set-detail-sample').boundingBox())!;
  const doubledCopy = (await copy.boundingBox())!;
  expect(doubledCopy.y + doubledCopy.height).toBeLessThan(doubledSample.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1440);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '300%';
  });
  const enlargedSample = (await page.locator('.set-detail-sample').boundingBox())!;
  expect((await copy.boundingBox())!.y).toBeGreaterThan(enlargedSample.y + enlargedSample.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1440);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '';
  });

  await page.setViewportSize({ width: 1279, height: 1000 });
  await expect(sampleStack).toBeVisible();

  await page.setViewportSize({ width: 375, height: 667 });
  await expect(sampleStack).toBeVisible();
  await expect(dock).toHaveCSS('backdrop-filter', /^blur\(/);
  await expect(dock).toHaveCSS('border-top-width', '1px');
  await expect(trial).toBeInViewport({ ratio: 1 });
  const frame = await dock.evaluate((element) => {
    const outer = element.getBoundingClientRect();
    const action = element.querySelector('a')!.getBoundingClientRect();
    const radius = Number.parseFloat(getComputedStyle(element).borderTopLeftRadius);
    return {
      inline: action.left - outer.left,
      block: action.top - outer.top,
      radius,
      actionHeight: action.height,
    };
  });
  expect(frame.inline).toBeCloseTo(frame.block);
  expect(frame.radius).toBeCloseTo(frame.actionHeight / 2 + frame.inline);
  const sharing = (await share.boundingBox())!;
  const copyLink = (await copy.boundingBox())!;
  const phoneTrial = (await trial.boundingBox())!;
  expect(copyLink.y).toBe(sharing.y);
  expect(phoneTrial.y).toBeGreaterThan(sharing.y + sharing.height);
  expect(phoneTrial.y + phoneTrial.height).toBeGreaterThan(600);
  for (const control of [trial, share, copy]) await expectTouchTarget(control);

  await page.setViewportSize({ width: 320, height: 568 });
  await expect(trial.locator('..')).toHaveCSS('position', 'sticky');
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await expect(trial.locator('..')).toHaveCSS('position', 'static');
  await expect(dock).toHaveCSS('backdrop-filter', 'none');
  await copy.scrollIntoViewIfNeeded();
  await expect(copy).toBeInViewport({ ratio: 1 });
});

test('Copy link keeps its place for any details, copy result or missing trial, and the wide card ends with the study buttons', async ({
  page,
}) => {
  await page.addInitScript(() => {
    let copies = 0;
    const writeText = () => (++copies === 1 ? Promise.resolve() : Promise.reject(new Error('blocked')));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText } });
  });
  const copy = page.locator('.set-detail-actions button').last();
  const card = page.locator('.set-detail-sample');
  const trial = page.getByRole('link', { name: 'Try 5 cards' });
  const showDetails = async (title: string, description: string) => {
    await page.locator('.set-detail-header h1').evaluate((element, text) => (element.textContent = text), title);
    await page
      .locator('.set-detail-header > :last-child')
      .evaluate((element, text) => (element.textContent = text), description);
    await expectSampleStackOnCard(page);
  };

  for (const viewport of [
    { width: 1133, height: 700 },
    { width: 744, height: 1089 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/sets/watawat-at-lupang-hinirang');
    await expect(page.getByRole('region', { name: /^More/ })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const place = await copy.boundingBox();

    for (const [title, description] of [
      ['Flags', 'Five moments.'],
      ['Rainy season '.repeat(7), 'Flood safety. '.repeat(21)],
    ] as const) {
      await showDetails(title, description);
      expect(await copy.boundingBox()).toEqual(place);
      if (viewport.width < viewport.height) continue;
      const cardBox = (await card.boundingBox())!;
      const trialBox = (await trial.boundingBox())!;
      expect(cardBox.y + cardBox.height).toBeCloseTo(trialBox.y + trialBox.height, 0);
      expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(viewport.width);
    }

    await copy.click();
    await expect(copy).toHaveText('Copied');
    expect(await copy.boundingBox()).toEqual(place);
    await copy.click();
    await expect(page.getByText(/^Couldn’t copy the link/)).toBeVisible();
    expect(await copy.boundingBox()).toEqual(place);

    await page.route('**/demo-cards', (route) => route.fulfill({ status: 404 }));
    await page.reload();
    await expect(page.getByText('This trial is unavailable right now.')).toBeVisible();
    await expect(page.getByRole('region', { name: /^More/ })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await copy.boundingBox()).toEqual(place);
    await page.unroute('**/demo-cards');
  }
});

async function expectSampleStackOnCard(page: Page) {
  const card = (await page.locator('.set-detail-sample').boundingBox())!;
  const stack = (await page.locator('.set-detail-sample-stack').boundingBox())!;
  expect(stack).toEqual(card);
}

test('Privacy and Terms scroll independently of their backdrop', async ({ page }) => {
  for (const path of ['/privacy', '/terms']) {
    await page.setViewportSize({ width: 360, height: 744 });
    await page.goto(path);
    const back = page.getByRole('link', { name: 'Back to sign in', exact: true });
    await expect(back).toBeInViewport({ ratio: 1 });
    const content = page.getByRole('main');
    const title = content.getByRole('heading', { level: 1 });
    expect((await back.boundingBox())!.y).toBeLessThan((await title.boundingBox())!.y);
    expect(await content.evaluate((element) => getComputedStyle(element).overflowY)).toBe('visible');

    await page.setViewportSize({ width: 360, height: 480 });
    expect(await content.evaluate((element) => getComputedStyle(element).overflowY)).toBe('visible');
    await back.scrollIntoViewIfNeeded();
    await expect(back).toBeInViewport({ ratio: 1 });

    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    expect(await content.evaluate((element) => getComputedStyle(element).overflowY)).toBe('visible');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await back.scrollIntoViewIfNeeded();
    await expect(back).toBeInViewport({ ratio: 1 });

    const backdrop = page.locator('.page-framing');
    const viewportBounds = { x: 0, y: 0, width: 320, height: 568 };
    if (path === '/privacy') {
      const details = page.locator('details').last();
      const summary = details.locator('summary');
      await summary.scrollIntoViewIfNeeded();
      expect(await backdrop.boundingBox()).toEqual(viewportBounds);
      await summary.press('Enter');
      await expect(details).toHaveAttribute('open', '');
      expect(await backdrop.boundingBox()).toEqual(viewportBounds);
    }

    const policyLink = page.getByRole('navigation', { name: 'Policy navigation' }).getByRole('link');
    await policyLink.scrollIntoViewIfNeeded();
    await expect(policyLink).toBeInViewport();
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    expect(await backdrop.boundingBox()).toEqual(viewportBounds);
  }
});

test('the logo keeps its place from the home page to every other public page', async ({ page }) => {
  const logoPlace = () =>
    page
      .locator('header')
      .getByRole('link', { name: 'Revue', exact: true })
      .locator('svg')
      .evaluate((logo) => {
        const { x, y } = logo.getBoundingClientRect();
        return { x, y: Math.round(y) };
      });
  const sizes = [
    [390, 763],
    [1024, 1366],
    [1133, 744],
    [1180, 1000],
    [1280, 640],
    [1440, 740],
    [1440, 900],
    [2540, 1300],
  ] as const;
  const cards = Array.from({ length: 5 }, (_, card) => ({ key: `${card}`, question: 'Question', answer: 'Answer' }));
  const deck = { code: 'aaaaaaaa', title: 'Cell Biology', sharer: 'ana', cardCount: 25, nextTest: null, cards };
  await page.route('**/api/v1/shared-decks/aaaaaaaa', (route) => route.fulfill({ json: deck }));
  const home: Record<string, { x: number; y: number }> = {};
  for (const path of ['/', '/sign-in', '/join', '/help', '/how-it-works', '/sets', '/s/aaaaaaaa']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    for (const [width, height] of sizes) {
      const size = `${width} × ${height}`;
      await page.setViewportSize({ width, height });
      if (path === '/') home[size] = await logoPlace();
      else await expect.poll(logoPlace, `${path} at ${size}`).toEqual(home[size]);
    }
  }
});

test('phone headings stay exactly where they rest when the page scrolls', async ({ page }) => {
  await openSignup(page, '/register');
  await page.getByLabel('Username').fill(`headings_${randomUUID().slice(0, 16)}`);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await skipRecoveryEmail(page);
  await expect(page).toHaveURL(/\/today$/);
  await page.setViewportSize({ width: 390, height: 763 });
  for (const [path, title] of [
    ['/today', 'Your review'],
    ['/library', 'Library'],
    ['/published', 'Reviewers'],
    ['/wins', 'Wins'],
    ['/account', 'Account'],
    ['/help', 'Help'],
    ['/privacy', 'Privacy'],
  ]) {
    // Pages replace their first heading once their own code arrives, and a replaced element measures 0.
    await page.goto(path, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await page.addStyleTag({ content: '.workspace-page, main { min-height: 200vh; }' });
    const header = page.locator('.workspace-page-header, .phone-page-header');
    const headerTop = () => header.evaluate((element) => element.getBoundingClientRect().top);
    const topAtRest = await headerTop();
    expect(topAtRest, `${path} at rest`).toBeGreaterThan(0);
    for (const scrolled of [6, 300]) {
      await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), scrolled);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrolled);
      expect(await headerTop(), `${path} scrolled ${scrolled} px`).toBe(topAtRest);
    }
    const fill = (await header.locator('> .pinned-fill').boundingBox())!;
    expect(fill.y, `${path} covers the strip above the heading`).toBe(0);
    if (path === '/account') {
      await page.getByRole('button', { name: 'Password', exact: true }).click();
      await page.getByLabel('Current password', { exact: true }).focus();
      await page.evaluate(() => window.scrollTo({ top: 300, behavior: 'instant' }));
      await expect(
        page.getByRole('link', { name: 'Help' }),
        'Help leaves the form with its title',
      ).not.toBeInViewport();
    }
  }
});

// Safari trims a pinned header to its clipping ancestors at rest and moves that trimmed copy during a fast flick.
test('nothing clips the fill above a signed-out heading before the page scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  for (const path of ['/privacy', '/sets', '/sets/watawat-at-lupang-hinirang/try']) {
    await page.goto(path);
    const fill = page.locator('.phone-page-header > .pinned-fill');
    await expect(fill).toBeVisible();
    const tops = await fill.evaluate((element) => {
      const clipTops = [];
      for (let box = element.parentElement; box && box !== document.body; box = box.parentElement) {
        if (getComputedStyle(box).overflowY !== 'visible') clipTops.push(box.getBoundingClientRect().top);
      }
      return { fill: element.getBoundingClientRect().top, clip: Math.max(...clipTops) };
    });
    expect(tops.fill, path).toBe(0);
    expect(tops.clip, path).toBeLessThanOrEqual(0);
  }
});

test('the sticky phone header shows the backdrop behind it in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const path of ['/privacy', '/sets/watawat-at-lupang-hinirang/try']) {
      await page.goto(path);
      const header = page.locator('.phone-page-header');
      await expect(header).toHaveCSS('position', 'sticky');
      const context = `${path} in ${colorScheme}`;
      if (colorScheme === 'light') {
        await expectBarShowsBackdrop(header, context);
      } else {
        await expectFlatFillMatchesBackdrop(page, header, context);
      }
    }
  }
});

test('the backdrop glow stays round in the lower right corner at every size and screen', async ({ page }) => {
  for (const [width, height] of [
    [320, 568],
    [390, 763],
    [844, 390],
    [744, 1089],
    [1000, 1000],
    [1032, 1332],
    [1440, 500],
    [1440, 900],
    [2560, 1269],
  ]) {
    await page.setViewportSize({ width, height });
    for (const path of ['/', '/sets/watawat-at-lupang-hinirang/try', '/sign-in']) {
      await page.goto(path);
      const glow = await page.locator('.page-framing').evaluate((element) => {
        const { width, height, right, bottom, backgroundImage } = getComputedStyle(element, '::before');
        const { overflow } = getComputedStyle(element);
        const px = Object.fromEntries(
          Object.entries({ width, height, right, bottom }).map(([side, value]) => [side, Number.parseFloat(value)]),
        ) as Record<'width' | 'height' | 'right' | 'bottom', number>;
        return { ...px, backgroundImage, overflow };
      });
      const context = `${path} at ${width} x ${height}`;
      expect(glow.backgroundImage, context).toContain('data:image/avif');
      expect(glow.overflow, context).toBe('clip');
      expect(glow.width, context).toBeCloseTo(glow.height, 1);
      expect(glow.width, context).toBeCloseTo(Math.min(0.24 * width + 0.52 * height, 0.98 * height), 0);
      expect(glow.right / glow.width, context).toBeCloseTo(-0.06, 2);
      expect(glow.bottom / glow.height, context).toBeCloseTo(-0.09, 2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), context).toBe(width);
    }
  }
  const picture = () =>
    page.locator('.page-framing').evaluate((element) => getComputedStyle(element, '::before').backgroundImage);
  const lightPicture = await picture();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(picture).not.toBe(lightPicture);
});

test('the backdrop glow stays in place when a learner goes from Today to Library', async ({ page }) => {
  await showTodayWithDueCards(page);
  const glowAtEverySize = async () => {
    const glow: Record<string, object> = {};
    for (const [width, height] of [
      [320, 568],
      [390, 763],
      [844, 390],
      [744, 1089],
      [1032, 1332],
      [1366, 650],
      [1376, 988],
      [2000, 996],
    ]) {
      await page.setViewportSize({ width, height });
      glow[`${width} x ${height}`] = await page.locator('.page-framing').evaluate((element) => {
        const { content, width, height, right, bottom, opacity, backgroundImage, backgroundSize } = getComputedStyle(
          element,
          '::before',
        );
        return { content, width, height, right, bottom, opacity, backgroundImage, backgroundSize };
      });
      expect(glow[`${width} x ${height}`], `${width} x ${height}`).toMatchObject({ content: '""' });
    }
    return glow;
  };
  await page.goto('/today');
  await expect(page.getByRole('region', { name: 'Study days and next exam' })).toBeVisible();
  const onToday = await glowAtEverySize();
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
  expect(await glowAtEverySize()).toEqual(onToday);
});

async function showTodayWithDueCards(page: Page) {
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'path_learner' } }));
  await page.route('**/api/v1/me/exams', (route) =>
    route.fulfill({
      json: {
        today: '2026-11-30',
        latestDate: '2027-11-30',
        exams: [],
        choices: [{ id: 'deck-1', title: 'Cells', savedReviewer: false, paused: false, hasCards: true }],
        nearest: null,
        nextStartDay: null,
      },
    }),
  );
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      json: {
        topics: [{ id: 'deck-1', title: 'Cells', dueCards: 5 }],
        studyDays: [{ date: '2026-11-30', studied: true }],
        cards: [],
        totalCards: 5,
        availableCards: 5,
        dueCards: 5,
        newCards: 0,
        nextReviewDate: null,
      },
    }),
  );
  await page.route('**/api/v1/decks', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/v1/me/saved-sets?*', (route) =>
    route.fulfill({ json: { items: [], nextCursor: null, counts: { active: 0, paused: 0 } } }),
  );
}

async function showAccountSettings(page: Page) {
  await page.route('**/api/v1/me/study-settings', (route) => route.fulfill({ json: { dailyNewCardLimit: 10 } }));
  await page.route('**/api/v1/me/email', (route) =>
    route.fulfill({ json: { available: true, verified: null, waiting: null } }),
  );
}

/** The page scrolls itself in an animation frame, so a check right after a change can pass too early. */
async function letPageScroll(page: Page) {
  await page.evaluate(async () => {
    for (let frame = 0; frame < 5; frame++) await new Promise(requestAnimationFrame);
  });
}

async function failNextAccountCheck(page: Page) {
  await page.route('**/api/v1/me', (route) => route.fulfill({ status: 500 }));
  await moveClockPastSessionReuse(page);
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
  });
}

async function expectBarShowsBackdrop(bar: Locator, context: string) {
  const fill = bar.locator('> .pinned-fill');
  await expect(fill, context).toBeVisible();
  const [barBox, fillBox] = [await bar.boundingBox(), await fill.boundingBox()];
  expect(fillBox, context).toEqual({ ...barBox!, y: 0, height: barBox!.y + barBox!.height });
  const copy = await fill.locator('.pinned-backdrop').evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    const paint = (painted: Element) => {
      const { backgroundColor, backgroundImage } = getComputedStyle(painted);
      const { content, backgroundImage: glow } = getComputedStyle(painted, '::before');
      return { backgroundColor, backgroundImage, content, glow };
    };
    return {
      x,
      y,
      width,
      height,
      viewport: [document.documentElement.clientWidth, window.innerHeight],
      paint: paint(element),
      backdropPaint: paint(document.querySelector('.page-framing')!),
    };
  });
  expect([copy.x, copy.y, copy.width, copy.height], context).toEqual([0, 0, ...copy.viewport]);
  const seeThrough = copy.paint.backgroundImage === 'none' && copy.paint.backgroundColor === 'rgba(0, 0, 0, 0)';
  expect(seeThrough, context).toBe(false);
  expect(copy.paint, context).toMatchObject({ content: '""', glow: expect.stringContaining('data:image/avif') });
  expect(copy.paint, context).toEqual(copy.backdropPaint);
}

async function expectFlatFillMatchesBackdrop(page: Page, bar: Locator, context: string) {
  const fill = bar.locator('> .pinned-fill');
  await expect(fill, context).toHaveCSS('background-color', 'rgb(20, 20, 22)');
  await expect(fill.locator('.pinned-backdrop'), context).toBeHidden();
  expect(await fillDifferenceFromBackdrop(page, bar), context).toBeLessThanOrEqual(1);
}

async function fillDifferenceFromBackdrop(page: Page, bar: Locator) {
  const { right, bottom } = await bar.locator('> .pinned-fill').evaluate((element) => {
    const { right, bottom } = element.getBoundingClientRect();
    return { right: Math.round(right), bottom: Math.round(bottom) };
  });
  const columnAboveEdge = async (style?: string) => {
    const png = await page.screenshot({ clip: { x: right - 6, y: bottom - 6, width: 1, height: 6 }, style });
    return png.toString('base64');
  };
  const withFill = await columnAboveEdge();
  const withoutFill = await columnAboveEdge(
    '* { visibility: hidden !important; } .page-framing { visibility: visible !important; }',
  );
  return page.evaluate(
    async (columns) => {
      const [filled, bare] = await Promise.all(
        columns.map(async (png) => {
          const image = new Image();
          image.src = `data:image/png;base64,${png}`;
          await image.decode();
          const context = new OffscreenCanvas(1, 6).getContext('2d')!;
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, 1, 6).data;
        }),
      );
      return Math.max(...filled!.map((channel, index) => Math.abs(channel - bare![index]!)));
    },
    [withFill, withoutFill],
  );
}

test('tablet trial keeps recall and rating controls close to the card', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/sets/watawat-at-lupang-hinirang/try');
  const check = page.getByRole('button', { name: 'Show answer', exact: true });
  const controls = page.locator('.active-review-card > .review-dock');
  await expect(check).toBeVisible();
  expect(Math.abs(await lowercaseOffsetBelowMiddle(check))).toBeLessThanOrEqual(0.5);
  await expect(check).toHaveCSS('background-color', 'rgb(24, 100, 171)');
  await expect(page.getByRole('button', { name: 'Exit trial' })).toHaveCSS('color', 'rgb(24, 100, 171)');
  const hint = page.getByText('Say the answer to yourself.');
  await expect(hint).toHaveCSS('color', 'rgb(24, 100, 171)');
  await expect(hint).toHaveCSS('background-color', 'rgb(231, 245, 255)');
  await expect(page.locator('[data-card-frame] .review-front .review-side-label')).toHaveCSS(
    'color',
    'rgb(24, 100, 171)',
  );
  await expect(page.locator('[data-card-frame] .review-front')).toHaveCSS('background-image', /^radial-gradient\(/);
  await expect(controls).toHaveCSS('border-top-width', '0px');
  await expect(controls).toHaveCSS('box-shadow', 'none');
  await page.evaluate(() => document.fonts.ready);
  const card = (await page.locator('.review-card-content > .review-card-frame').boundingBox())!;
  expect((await check.boundingBox())!.y - (card.y + card.height)).toBeLessThan(100);
  await check.click();
  await expect(page.locator('[data-card-frame] .review-back')).toHaveCSS('background-color', 'rgb(20, 39, 73)');
  await expect(page.locator('[data-card-frame] .review-back')).toHaveCSS('background-image', /^radial-gradient\(/);
  const backToQuestion = page.getByRole('button', { name: 'Back to question' });
  await waitForCardTurn(page);
  await backToQuestion.hover();
  await expect
    .poll(() => backToQuestion.evaluate((button) => getComputedStyle(button, '::after').opacity))
    .toBe('0.08');
  await expect(controls).toHaveCSS('border-top-width', '1px');
  for (const rating of ['Missed', 'Hard', 'Good', 'Easy']) {
    await expect(page.getByRole('button', { name: new RegExp(`^${rating}:`) })).toBeInViewport({ ratio: 1 });
  }
});

const withVisibleScrollbars = test.extend({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

withVisibleScrollbars(
  'trial and saved review share a centered study width and aligned controls',
  async ({ page, pilot }) => {
    pilot.addSaveableSet();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openSignup(page, pilot.signupUrl);
    await page.getByLabel('Username').fill(`study_layout_${randomUUID().slice(0, 16)}`);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await skipRecoveryEmail(page);
    await expect(page).toHaveURL(/\/today$/);
    await page.goto('/sets/published-test-set');
    await page.getByRole('button', { name: 'Save to Library' }).click();
    await expect(page.getByText('Saved to your Library')).toBeVisible();
    await page.goto('/library');
    const start = page.getByRole('link', { name: 'Start review: Published test set', exact: true });
    const retry = page.getByRole('main').getByRole('button', { name: 'Try again', exact: true });
    let networkChanged = false;
    const noteNetworkChange = (request: Request) => {
      if (
        request.failure()?.errorText === 'net::ERR_NETWORK_CHANGED' &&
        request.method() === 'GET' &&
        /^\/api\/v1\/me\/saved-sets\/\d+\/cards$/.test(new URL(request.url()).pathname)
      ) {
        networkChanged = true;
      }
    };
    page.on('requestfailed', noteNetworkChange);
    try {
      await page.getByRole('link', { name: 'Open Published test set' }).click();
      await expect(start.or(retry)).toBeVisible();
      if (networkChanged && (await retry.isVisible())) await retry.click();
      await expect(start).toBeVisible();
    } finally {
      page.off('requestfailed', noteNetworkChange);
    }
    const reviewPath = (await start.getAttribute('href'))!;
    const measure = async (path: string) => {
      await page.goto(path);
      await page.getByRole('button', { name: 'Show answer', exact: true }).click();
      await expect(page.getByRole('group', { name: 'Rate your answer' })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      return page.locator('.review-card-content > .review-card-frame').evaluate((card) => {
        const { x, y, width, height } = card.getBoundingClientRect();
        const dock = document.querySelector('.review-dock')!;
        const dockBounds = dock.getBoundingClientRect();
        const answer = card.querySelector('.review-back')!;
        const circles = ['::before', '::after'].map((pseudo) => {
          const style = getComputedStyle(answer, pseudo);
          const width = Number.parseFloat(style.width);
          const height = Number.parseFloat(style.height);
          return {
            content: style.content,
            radius: style.borderRadius,
            width,
            height,
            centerX: Number.parseFloat(style.insetInlineEnd) + width / 2,
            centerY: Number.parseFloat(style.insetBlockEnd) + height / 2,
          };
        });
        return {
          availableWidth: document.documentElement.clientWidth,
          cardLeft: x,
          cardTop: y + window.scrollY,
          cardWidth: width,
          dockLeft: dockBounds.x,
          dockWidth: dockBounds.width,
          actionGap: dockBounds.y - (y + height),
          dockShadow: getComputedStyle(dock).boxShadow,
          answerGradient: getComputedStyle(answer).backgroundImage,
          circles,
        };
      });
    };
    for (const width of [640, 655, 768, 1024, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      const { answerGradient: trialGradient, ...trial } = await measure('/sets/watawat-at-lupang-hinirang/try');
      const { answerGradient: reviewGradient, ...review } = await measure(reviewPath);
      const cardWidth = width >= 1024 ? 704 : Math.min(trial.availableWidth - 64, 640);
      expect(trial.availableWidth).toBeLessThan(width);
      expect(trial.cardLeft).toBe((trial.availableWidth - cardWidth) / 2);
      expect(trial.cardWidth).toBe(cardWidth);
      expect(trial.dockLeft).toBe(trial.cardLeft);
      expect(trial.dockWidth).toBe(cardWidth);
      expect(trial.actionGap).toBeCloseTo(24, 0);
      expect(trial.dockShadow).not.toBe('none');
      const [inner, outer] = trial.circles;
      for (const circle of [inner!, outer!]) {
        expect(circle.content).toBe('""');
        expect(circle.radius).toBe('50%');
        expect(circle.width).toBe(circle.height);
        expect(circle.centerX).toBe(inner!.centerX);
        expect(circle.centerY).toBe(inner!.centerY);
      }
      expect(outer!.width).toBeGreaterThan(inner!.width);
      expect(reviewGradient).not.toBe(trialGradient);
      expect(review).toEqual(trial);
    }
  },
);

function menuCorners(action: Locator) {
  return action.evaluate((element) => {
    const frame = element.closest('nav')!;
    const frameBounds = frame.getBoundingClientRect();
    const actionBounds = element.getBoundingClientRect();
    return {
      frameRadius: parseFloat(getComputedStyle(frame).borderBottomRightRadius),
      actionRadius: parseFloat(getComputedStyle(element).borderBottomRightRadius),
      bottomInset: frameBounds.bottom - actionBounds.bottom,
      sideInset: frameBounds.right - actionBounds.right,
    };
  });
}

async function expectAcesTextInsideItsCards(page: Page, context: string) {
  const spills = await page.getByRole('region', { name: 'Study with Revue' }).evaluate((aces) => {
    const words = document.createTreeWalker(aces, NodeFilter.SHOW_TEXT);
    const spilled: string[] = [];
    while (words.nextNode()) {
      const text = document.createRange();
      text.selectNodeContents(words.currentNode);
      const { width, left, right, bottom } = text.getBoundingClientRect();
      const cardAroundText = innerWidth < 640 ? 'li' : '.landing-steps li, .landing-goal';
      const card = (words.currentNode.parentElement!.closest(cardAroundText) ?? aces).getBoundingClientRect();
      const tilt = 2;
      if (width > 0 && (left < card.left - tilt || right > card.right + tilt || bottom > card.bottom + tilt))
        spilled.push(words.currentNode.textContent!);
    }
    return spilled;
  });
  expect(spills, context).toEqual([]);
}

function sampleCards(page: Page) {
  return page.getByRole('list', { name: 'Sample questions. Turn a card to check your answer.' }).getByRole('listitem');
}

function howItWorksCard(page: Page) {
  return sampleCards(page).getByRole('link', { name: 'How it works' });
}

test('the phone landing page fits its middle card and offers a keyboard-accessible menu', async ({ page }) => {
  for (const [width, height] of [
    [320, 568],
    [375, 553],
    [390, 620],
    [320, 640],
    [360, 640],
    [320, 660],
    [430, 640],
    [375, 667],
    [390, 700],
    [390, 720],
    [390, 763],
    [430, 768],
    [440, 776],
    [430, 852],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    await expect(page.getByRole('link', { name: 'Start studying' })).toBeInViewport({ ratio: 1 });
    await expect(howItWorksCard(page)).toBeInViewport({ ratio: 1 });
    await expect(page.getByText('Psychology midterm')).toBeInViewport({ ratio: 1 });
    await expect(page.getByText('40 of 60 are Aces')).toBeInViewport({ ratio: 1 });
    await expect(page.getByText('Ace: a card likely to stick for a month or more.')).toBeInViewport({ ratio: 1 });
    await expectAcesTextInsideItsCards(page, `${width} x ${height}`);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }

  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  const navigation = page.getByRole('navigation', { name: 'Menu' });
  await menu.focus();
  await page.keyboard.press('Enter');
  const createAccount = navigation.getByRole('link', { name: 'Create account' });
  const signIn = navigation.getByRole('link', { name: 'Sign in' });
  await expect(createAccount).toBeVisible();
  await expect(signIn).toHaveClass(/\bglass-outline-control\b/);
  const corners = await menuCorners(signIn);
  expect(corners.actionRadius).toBeGreaterThanOrEqual(18);
  expect(corners.frameRadius - corners.actionRadius).toBeCloseTo(corners.sideInset, 0);
  const appearanceCorners = await menuCorners(navigation.getByRole('group', { name: 'Appearance' }));
  expect(appearanceCorners.actionRadius).toBeGreaterThanOrEqual(24);
  expect(appearanceCorners.sideInset).toBe(corners.sideInset);
  expect(appearanceCorners.bottomInset).toBeCloseTo(appearanceCorners.sideInset, 0);
  await expect(createAccount).toHaveCSS('border-top-right-radius', `${corners.actionRadius}px`);
  await expect(page.locator('a[href="/sets"]')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(createAccount).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(navigation).toBeHidden();
  await expect(menu).toBeFocused();

  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await page.keyboard.press('Enter');
  await expect(navigation).toBeInViewport({ ratio: 1 });
  for (const name of ['Create account', 'Sign in']) {
    await page.keyboard.press('Tab');
    await expect(navigation.getByRole('link', { name })).toBeFocused();
  }
  await expect(signIn).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await page.evaluate(() => {
    document.documentElement.style.removeProperty('font-size');
  });

  await howItWorksCard(page).click();
  await expect(page.getByRole('heading', { level: 1, name: 'How rare can you go?' })).toBeVisible();
});

test('the phone landing page also fits with the wider edges of an Android phone', async ({ page }) => {
  for (const [width, height] of [
    [360, 700],
    [393, 700],
    [412, 700],
    [412, 744],
    [393, 800],
    [412, 800],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await page.evaluate(async () => {
      document.documentElement.setAttribute('data-android-phone', '');
      await document.fonts.ready;
    });
    await expect(page.getByText('Ace: a card likely to stick for a month or more.')).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollHeight), `${width} x ${height}`).toBe(height);
  }
});

test('sample cards scroll to the middle, turn, and keep the keyboard on the side that shows', async ({
  browser,
  pilot,
}) => {
  const context = await browser.newContext({
    baseURL: pilot.origin,
    viewport: { width: 390, height: 763 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    await page.goto('/');
    const cards = sampleCards(page);
    const middleOf = async (index: number) => {
      const { x, width } = (await cards.nth(index).boundingBox())!;
      return x + width / 2;
    };
    const [economics, biology] = [cards.nth(4), cards.nth(5)];
    const bringIn = async (card: Locator, from: 'left' | 'right') => {
      const { x, y, width, height } = (await card.boundingBox())!;
      await page.touchscreen.tap(
        from === 'right' ? Math.min(x + 24, 385) : Math.max(x + width - 24, 5),
        y + height / 2,
      );
    };
    expect(await middleOf(3)).toBeCloseTo(195, 0);
    await bringIn(economics, 'right');
    await expect.poll(() => middleOf(4)).toBeCloseTo(195, 0);
    await bringIn(cards.nth(3), 'left');
    await expect.poll(() => middleOf(3)).toBeCloseTo(195, 0);
    await expect(page).toHaveURL(`${pilot.origin}/`);
    await bringIn(economics, 'right');
    await expect.poll(() => middleOf(4)).toBeCloseTo(195, 0);

    const devtools = await context.newCDPSession(page);
    const box = (await economics.boundingBox())!;
    const y = box.y + box.height / 2;
    const touch = (
      type: 'touchStart' | 'touchMove' | 'touchEnd',
      ...touchPoints: { x: number; y: number; id: number }[]
    ) => devtools.send('Input.dispatchTouchEvent', { type, touchPoints });
    const tapSlidingBy = async (distance: number) => {
      await touch('touchStart', { x: 195, y, id: 1 });
      await touch('touchMove', { x: 195 + distance, y, id: 1 });
      await touch('touchEnd');
    };
    await tapSlidingBy(8);
    await expect(economics.getByRole('button', { name: /Law of demand/ })).toBeFocused();
    await tapSlidingBy(-12);
    await expect(economics.getByRole('button', { name: /Anong law yan/ })).toBeFocused();
    await expect.poll(() => middleOf(4)).toBeCloseTo(195, 0);

    await bringIn(biology, 'right');
    await expect.poll(() => middleOf(5)).toBeCloseTo(195, 0);
    await expect(biology.getByRole('button', { name: /Show answer/ })).toBeVisible();

    await biology.getByRole('button', { name: /Show answer/ }).tap();
    const answer = biology.getByRole('button', { name: /Saging/ });
    await expect(answer).toBeFocused();
    await expect(biology.locator('button:not([inert])')).toHaveCount(1);
    await answer.tap();
    await expect(biology.getByRole('button', { name: /Alin ang totoong berry/ })).toBeFocused();

    await page.keyboard.press('Shift+Tab');
    await expect(economics.getByRole('button', { name: /Anong law yan/ })).toBeFocused();
    await expect.poll(() => middleOf(4)).toBeCloseTo(195, 0);
    await page.keyboard.press('Shift+Tab');
    await expect.poll(() => middleOf(3)).toBeCloseTo(195, 0);
    await page.keyboard.press('Tab');
    await expect.poll(() => middleOf(4)).toBeCloseTo(195, 0);
    await page.keyboard.press('Enter');
    await expect(economics.getByRole('button', { name: /Law of demand/ })).toBeFocused();

    await page.setViewportSize({ width: 1376, height: 988 });
    await expect.poll(async () => (await cards.nth(2).boundingBox())!.x).toBeGreaterThan(0);
    await page.setViewportSize({ width: 390, height: 763 });
    await expect.poll(() => middleOf(4)).toBeCloseTo(195, 0);

    const secondFinger = { x: 100, y: y + 40, id: 2 };
    await touch('touchStart', { x: 195, y, id: 1 });
    for (const x of [215, 235, 255]) await touch('touchMove', { x, y, id: 1 });
    await expect.poll(() => middleOf(4)).toBeCloseTo(235, -1);
    await touch('touchStart', { x: 255, y, id: 1 }, secondFinger);
    await touch('touchEnd', secondFinger);
    await touch('touchMove', { x: 275, y, id: 1 });
    await expect.poll(() => middleOf(4)).toBeCloseTo(255, -1);
  } finally {
    await context.close();
  }
});

for (const [width, height] of [
  [744, 1089],
  [1257, 1000],
  [1440, 740],
  [1440, 900],
  [1920, 1080],
] as const) {
  test(`a mouse moves the looping sample cards at ${width} × ${height}, and only a click turns one`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const cards = sampleCards(page);
    await expect(cards).toHaveCount(8);
    const middleOf = async (index: number) => {
      const { x, width: cardWidth } = (await cards.nth(index).boundingBox())!;
      return x + cardWidth / 2;
    };
    const center = await middleOf(3);
    const { y, height: cardHeight } = (await cards.nth(3).boundingBox())!;
    const cardMiddle = y + cardHeight / 2;
    const drag = async (distance: number) => {
      await page.mouse.move(center, cardMiddle);
      await page.mouse.down();
      await page.mouse.move(center + distance, cardMiddle, { steps: 8 });
    };

    await drag(-100);
    await expect.poll(() => middleOf(3)).toBeLessThan(center - 80);
    await page.mouse.up();
    await expect.poll(() => middleOf(4)).toBeCloseTo(center, -1);
    await drag(100);
    await page.mouse.up();
    await expect.poll(() => middleOf(3)).toBeCloseTo(center, -1);
    await expect(page).toHaveURL(/\/$/);

    await page.mouse.move(center, cardMiddle);
    for (const next of [4, 5, 6, 7, 0, 1, 2, 3]) {
      await page.mouse.wheel(0, 100);
      await expect.poll(() => middleOf(next)).toBeCloseTo(center, -1);
    }
    await page.mouse.wheel(0, -100);
    await expect.poll(() => middleOf(2)).toBeCloseTo(center, -1);
    for (const next of [3, 4]) {
      await page.mouse.wheel(0, 100);
      await expect.poll(() => middleOf(next)).toBeCloseTo(center, -1);
    }
    await expect(cards.locator('button:not([inert])').filter({ hasText: 'Back to question' })).toHaveCount(0);

    await cards.nth(4).locator('button:not([inert])').click();
    const answer = cards.nth(4).getByRole('button', { name: /Law of demand/ });
    await expect(answer).toBeFocused();

    await drag(-10);
    await page.mouse.move(center, 20, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => middleOf(4)).toBeCloseTo(center, -1);
    await answer.press('Enter');
    await expect(cards.nth(4).getByRole('button', { name: /Anong law yan/ })).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}

test('the scroll wheel scrolls a short landing page before it moves the sample cards', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 500 });
  await page.goto('/');
  const card = sampleCards(page).nth(3);
  const box = (await card.boundingBox())!;
  const middle = box.x + box.width / 2;
  await page.mouse.move(middle, box.y + 60);
  await page.mouse.wheel(0, 40);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  const moved = (await card.boundingBox())!;
  expect(moved.x + moved.width / 2).toBeCloseTo(middle, -1);
});

test('a gentle touchpad swipe moves the sample cards by one', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const cards = sampleCards(page);
  await expect(cards).toHaveCount(8);
  await cards.nth(3).evaluate(async (card) => {
    for (const deltaY of [4, 12, 30, 40, 32, 20, 11, 6, 3]) {
      card.dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }));
      await new Promise(requestAnimationFrame);
    }
  });
  await expect
    .poll(async () => {
      const { x, width } = (await cards.nth(4).boundingBox())!;
      return x + width / 2;
    })
    .toBeCloseTo(720, 0);
});

test('short, wide windows show the headline beside the sample cards without scrolling', async ({ page }) => {
  for (const [width, height] of [
    [1024, 768],
    [1133, 700],
    [1280, 560],
    [1366, 633],
    [1440, 740],
    [1920, 799],
    [2540, 776],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    const context = `${width} x ${height}`;
    expect(await page.evaluate(() => document.documentElement.scrollHeight), context).toBe(height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), context).toBe(width);
    await expect(howItWorksCard(page), context).toBeInViewport({ ratio: 1 });

    const header = (await page.getByRole('banner').boundingBox())!;
    const hero = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
    const start = (await page.getByRole('link', { name: 'Start studying' }).boundingBox())!;
    const aces = (await page.getByRole('region', { name: 'Study with Revue' }).boundingBox())!;
    const cards = await sampleCards(page).evaluateAll((items) => {
      const list = items[0].parentElement!.getBoundingClientRect();
      return items
        .map((item) => item.querySelector('button, a')!.getBoundingClientRect())
        .filter(({ left, right }) => left >= list.left && right <= list.right);
    });
    expect(cards, context).toHaveLength(3);
    expect(hero.y, context).toBeGreaterThanOrEqual(header.y + header.height);
    expect(hero.x, context).toBe(start.x);
    expect(hero.x + hero.width, context).toBeLessThanOrEqual(Math.min(...cards.map(({ left }) => left)));
    const list = (await sampleCards(page).first().locator('..').boundingBox())!;
    expect(list.x + list.width, `${context} cards stay inside the page`).toBeCloseTo(aces.x + aces.width, 0);
    const spareWidth = await page.locator('.landing-title-quote').evaluate((element) => {
      const text = document.createRange();
      text.selectNodeContents(element);
      return element.clientWidth / text.getBoundingClientRect().width;
    });
    expect(spareWidth, `${context} title fits Safari's wider letters`).toBeGreaterThan(1.08);
    const next = (await page.getByRole('button', { name: 'Next card' }).boundingBox())!;
    expect(next.y, context).toBeGreaterThanOrEqual(Math.max(...cards.map(({ bottom }) => bottom)));
    expect(aces.y, context).toBeGreaterThanOrEqual(next.y + next.height + 8);
    expect(aces.y, context).toBeGreaterThan(start.y + start.height);
    await expectAcesTextInsideItsCards(page, context);
  }
});

test('an arrow pressed right after a sideways swipe moves on from the card in the middle', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 740 });
  await page.goto('/');
  const cards = sampleCards(page);
  await expect(cards).toHaveCount(8);
  const list = (await cards.first().locator('..').boundingBox())!;
  await page.getByRole('button', { name: 'Next card' }).evaluate((next) => {
    const card = document.querySelector<HTMLElement>('.landing-card')!;
    card.dispatchEvent(new WheelEvent('wheel', { deltaX: card.offsetWidth * 3, bubbles: true, cancelable: true }));
    (next as HTMLButtonElement).click();
  });
  await expect
    .poll(async () => {
      const { x, width } = (await cards.nth(7).boundingBox())!;
      return x + width / 2;
    })
    .toBeCloseTo(list.x + list.width / 2, 0);
});

for (const height of [740, 900])
  test(`arrows move the sample cards one at a time and loop at 1440 x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const cards = sampleCards(page);
    const list = (await cards.first().locator('..').boundingBox())!;
    const expectInTheMiddle = (index: number) =>
      expect(async () => {
        const card = (await cards.nth(index).boundingBox())!;
        expect(card.x + card.width / 2).toBeCloseTo(list.x + list.width / 2, 0);
      }).toPass();
    await expectInTheMiddle(3);
    await page.getByRole('button', { name: 'Next card' }).click();
    await expectInTheMiddle(4);
    const previous = page.getByRole('button', { name: 'Previous card' });
    for (const index of [3, 2, 1, 0, 7]) {
      await previous.press('Enter');
      await expectInTheMiddle(index);
    }
  });

test('the trial card and its ratings fit a laptop window, in a browser or as an installed app', async ({ page }) => {
  await page.goto('/sets/tag-ulan-na/try');
  await page.getByRole('button', { name: 'Show answer', exact: true }).click();
  for (const [width, height] of [
    [1280, 560],
    [1366, 633],
    [1440, 740],
    [1133, 700],
    [1440, 820],
    [1920, 1000],
  ]) {
    await page.setViewportSize({ width, height });
    const context = `${width} x ${height}`;
    const card = (await page.locator('.review-card-content > .review-card-frame').boundingBox())!;
    expect(card.width, context).toBe(704);
    expect(card.height, `${context} card uses the height`).toBeGreaterThanOrEqual(Math.min(height * 0.48, 480));
    await expect(page.getByRole('group', { name: 'Rate your answer' }), context).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollHeight), context).toBe(height);
  }
  await page.setViewportSize({ width: 1920, height: 1080 });
  expect(
    (await page.locator('.review-card-content > .review-card-frame').boundingBox())!.width,
    'a full-size monitor',
  ).toBe(640);
});

test('the landing page keeps one centered layout on upright tablets and every tall wide screen', async ({ page }) => {
  for (const [width, height, wholeCards] of [
    [640, 900, 3],
    [744, 1089, 3],
    [820, 1180, 3],
    [1032, 1332, 3],
    [1024, 800, 5],
    [1257, 1215, 5],
    [1280, 800, 5],
    [1329, 1216, 5],
    [1440, 900, 5],
    [1920, 1080, 7],
    [2560, 1269, 7],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    const context = `${width} x ${height}`;
    await expect(howItWorksCard(page), context).toBeInViewport({ ratio: 1 });
    const hero = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
    const header = (await page.getByRole('banner').boundingBox())!;
    const aces = (await page.getByRole('region', { name: 'Study with Revue' }).boundingBox())!;
    const cards = await sampleCards(page).evaluateAll((items) =>
      items.map((item) => item.querySelector('button, a')!.getBoundingClientRect()),
    );
    const whole = cards.filter(({ left, right }) => left >= 0 && right <= width);
    expect(whole, context).toHaveLength(wholeCards);
    const middle = whole[(wholeCards - 1) / 2]!;
    expect(middle.left + middle.width / 2, context).toBeCloseTo(width / 2, 0);
    expect(hero.x + hero.width / 2, context).toBeCloseTo(width / 2, 0);
    const aboveAces = whole.filter(({ left, right }) => right > aces.x && left < aces.x + aces.width);
    expect(aces.y - Math.max(...aboveAces.map(({ bottom }) => bottom)), context).toBeGreaterThanOrEqual(8);
    const nextCard = page.getByRole('button', { name: 'Next card' });
    if (width > height || width >= 1280) {
      const next = (await nextCard.boundingBox())!;
      expect(next.y, context).toBeGreaterThanOrEqual(middle.bottom + 8);
      expect(aces.y, context).toBeGreaterThanOrEqual(next.y + next.height + 7);
    } else {
      await expect(nextCard, context).toBeHidden();
    }

    const benefit = (await page.getByText('See what’s due today.').boundingBox())!;
    const exam = (await page.getByRole('heading', { name: 'Walk into class holding Aces.' }).boundingBox())!;
    expect(benefit.x + benefit.width, `${context} benefits beside the exam card`).toBeLessThan(exam.x);
    await expectAcesTextInsideItsCards(page, context);
    expect(await page.evaluate(() => document.documentElement.scrollHeight), context).toBe(height);

    const spaceAbove = hero.y - (header.y + header.height);
    const spaceBelow = height - (aces.y + aces.height);
    await expect(page.locator('a[href="/sets"]')).toHaveCount(1);
    if (width >= 768) {
      const signInLink = page.getByRole('link', { name: 'Sign in', exact: true });
      const createAccountLink = page.getByRole('link', { name: 'Create account', exact: true });
      await expect(signInLink).toHaveCSS('background-color', 'rgb(55, 48, 163)');
      await expect(createAccountLink).toHaveCSS('color', 'rgb(47, 42, 138)');
      const signIn = (await signInLink.boundingBox())!;
      const create = (await createAccountLink.boundingBox())!;
      expect(signIn.y).toBeCloseTo(create.y);
      expect(signIn.x).toBeGreaterThan(create.x + create.width);
      await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeHidden();
      await expect(page.getByRole('button', { name: 'Appearance', exact: true })).toBeVisible();
    }
    if (width === 820) {
      expect(Math.abs(spaceAbove - spaceBelow)).toBeLessThan(24);
      await page.getByRole('button', { name: 'Appearance', exact: true }).click();
      await expect(page.getByRole('group', { name: 'Appearance' })).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Escape');
    } else if (width > height) {
      expect(spaceAbove, context).toBeGreaterThanOrEqual(4);
      expect(Math.abs(spaceAbove - spaceBelow), context).toBeLessThan(24);
      const title = page.getByRole('heading', { level: 1 });
      const lineHeight = await title.evaluate((element) => Number.parseFloat(getComputedStyle(element).lineHeight));
      expect((await title.boundingBox())!.height, context).toBeLessThan(lineHeight * 1.9);
      const spareWidth = await title.evaluate((element) => {
        const text = document.createRange();
        text.selectNodeContents(element);
        return element.clientWidth / text.getBoundingClientRect().width;
      });
      expect(spareWidth, `${context} title fits Safari's wider letters`).toBeGreaterThan(1.07);
    }
  }
  await page.setViewportSize({ width: 768, height: 800 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await expectAcesTextInsideItsCards(page, '768 x 800 at 200% text');
  await page.emulateMedia({ forcedColors: 'active' });
  for (const dot of await page.locator('.landing-cards-dots > span').all())
    await expect(dot).toHaveCSS('background-color', 'rgb(0, 0, 0)');
});

test('landing action and study headings fit at 320 pixels with 200% text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/*.woff2', (route) => route.abort());
  await page.goto('/');
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  const title = page.getByRole('heading', { name: 'Get that ‘I know this’ feeling.' });
  await expectWordOnOneLine(title, 'Get');
  await expectWordOnOneLine(title, 'feeling.');
  const sample = sampleCards(page).filter({ hasText: 'Economics' });
  await expectWordOnOneLine(sample.getByText('Nagmahal yung milk tea'), 'bumibili.');
  await expectWordOnOneLine(howItWorksCard(page).getByText('See how you earn them.'), 'earn');
  await expectAcesTextInsideItsCards(page, '320 x 568 at 200% text');
  const start = page.getByRole('link', { name: 'Start studying' });
  const backdrop = page.locator('.page-framing');
  const viewportBounds = { x: 0, y: 0, width: 320, height: 568 };
  await start.scrollIntoViewIfNeeded();
  await expect(start).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(await backdrop.boundingBox()).toEqual(viewportBounds);
  await start.click();
  await expectWordOnOneLine(page.getByText('Watawat at Lupang Hinirang', { exact: true }), 'Hinirang');
  await page.getByRole('link', { name: /^Watawat at Lupang Hinirang/ }).click();
  await expectWordOnOneLine(page.getByRole('heading', { name: 'Watawat at Lupang Hinirang' }), 'Hinirang');
  await page.getByRole('link', { name: 'Try 5 cards' }).click();
  await expect(page.getByRole('button', { name: 'Show answer' })).toBeVisible();
  expect(await backdrop.boundingBox()).toEqual(viewportBounds);
  await page.getByRole('button', { name: 'Show answer' }).click();
  const answer = page.getByRole('heading', { name: 'July 4. Naging Republic Day na lang yun noong 1964' });
  await expectWordOnOneLine(answer, 'nilipat');
  await expectWordOnOneLine(answer, 'Republic');
  expect(await page.getByRole('main').evaluate((element) => getComputedStyle(element).overflowY)).toBe('visible');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  expect(await backdrop.boundingBox()).toEqual(viewportBounds);
  await page.getByRole('button', { name: /^Good:/ }).click();
  await expect(page.locator('[data-card-frame]').getByText('Card 2 of 5', { exact: true })).toBeVisible();
  for (let index = 1; index < 5; index += 1) {
    await page.getByRole('button', { name: 'Show answer', exact: true }).click();
    await page.getByRole('button', { name: index === 4 ? /^Easy:/ : /^Good:/ }).click();
  }
  const result = page.getByRole('heading', { name: 'You practiced 5 cards.' });
  await expect(result).toBeFocused();
  await expectWordOnOneLine(result, 'practiced');
  await expect(page.locator('.trial-result')).toHaveCSS('overflow', 'clip');
  await expect(page.locator('.trial-result-heading')).toHaveCSS('border-top-left-radius', '0px');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await expect(page.locator('.answered-cards')).toBeHidden();
  const later = page.locator('details').filter({ hasText: 'In a week or more' });
  await later.locator('summary').click();
  await expect(later).toHaveAttribute('open', '');
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(await backdrop.boundingBox()).toEqual(viewportBounds);
  await page.getByRole('link', { name: 'View topic details', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Watawat at Lupang Hinirang' })).toBeVisible();
});

test('the answered cards at the end of a trial stay clear of the words', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/sets/watawat-at-lupang-hinirang/try');
  for (let index = 0; index < 5; index += 1) {
    await page.getByRole('button', { name: 'Show answer', exact: true }).click();
    await page.getByRole('button', { name: /^Good:/ }).click();
  }
  const top = page.locator('.trial-result-heading');
  for (const [width, textSize] of [
    [360, 100],
    [390, 100],
    [404, 110],
    [430, 120],
    [640, 100],
    [670, 110],
    [744, 100],
    [1032, 100],
  ]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate((percent) => {
      document.documentElement.style.fontSize = `${percent}%`;
    }, textSize);
    await expect(top.locator('.answered-cards')).toBeVisible();
    const gap = await top.evaluate((element) => {
      const cards = Array.from(element.querySelectorAll('.answered-cards > li'), (card) =>
        card.getBoundingClientRect(),
      );
      const lines = Array.from(element.querySelectorAll('h1, :scope > p')).flatMap((words) => {
        const range = document.createRange();
        range.selectNodeContents(words);
        return Array.from(range.getClientRects());
      });
      return Math.min(
        ...cards.flatMap((card) => lines.map((line) => Math.max(card.left - line.right, card.top - line.bottom))),
      );
    });
    expect(gap, `${width} px wide, text at ${textSize}%`).toBeGreaterThan(3);
  }
});

test('trial sources appear only in Card details and links offer a 48-pixel target', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/sign-in');
  await expectTouchTarget(page.getByRole('link', { name: 'Forgot password?' }));
  await openSignup(page, '/register');
  await expectTouchTarget(page.getByRole('link', { name: 'Sign in', exact: true }));
  const details = page.getByRole('button', { name: 'Card details', exact: true });
  const citationTrigger = details.or(page.getByRole('button', { name: 'Source', exact: true }));
  const source = page.getByRole('link', { name: 'Republic Act No. 4166 (1964)' });
  await page.goto('/sets/watawat-at-lupang-hinirang');
  await expect(page.getByRole('region', { name: 'Sample question' })).toHaveText(/\S/);
  await expect(citationTrigger).toHaveCount(0);
  await expect(source).toHaveCount(0);
  await page.getByRole('link', { name: 'Try 5 cards' }).click();
  const showAnswer = page.getByRole('button', { name: 'Show answer' });
  await expect(showAnswer).toBeVisible();
  await expect(citationTrigger).toHaveCount(0);
  await expect(source).toHaveCount(0);
  await showAnswer.click();
  await expectTouchTarget(details);
  await expect(source).toHaveCount(0);
  await waitForCardTurn(page);
  await details.click();
  const dialog = page.getByRole('dialog', { name: 'Card details' });
  await expect(dialog.getByRole('heading', { level: 3 })).toHaveCount(0);
  const done = dialog.getByRole('button', { name: 'Close card details' });
  await expect(done).toHaveCSS('color', 'rgb(47, 42, 138)');
  await expect(done).toHaveCSS('background-image', /^radial-gradient\(/);
  await expect(done).toHaveCSS('border-top-style', 'solid');
  await expectTouchTarget(done);
  const gutterDifference = () =>
    done.evaluate((button) => {
      const dialogBounds = button.closest('dialog')!.getBoundingClientRect();
      const buttonBounds = button.getBoundingClientRect();
      const top = buttonBounds.top - dialogBounds.top;
      const right = dialogBounds.right - buttonBounds.right;
      return Math.abs(top - right);
    });
  expect(await gutterDifference()).toBeLessThan(1);
  await expectTouchTarget(source);
  await expect(dialog.getByRole('link', { name: 'Republic Act No. 4166 (1964)' })).toHaveAttribute(
    'href',
    'https://lawphil.net/statutes/repacts/ra1964/ra_4166_1964.html',
  );
  await expect(source).toBeInViewport({ ratio: 1 });

  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await expectWordOnOneLine(dialog.getByRole('heading', { name: 'Card details' }), 'details');
  await source.scrollIntoViewIfNeeded();
  await expect(done).toBeInViewport({ ratio: 1 });
  expect(await gutterDifference()).toBeLessThan(1);
  await page.addStyleTag({
    content: '.review-detail-dialog button:not(:active)::after { --reduced-motion-transition: opacity 5s !important; }',
  });
  await done.click();
  await expect(dialog).toHaveCount(0, { timeout: 1_000 });
  await page.getByRole('button', { name: 'Back to question' }).click();
  await expect(citationTrigger).toHaveCount(0);
  await expect(source).toHaveCount(0);
});

test('invitation and guide text keep room for whole words at 320 pixels with 200% text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route('**/*.woff2', (route) => route.abort());
  await page.goto('/join');
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await expectWordOnOneLine(page.getByRole('heading', { name: 'Join Revue' }), 'Revue');
  await expectTouchTarget(page.getByRole('button', { name: 'Continue', exact: true }));
  const browse = page.getByRole('link', { name: 'Browse reviewers' });
  await expectWordOnOneLine(browse, 'reviewers');
  const gapDifference = await browse.evaluate((link) => {
    const bounds = link.getBoundingClientRect();
    const panel = link.closest('section')!.getBoundingClientRect();
    return Math.abs(bounds.left - panel.left - (panel.right - bounds.right));
  });
  expect(gapDifference).toBeLessThan(1);
  await browse.click();
  await expect(page.getByRole('heading', { name: 'Reviewers' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('the compact trial bar gives long answers their own scroll area on phones', async ({ page }, info) => {
  const answer = 'The JVM takes bytecode and runs it on the current platform. '.repeat(18).trim();
  const question = 'Who led the soldiers Magellan fought at Mactan in 1521?';
  const cards = [
    { ...historyCards.cards[0]!, answer },
    { ...historyCards.cards[1]!, question },
    ...historyCards.cards.slice(2),
  ];
  await page.route('**/demo-cards', (route) => route.fulfill({ json: { ...historyCards, cards } }));
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/sets/watawat-at-lupang-hinirang/try');
  const hint = page.getByText('Trial · Progress isn’t saved');
  const frame = page.locator('.review-card-content > .review-card-frame');
  await expect(page.getByText('Card 1 of 5', { exact: true })).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const [hintBounds, frameBounds] = await Promise.all([hint.boundingBox(), frame.boundingBox()]);
  expect(frameBounds!.y - hintBounds!.y - hintBounds!.height).toBeGreaterThanOrEqual(9);
  await page.getByRole('button', { name: 'Show answer' }).click();
  const reading = page.locator('.review-card-content');
  const ratings = page.getByRole('group', { name: 'Rate your answer' });
  await expect(reading).toHaveCSS('overflow-y', 'auto');
  await expect(ratings.getByText('Right after a pause', { exact: true })).toBeVisible();
  const dock = (await ratings.boundingBox())!;
  const buttons = await ratings.getByRole('button').all();
  for (const button of buttons) {
    await expect(button).toBeInViewport({ ratio: 1 });
    const bounds = (await button.boundingBox())!;
    expect(bounds.width).toBeGreaterThanOrEqual(48);
    expect(bounds.height).toBeGreaterThanOrEqual(48);
  }
  const [missed, hard, good, easy] = await Promise.all(buttons.map(async (button) => (await button.boundingBox())!));
  expect(hard!.y).toBe(missed!.y);
  expect(good!.x).toBe(missed!.x);
  expect(good!.y).toBeGreaterThan(missed!.y);
  expect(easy!.x).toBe(hard!.x);
  expect(easy!.y).toBe(good!.y);
  await reading.evaluate((element) => (element.scrollTop = element.scrollHeight));
  const details = page.getByRole('button', { name: 'Card details', exact: true });
  await expect(details).toBeInViewport({ ratio: 1 });
  expect((await details.boundingBox())!.y + (await details.boundingBox())!.height).toBeLessThanOrEqual(dock.y);
  expect(await ratings.boundingBox()).toEqual(dock);
  await waitForCardTurn(page);
  await details.click();
  const dialog = page.getByRole('dialog', { name: 'Card details' });
  await expect(dialog.getByText('Note 1.')).toBeVisible();
  await expect(dialog.getByText(/Grade 6 book/)).toBeVisible();
  await page.screenshot({ path: info.outputPath('compact-trial-details.png') });
  await dialog.getByRole('button', { name: 'Close card details' }).click();
  await expect(details).toBeFocused();
  await page.screenshot({ path: info.outputPath('compact-trial-phone.png') });

  await page.setViewportSize({ width: 768, height: 920 });
  await expect(reading).toHaveCSS('overflow-y', 'visible');
  await expect(ratings.getByText('Right after a pause', { exact: true })).toBeVisible();
  const tabletRows = await Promise.all(buttons.map(async (button) => (await button.boundingBox())!.y));
  expect(new Set(tabletRows).size).toBe(1);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await expect(reading).toHaveCSS('overflow-y', 'visible');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await ratings.getByRole('button', { name: /^Good:/ }).click();
  await expect(page.locator('[data-card-frame]').getByText('Card 2 of 5', { exact: true })).toBeVisible();
  await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
  await page.getByRole('button', { name: 'Show answer' }).click();
  const revealedHeight = await frame.evaluate((element) => element.clientHeight);
  await waitForCardTurn(page);
  await page.getByRole('button', { name: 'Back to question' }).click();
  await expect(page.getByRole('heading', { name: question })).toBeFocused();
  expect(await frame.evaluate((element) => element.clientHeight)).toBe(revealedHeight);
  await waitForCardTurn(page);
  await page.getByRole('button', { name: 'Back to answer' }).click();
  await expect(page.getByRole('heading', { name: historyCards.cards[1]!.answer })).toBeFocused();
  expect(await frame.evaluate((element) => element.clientHeight)).toBe(revealedHeight);
});

test('keyboard reveal and tabbing keep enlarged answers and ratings reachable with either motion setting @student-journey', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route('**/*.woff2', (route) => route.abort());
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/sets/watawat-at-lupang-hinirang/try');
    const show = page.getByRole('button', { name: 'Show answer', exact: true });
    await expect(show).toBeVisible();
    await page.evaluate(async () => {
      document.documentElement.style.fontSize = '200%';
      await document.fonts.ready;
    });
    await show.focus();
    await page.keyboard.press('Enter');
    const answer = page.getByRole('heading', { name: 'July 4. Naging Republic Day na lang yun noong 1964' });
    await expect(answer).toBeFocused();
    await expect(answer).toBeInViewport({ ratio: 1 });
    const answerFace = page.locator('[data-card-frame] .review-back');
    const badge = answerFace.getByText('Answer', { exact: true });
    const back = answerFace.getByRole('button', { name: 'Back to question' });
    await expect
      .poll(async () => {
        const [badgeBox, backBox] = await Promise.all([badge.boundingBox(), back.boundingBox()]);
        return badgeBox && backBox ? backBox.y - (badgeBox.y + badgeBox.height) : -1;
      })
      .toBeGreaterThan(0);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Card details' })).toBeFocused();
    for (const rating of ['Missed', 'Hard', 'Good', 'Easy']) {
      await page.keyboard.press('Tab');
      const button = page.getByRole('button', { name: new RegExp(`^${rating}:`) });
      await expect(button).toBeFocused();
      // Native focus scrolling can round a fractional CSS-pixel edge at the viewport boundary.
      await expect
        .poll(async () => {
          const bounds = await button.boundingBox();
          return bounds !== null && bounds.y >= -1 && bounds.y + bounds.height <= 569;
        })
        .toBe(true);
    }
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-card-frame]').getByText('Card 2 of 5', { exact: true })).toBeVisible();
  }
});

test('rapid flip reversals start at the current angle on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/sets/totoo-ba-yan/try');
  const card = page.locator('[data-card-frame]');
  const angleAt = (progress: number) =>
    card.evaluate((element, fraction) => {
      const animations = element.getAnimations();
      for (const animation of animations) {
        animation.pause();
        animation.currentTime = Number(animation.effect!.getTiming().duration) * fraction;
      }
      const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
      return (Math.atan2(matrix.m31, matrix.m11) * 180) / Math.PI;
    }, progress);

  await page.getByRole('button', { name: 'Show answer' }).press('Enter');
  const turningToAnswer = await angleAt(0.3);
  expect(turningToAnswer).toBeGreaterThan(90);
  expect(turningToAnswer).toBeLessThan(178);
  await page.getByRole('button', { name: 'Back to question' }).press('Enter');
  expect(Math.abs((await angleAt(0)) - turningToAnswer)).toBeLessThan(2);

  const turningToQuestion = await angleAt(0.3);
  expect(turningToQuestion).toBeGreaterThan(2);
  expect(turningToQuestion).toBeLessThan(90);
  await page.getByRole('button', { name: 'Back to answer' }).press('Enter');
  expect(Math.abs((await angleAt(0)) - turningToQuestion)).toBeLessThan(2);
});

test('the edge of the widest study card moves at most 60 px a frame while it turns', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 740 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/sets/watawat-at-lupang-hinirang/try');
  await page.getByRole('button', { name: 'Show answer' }).press('Enter');
  const { cardWidth, longestMove } = await page.locator('[data-card-frame]').evaluate((card: HTMLElement) => {
    const [turn] = card.getAnimations();
    turn.pause();
    const edges = Array.from({ length: 36 }, (_, frame) => {
      turn.currentTime = (frame * 1000) / 60;
      return card.getBoundingClientRect().left;
    });
    const moves = edges.slice(1).map((edge, frame) => Math.abs(edge - edges[frame]));
    return { cardWidth: card.offsetWidth, longestMove: Math.max(...moves) };
  });
  expect(cardWidth).toBe(704);
  expect(longestMove).toBeGreaterThan(0);
  expect(longestMove).toBeLessThan(60);
});

test('a turn shows only the face toward the viewer, also when reversed after the faces swap', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/sets/watawat-at-lupang-hinirang/try');
  await expect(page.getByRole('button', { name: 'Show answer' })).toBeVisible();

  const wrongFaces = await page.evaluate(async () => {
    const card = document.querySelector<HTMLElement>('[data-card-frame]')!;
    const [question, answer] = [...card.children];
    const press = (name: string) =>
      [...document.querySelectorAll('button')].find((button) => button.textContent?.includes(name))!.click();
    const edgeOnTolerance = Math.sin(Math.PI / 180);
    const wrong: string[] = [];
    const stepThrough = (turn: string, animations: Animation[], until: number, step: number) => {
      for (let time = 0; time <= until; time += step) {
        for (const animation of animations) animation.currentTime = time;
        const facing = new DOMMatrixReadOnly(getComputedStyle(card).transform).m11;
        if (Math.abs(facing) < edgeOnTolerance) continue;
        const [toward, away] = facing > 0 ? [question, answer] : [answer, question];
        const shown = `${getComputedStyle(toward).opacity}/${getComputedStyle(away).opacity}`;
        if (shown !== '1/0') wrong.push(`${turn} ${time} ms: ${shown}`);
      }
    };
    press('Show answer');
    await new Promise(requestAnimationFrame);
    const reveal = card.getAnimations({ subtree: true });
    for (const animation of reveal) animation.pause();
    stepThrough('reveal', reveal, 180, 2);
    press('Back to question');
    await new Promise(requestAnimationFrame);
    const reversal = card.getAnimations({ subtree: true });
    for (const animation of reversal) animation.pause();
    stepThrough('reversal', reversal, 320, 4);
    return wrong;
  });
  expect(wrongFaces).toEqual([]);
});

test('the side toward the viewer darkens next to edge-on and is clear facing the viewer, also when reversed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/sets/watawat-at-lupang-hinirang/try');
  await expect(page.getByRole('button', { name: 'Show answer' })).toBeVisible();

  const problems = await page.evaluate(async () => {
    const card = document.querySelector<HTMLElement>('[data-card-frame]')!;
    const press = (name: string) =>
      [...document.querySelectorAll('button')].find((button) => button.textContent?.includes(name))!.click();
    const shadeOf = (side: Element) => Number(getComputedStyle(side.querySelector('.review-face-shade')!).opacity);
    const found: string[] = [];
    let previous = 0;
    const stepThrough = (turn: string, animations: Animation[], until: number) => {
      for (let time = 0; time <= until; time += 4) {
        for (const animation of animations) animation.currentTime = time;
        const matrix = new DOMMatrixReadOnly(getComputedStyle(card).transform);
        const angle = Math.abs((Math.atan2(matrix.m31, matrix.m11) * 180) / Math.PI);
        const shade = shadeOf(card.children[angle < 90 ? 0 : 1]);
        const moment = `${turn} ${time} ms at ${angle.toFixed(0)}°: shade ${shade.toFixed(2)}`;
        if (Math.abs(angle - 90) < 8 && shade < 0.7) found.push(`${moment}, too light next to edge-on`);
        if ((angle < 35 || angle > 145) && shade > 0) found.push(`${moment}, not clear facing the viewer`);
        if (Math.abs(shade - previous) > 0.15) found.push(`${moment}, jumped from ${previous.toFixed(2)}`);
        previous = shade;
      }
    };
    press('Show answer');
    await new Promise(requestAnimationFrame);
    const reveal = card.getAnimations({ subtree: true });
    for (const animation of reveal) animation.pause();
    stepThrough('reveal', reveal, 180);
    press('Back to question');
    await new Promise(requestAnimationFrame);
    const reversal = card.getAnimations({ subtree: true });
    for (const animation of reversal) animation.pause();
    stepThrough('reversal', reversal, 600);
    for (const animation of reversal) animation.finish();
    const settled = [...card.children].map(shadeOf);
    if (settled.some((shade) => shade !== 0)) found.push(`settled shades ${settled.join(' / ')}`);
    return found;
  });
  expect(problems).toEqual([]);
});

test('the Trial ratings take taps once they have faded in, or at once with reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion });
    await page.goto('/sets/watawat-at-lupang-hinirang/try');
    await expect(page.getByRole('button', { name: 'Show answer' })).toBeVisible();

    const tapsReachMissed = await revealAndCheckTapsOnMissed(page);
    expect(tapsReachMissed).toEqual({ beforeFadeEnds: reducedMotion === 'reduce', afterFadeEnds: true });
  }
});

test('the answer face is rastered before the card turns edge-on', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/sets/watawat-at-lupang-hinirang/try');
  const show = page.getByRole('button', { name: 'Show answer' });
  await expect(show).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  const cdp = await context.newCDPSession(page);
  const { result } = await cdp.send('Runtime.evaluate', { expression: "document.querySelector('.review-back')" });
  const { node } = await cdp.send('DOM.describeNode', { objectId: result.objectId });
  const answerLayers = new Set<string>();
  cdp.on('LayerTree.layerTreeDidChange', ({ layers }) => {
    for (const layer of layers ?? []) if (layer.backendNodeId === node.backendNodeId) answerLayers.add(layer.layerId);
  });
  await cdp.send('LayerTree.enable');
  await page.evaluate(() => {
    const card = document.querySelector<HTMLElement>('[data-card-frame]')!;
    const answer = document.querySelector<HTMLElement>('.review-back')!;
    addEventListener(
      'click',
      () => {
        performance.mark('reveal');
        requestAnimationFrame(() => {
          const [turn, swap] = [card.getAnimations()[0], answer.getAnimations()[0]];
          void turn.finished.then(() => {
            const revealedAt = performance.getEntriesByName('reveal')[0].startTime;
            const edgeOn = Number(turn.startTime) + Number(swap.effect!.getTiming().delay);
            document.body.dataset.edgeOnAfterReveal = String(edgeOn - revealedAt);
          });
        });
      },
      { capture: true, once: true },
    );
  });

  type TraceEvent = { name: string; ph: string; ts: number; args?: { tileData?: { layerId?: number } } };
  const events: TraceEvent[] = [];
  const traced = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
  cdp.on('Tracing.dataCollected', ({ value }) => events.push(...(value as object[] as TraceEvent[])));
  await cdp.send('Tracing.start', {
    categories: 'blink.user_timing,disabled-by-default-devtools.timeline',
    transferMode: 'ReportEvents',
  });
  await show.click();
  await expect(page.locator('body[data-edge-on-after-reveal]')).toHaveCount(1);
  await cdp.send('Tracing.end');
  await traced;

  const edgeOnAfterReveal = Number(await page.locator('body').getAttribute('data-edge-on-after-reveal'));
  const reveal = events.find((event) => event.name === 'reveal')!;
  const answerRasterTimes = events
    .filter((event) => event.name === 'RasterTask' && event.ph === 'X')
    .filter((event) => answerLayers.has(String(event.args?.tileData?.layerId)))
    .map((event) => Math.round((event.ts - reveal.ts) / 1000 - edgeOnAfterReveal));
  expect(answerLayers.size).toBeGreaterThan(0);
  expect(answerRasterTimes.some((time) => time < 0)).toBe(true);
  expect(answerRasterTimes.filter((time) => time >= 0 && time < 120)).toEqual([]);
});

for (const [width, height] of [
  [320, 568],
  [375, 667],
  [744, 1133],
] as const) {
  test(`revealing a trial slides the rating dock up at its full size, without a jump, at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/sets/watawat-at-lupang-hinirang/try');
    const show = page.getByRole('button', { name: 'Show answer' });
    await expect(show).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    const frames = await show.evaluate(async (button: HTMLButtonElement) => {
      const dock = document.querySelector<HTMLElement>('.review-dock')!;
      const card = document.querySelector<HTMLElement>('[data-card-frame]')!;
      const before = dock.getBoundingClientRect();
      const showAnswerBefore = button.getBoundingClientRect();
      button.click();
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const resize = dock.getAnimations().find((animation) => animation.effect?.getTiming().duration !== 0);
      const dockAnimations = dock.getAnimations({ subtree: true });
      for (const animation of dockAnimations) animation.pause();
      const fadingLayer = dock.querySelector<HTMLElement>('[inert]')!;
      const fadeOut = fadingLayer
        .getAnimations()
        .find((animation) => animation instanceof CSSAnimation && animation.animationName === 'review-actions-out')!;
      const showAnswerShift = Math.max(
        ...[0, 0.5, 0.99].map((fraction) => {
          for (const animation of dockAnimations) {
            animation.currentTime = Number(fadeOut.effect!.getTiming().duration) * fraction;
          }
          const showAnswer = fadingLayer.querySelector('button')!.getBoundingClientRect();
          return Math.max(
            Math.abs(showAnswer.top - showAnswerBefore.top),
            Math.abs(showAnswer.left - showAnswerBefore.left),
            Math.abs(showAnswer.width - showAnswerBefore.width),
          );
        }),
      );
      const turnTiming = {
        duration: card.getAnimations()[0].effect!.getTiming().duration,
        easing: getComputedStyle(card).transitionTimingFunction,
      };
      const ratingsFade = dock.querySelector('.review-ratings-reveal')!.getAnimations()[0];
      const dockTiming = { duration: resize?.effect?.getTiming().duration, easing: resize?.effect?.getTiming().easing };
      const reading = document.querySelector('.review-card-content')!;
      const measureDock = (fraction: number) => {
        for (const animation of dock.getAnimations()) {
          animation.currentTime = Number(animation.effect!.getTiming().duration) * fraction;
        }
        const { top, bottom, height } = dock.getBoundingClientRect();
        return { top, bottom, height, gapAbove: top - reading.getBoundingClientRect().bottom };
      };
      const start = measureDock(0);
      const pageOverflow = document.documentElement.scrollHeight - innerHeight;
      const middle = measureDock(0.5);
      const end = measureDock(1);
      const flip = card.getAnimations()[0];
      flip.pause();
      const clipClearance = () => {
        const turned = card.getBoundingClientRect();
        const clearances = [];
        for (let box = card.parentElement; box && box !== document.body; box = box.parentElement) {
          if (getComputedStyle(box).overflow === 'visible') continue;
          const edge = box.getBoundingClientRect();
          clearances.push(
            turned.top - edge.top,
            edge.bottom - turned.bottom,
            turned.left - edge.left,
            edge.right - turned.right,
          );
        }
        return Math.min(...clearances);
      };
      const turningClearance = [0.1, 0.2, 0.25, 0.3, 0.5, 0.75].map((progress) => {
        flip.currentTime = Number(flip.effect!.getTiming().duration) * progress;
        return clipClearance();
      });
      return {
        topBefore: before.top,
        tops: [start.top, middle.top, end.top],
        heights: [start.height, middle.height, end.height],
        gapAbove: Math.max(start.gapAbove, middle.gapAbove, end.gapAbove),
        bottomShift: Math.abs(end.bottom - before.bottom),
        pageOverflow,
        showAnswerShift,
        minimumClearance: Math.min(...turningClearance),
        turnTiming,
        dockTiming,
        ratingsFadeDuration: ratingsFade.effect!.getTiming().duration,
      };
    });

    expect(frames.dockTiming).toEqual(frames.turnTiming);
    expect(frames.ratingsFadeDuration).toBe(frames.turnTiming.duration);
    const [startTop, middleTop, endTop] = frames.tops;
    expect(startTop).toBeCloseTo(frames.topBefore, 0);
    expect(middleTop).toBeLessThan(startTop);
    expect(middleTop).toBeGreaterThan(endTop);
    expect(Math.max(...frames.heights) - Math.min(...frames.heights)).toBeLessThan(1);
    if (width < 640) {
      expect(frames.bottomShift).toBeLessThan(1);
      expect(frames.gapAbove, 'the card is cut off above the dock').toBeLessThan(9);
    }
    expect(frames.pageOverflow).toBe(0);
    expect(frames.showAnswerShift).toBeLessThan(1);
    expect(frames.minimumClearance).toBeGreaterThanOrEqual(0);
  });
}

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`showing a trial answer on a sideways phone keeps the page still, with motion set to ${reducedMotion}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.emulateMedia({ reducedMotion });
    await page.goto('/sets/watawat-at-lupang-hinirang/try');
    const show = page.getByRole('button', { name: 'Show answer' });
    await expect(show).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    const reveal = await show.evaluate(async (button: HTMLButtonElement) => {
      const dock = document.querySelector('.review-dock')!;
      scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
      const scrollAtTap = scrollY;
      // WebKit scrolls the page up by itself during this tap. This suite runs in Chromium, so the test does it.
      dock.addEventListener('click', () => scrollTo({ top: 58, behavior: 'instant' }), { once: true });
      button.click();
      await new Promise(requestAnimationFrame);
      const animations = document.getAnimations();
      for (const animation of animations) {
        animation.pause();
        animation.currentTime = 0;
      }
      const card = document.querySelector('.review-card-frame')!;
      const gapAtStart = dock.getBoundingClientRect().top - card.getBoundingClientRect().bottom;
      for (const animation of animations) animation.finish();
      return { scrollAtTap, gapAtStart };
    });
    expect(reveal.scrollAtTap).toBeGreaterThan(58);
    expect(reveal.gapAtStart).toBeGreaterThan(0);

    const answer = page.locator('[data-card-frame] .review-back .review-reading h2');
    await expect(answer).toBeFocused();
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
    expect(await page.evaluate(() => scrollY)).toBe(reveal.scrollAtTap);
    await expect(answer).toBeInViewport({ ratio: 1 });
    const easy = page.getByRole('button', { name: /^Easy:/ });
    await expect(easy).toBeInViewport({ ratio: 1 });

    await easy.click();
    await expect(page.locator('[data-card-frame]').getByText('Card 2 of 5', { exact: true })).toBeInViewport({
      ratio: 1,
    });
  });
}

async function openTrialWithFirstCard(page: Page, question: string, answer: string) {
  await page.route('**/api/v1/public-sets/watawat-at-lupang-hinirang/demo-cards', async (route) => {
    const response = await route.fetch();
    const trial = await response.json();
    Object.assign(trial.cards[0], { question, answer });
    await route.fulfill({ response, json: trial });
  });
  await page.goto('/sets/watawat-at-lupang-hinirang/try');
  await expect(page.getByRole('heading', { name: question, exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

test('a trial answer that would open under the phone header moves just below it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 480 });
  await openTrialWithFirstCard(
    page,
    'Bakit kailangang i-check muna yung airway bago yung ibang vital signs ng pasyente? Bakit kailangang i-check muna yung airway bago yung ibang vital signs ng pasyente, kahit may lagnat at ubo siya?',
    'Check the airway first, then breathing, then circulation, and call for help early. Check the airway first, then breathing, then circulation, and call for help early if it is still blocked.',
  );
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  await page.getByRole('button', { name: 'Show answer' }).click();

  const answer = page.locator('.review-back .review-reading h2');
  await expect(answer).toBeFocused();
  const header = (await page.locator('.phone-page-header').boundingBox())!;
  const gap = (await answer.boundingBox())!.y - header.y - header.height;
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(9);
});

test('a long trial card shrinks its text on a small phone to stay above the ratings', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 763 });
  await openTrialWithFirstCard(
    page,
    'Umalis ka ng 7:15 AM, 45 minutes yung byahe, at may 10 minutes na lakad pa mula sa kanto. Anong oras ka makakarating kung may 15 minutes na traffic?',
    'Mga 8:25 AM. I-add mo yung 45 minutes na byahe, 10 minutes na lakad, at 15 minutes na traffic sa 7:15, kaya 70 minutes lahat.',
  );
  const question = page.locator('.review-front h2');
  await expect(question).toHaveCSS('font-size', '28px');

  await page.setViewportSize({ width: 320, height: 568 });
  await expect(question).toHaveCSS('font-size', '20px');
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(question).toHaveCSS('font-size', '28px');

  await page.setViewportSize({ width: 320, height: 568 });
  await expect(question).toHaveCSS('font-size', '20px');
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(page.getByRole('button', { name: 'Card details' })).toBeInViewport({ ratio: 1 });
  const card = (await page.locator('.review-card-content > .review-card-frame').boundingBox())!;
  const ratings = (await page.locator('.review-dock').boundingBox())!;
  expect(card.y + card.height).toBeLessThan(ratings.y);
});

test('a trial answer keeps its size at the tap when the question is too long to fit', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 568 });
  await openTrialWithFirstCard(
    page,
    'Ano ang tamang sagot? '.repeat(22).trim(),
    'Isang mahabang sagot. '.repeat(8).trim(),
  );
  const answer = page.locator('.review-back .review-reading h2');
  await expect(answer).toHaveCSS('font-size', '18px');
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(page.locator('.review-dock-after-reveal')).toBeVisible();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(answer).toHaveCSS('font-size', '18px');
});

const touchPhone = test.extend({ hasTouch: true, isMobile: true });

touchPhone('a repeated trial reveal tap cannot rate before the answer face appears', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/sets/watawat-at-lupang-hinirang/try');
  const show = page.getByRole('button', { name: 'Show answer' });
  await expect(show).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  const revealTap = await show.evaluate(async (button: HTMLButtonElement) => {
    const box = button.getBoundingClientRect();
    const card = document.querySelector<HTMLElement>('[data-card-frame]')!;
    const dock = document.querySelector<HTMLElement>('.review-dock')!;
    const answerFace = document.querySelector<HTMLElement>('.review-back')!;
    button.click();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const answerFaceAppears = Number(answerFace.getAnimations()[0].effect!.getTiming().delay);
    for (const element of [card, dock]) {
      for (const animation of element.getAnimations({ subtree: true })) {
        animation.pause();
        animation.currentTime = answerFaceAppears * 0.9;
      }
    }
    return { x: Math.round(box.left + box.width * 0.38), y: Math.round(box.top + box.height / 2) };
  });

  await expect(page.locator('[data-card-frame] .review-back')).toHaveCSS('opacity', '0');
  await page.touchscreen.tap(revealTap.x, revealTap.y);
  const position = page.locator('[data-card-frame] .review-front .review-side-label');
  await expect(position).toHaveText('Card 1 of 5');
  await page.evaluate(() => document.getAnimations().forEach((animation) => animation.finish()));
  await page.getByRole('button', { name: /^Hard:/ }).tap();
  await expect(position).toHaveText('Card 2 of 5');
});

test('Help omits the Display setting and a saved preference no longer changes the trial dock', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.addInitScript(() => localStorage.setItem('revue.solid-controls', 'true'));
  await page.goto('/sets');
  await expect(page.getByRole('heading', { name: 'Reviewers', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Help', exact: true })).toHaveCount(0);
  await page.goto('/help');
  await expect(page.getByRole('navigation', { name: 'Help and policies' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Display' })).toHaveCount(0);
  await expect(page.getByRole('switch', { name: 'Solid controls' })).toHaveCount(0);

  await page.goto('/sets/watawat-at-lupang-hinirang/try');
  const dock = page.locator('.review-dock');
  await expect(dock).toHaveCSS('backdrop-filter', /^blur\(/);
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(page.getByRole('group', { name: 'Rate your answer' })).toBeVisible();
  await expect(dock).toHaveCSS('backdrop-filter', /^blur\(/);
});

test('increased contrast makes the trial dock opaque on both card faces', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ contrast: 'more' });
  await page.goto('/sets/watawat-at-lupang-hinirang/try');
  const dock = page.locator('.review-dock');
  await expect(page.locator('[data-card-frame] .review-front')).toHaveCSS('background-image', 'none');
  await expect(dock).toHaveCSS('backdrop-filter', 'none');
  await expect(dock).toHaveCSS('background-image', 'none');
  await expect(dock).toHaveCSS('border-top-color', 'rgb(102, 116, 135)');
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(page.getByRole('group', { name: 'Rate your answer' })).toBeVisible();
  const answer = page.locator('[data-card-frame] .review-back');
  await expect(answer).toHaveCSS('background-image', 'none');
  await expect(answer).toHaveCSS('color', 'rgb(255, 255, 255)');
  expect(await answer.evaluate((element) => getComputedStyle(element, '::before').content)).toBe('none');
  expect(await answer.evaluate((element) => getComputedStyle(element, '::after').content)).toBe('none');
  await expect(dock).toHaveCSS('backdrop-filter', 'none');
  await expect(dock).toHaveCSS('background-image', 'none');
  await expect(dock).toHaveCSS('border-top-color', 'rgb(102, 116, 135)');
});

test('forced colors keeps the answer ratings visibly separate and keyboard accessible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/sets/watawat-at-lupang-hinirang/try');
  await page.getByRole('button', { name: 'Show answer' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'July 4. Naging Republic Day na lang yun noong 1964' })).toBeFocused();
  await expect(page.locator('[data-card-frame] .review-back .review-face-rim')).toHaveCSS('border-bottom-width', '3px');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Card details' })).toBeFocused();
  for (const rating of ['Missed', 'Hard', 'Good', 'Easy']) {
    const button = page.getByRole('button', { name: new RegExp(`^${rating}:`) });
    await expect(button).toHaveCSS('border-top-width', '1px');
    await expect(button).toHaveCSS('border-top-style', 'solid');
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
  }
});

test('forced colors marks the selected workspace destination on phones, tablets and desktop', async ({
  page,
  pilot,
}) => {
  await openSignup(page, pilot.signupUrl);
  await page.getByLabel('Username').fill(`forced_${randomUUID().slice(0, 16)}`);
  const password = randomUUID();
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await skipRecoveryEmail(page);
  await expect(page).toHaveURL(/\/today$/);
  await page.emulateMedia({ forcedColors: 'active' });
  const [selectedFill, selectedText] = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.cssText = 'forced-color-adjust: none; background-color: SelectedItem; color: SelectedItemText';
    document.body.append(probe);
    const { backgroundColor, color } = getComputedStyle(probe);
    probe.remove();
    return [backgroundColor, color];
  });
  const navigation = page.getByRole('navigation', { name: 'Your workspace' });

  for (const [width, height] of [
    [390, 844],
    [820, 1180],
    [1366, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    await navigation.getByRole('link', { name: 'Library', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();
    const selected = navigation.getByRole('link', { name: 'Library', exact: true });
    await expect(selected).toHaveAttribute('aria-current', 'page');
    await expect(selected).toHaveCSS('background-color', selectedFill);
    await expect(selected).toHaveCSS('color', selectedText);
    await expect(navigation.getByRole('link', { name: 'Today', exact: true })).not.toHaveCSS(
      'background-color',
      selectedFill,
    );
  }

  await page.getByRole('link', { name: 'Help', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Help', exact: true })).toHaveCount(0);
  await expect(navigation.locator('[aria-current="page"]')).toHaveCount(0);
});

test('compact account controls remain reachable at supported widths', async ({ page, pilot }) => {
  await openSignup(page, pilot.signupUrl);
  const username = `layout_${randomUUID().replaceAll('-', '').slice(0, 24)}`;
  const password = randomUUID();
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await skipRecoveryEmail(page);
  await openAccount(page);
  await expect(page.getByRole('heading', { name: 'Your account', exact: true })).toBeVisible();
  const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
  const prompt = page.getByRole('region', { name: 'Sign out of Revue?' });
  const daily = page.getByRole('radio', { name: '20 per day' }).locator('..');
  const looks = page.getByRole('group', { name: 'Appearance' });
  const library = page.getByRole('link', { name: 'Library', exact: true });
  const help = page.getByRole('link', { name: 'Help', exact: true });
  const brand = page.getByRole('link', { name: 'Revue', exact: true });

  for (const [width, height, textSize] of [
    [390, 844, '100%'],
    [768, 1024, '100%'],
    [1366, 900, '100%'],
    [320, 568, '200%'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = size;
    }, textSize);
    await expectTouchTarget(signOut);
    await expectTouchTarget(daily);
    await expectTouchTarget(library);
    await expectTouchTarget(help);
    await page.evaluate(() => document.fonts.ready);
    if (width < 640) {
      await expect(help.getByText('Help', { exact: true })).toBeHidden();
      await expect(brand).toBeHidden();
    } else {
      await expect(help.getByText('Help', { exact: true })).toBeVisible();
      await expect(help.locator(':scope > svg')).toBeVisible();
      await expect(brand.locator(':scope > svg')).toBeVisible();
      const [wordmark, helpLink] = await Promise.all([
        brand.getByText('Revue', { exact: true }).boundingBox(),
        help.boundingBox(),
      ]);
      expect(wordmark!.x + wordmark!.width).toBeLessThanOrEqual(helpLink!.x);
    }
    expect((await signOut.boundingBox())!.width).toBeLessThan(width * 0.65);
    if (textSize === '100%') {
      const choices = (await page.getByRole('group', { name: 'Daily new cards' }).boundingBox())!;
      const pictures = (await looks.boundingBox())!;
      expect(pictures.x).toBeCloseTo(choices.x, 0);
      expect(pictures.width).toBeCloseTo(choices.width, 0);
      const besideTitle =
        choices.x > (await page.getByText('For all your decks and reviewers.').boundingBox())!.x + 100;
      expect(besideTitle, `choices beside their title at ${width}px`).toBe(width >= 640);
      await signOut.click();
      const [stay, leave] = await Promise.all(
        ['Stay signed in', 'Sign out'].map((name) => prompt.getByRole('button', { name }).boundingBox()),
      );
      if (besideTitle) {
        expect(stay!.x).toBeCloseTo(choices.x, 0);
        expect(leave!.x + leave!.width).toBeCloseTo(choices.x + choices.width, 0);
      }
      expect(stay!.width).toBeCloseTo(leave!.width, 0);
      expect(stay!.y).toBeCloseTo(leave!.y, 0);
      await page.keyboard.press('Escape');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await expect(library).toHaveAttribute('href', '/library');
  await expect(page.getByRole('link', { name: 'Browse reviewers', exact: true })).toHaveCount(0);
  await expect(page.locator('a[href$="/try"]')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Try practice cards' })).toHaveCount(0);
  await help.press('Enter');
  await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your account', exact: true })).toBeVisible();
  await signOut.press('Enter');
  await expect(prompt.getByRole('button', { name: 'Stay signed in' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(signOut).toBeFocused();
  await signOut.click();
  await prompt.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});

test('the middle sample card and the sign-in card glow in light and dark', async ({ page }) => {
  const glows = [
    ['light', /rgba\(110, 92, 255, 0\.22\) 0px 0px 22px -4px/],
    ['dark', /rgba\(110, 92, 255, 0\.45\) 0px 0px 22px -4px/],
  ] as const;
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/sign-in');
  const signIn = page
    .locator('.pearl-card-elevated')
    .filter({ has: page.getByRole('heading', { name: 'Welcome back' }) });
  for (const [colorScheme, glow] of glows) {
    await page.emulateMedia({ colorScheme });
    await expect(signIn).toHaveCSS('box-shadow', glow);
  }
  await page.goto('/');
  await expect(sampleCards(page)).toHaveCount(8);
  for (const [colorScheme, glow] of glows) {
    await page.emulateMedia({ colorScheme });
    const cardGlows = page.locator('.landing-card-glow');
    await expect(cardGlows.nth(3)).toHaveCSS('box-shadow', glow);
    const strengths = await cardGlows.evaluateAll((items) => items.map((item) => getComputedStyle(item).opacity));
    expect(strengths).toEqual(['0', '0', '0', '1', '0', '0', '0', '0']);
  }
});

test('Today lights its review card only in dark, and Increase Contrast turns off its light and the lake on the finished card', async ({
  page,
}) => {
  await showTodayWithDueCards(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/today');
  const upNext = page.getByRole('region', { name: 'Up next' });
  await expect(upNext).toHaveCSS('box-shadow', /rgba\(110, 92, 255, 0\.45\) 0px 0px 22px -4px/);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(upNext).not.toHaveCSS('box-shadow', /110, 92, 255/);
  await page.emulateMedia({ colorScheme: 'dark', contrast: 'more' });
  await expect(upNext).toHaveCSS('box-shadow', 'none');

  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      json: {
        topics: [],
        studyDays: [{ date: '2026-11-30', studied: true }],
        cards: [],
        totalCards: 5,
        availableCards: 5,
        dueCards: 0,
        newCards: 0,
        nextReviewDate: null,
      },
    }),
  );
  await page.reload();
  const finished = page.getByRole('region', { name: 'Nice work today!' });
  const openLibrary = finished.getByRole('link', { name: 'Open Library' });
  const picture = finished.locator('.fireworks-sky');
  await expect(finished).toHaveCSS('border-color', 'rgb(116, 116, 124)');
  await expect(picture).toBeHidden();
  await page.emulateMedia({ contrast: 'no-preference' });
  for (const [colorScheme, shadow] of [
    ['dark', /rgba\(0, 0, 0, 0\.35\) 0px 2px 8px 0px/],
    ['light', /0px 2px 8px 0px/],
  ] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(picture).toBeVisible();
    await expect(finished).toHaveCSS('background-color', 'rgb(7, 37, 45)');
    await expect(openLibrary).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(finished).not.toHaveCSS('box-shadow', /110, 92, 255/);
    await expect(finished).toHaveCSS('box-shadow', shadow);
  }
});

/** A mouse on the link starts a fade, which must not keep the sun rising and the fireworks paused. */
async function fadeThePathLinkAsTheSunStops(page: Page) {
  const sun = page.locator('[data-sunrise]');
  await expect(sun).toBeVisible();
  const link = page.getByRole('link', { name: 'Study day 23, See your climb' });
  for (let turn = 0; (await sun.count()) > 0 && turn < 200; turn++) {
    if (turn % 2) await page.mouse.move(0, 0);
    else await link.hover();
  }
}

test('the fireworks wait for the sun, play at the day’s first finish and stay still on the next visit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await showTodayWithDueCards(page);
  await page.route('**/api/v1/cards/due?*', (route) =>
    route.fulfill({
      json: {
        topics: [],
        studyDays: [{ date: '2026-11-30', studied: true }],
        studyDay: 23,
        cards: [],
        totalCards: 5,
        availableCards: 5,
        dueCards: 0,
        newCards: 0,
        nextReviewDate: null,
      },
    }),
  );
  await page.addInitScript(() => {
    const moments: string[] = [];
    Object.assign(window, { moments });
    const watch = () => {
      const rocket = document.querySelector('.fireworks-sky[data-playing] .firework-rocket');
      if (rocket) {
        const sun = document.querySelector('[data-sunrise]') ? 'sun rising' : 'sun up';
        const moment = `${sun}, fireworks ${getComputedStyle(rocket).animationPlayState}`;
        if (moments.at(-1) !== moment) moments.push(moment);
      }
      requestAnimationFrame(watch);
    };
    watch();
  });
  await page.goto('/today');
  const moments = () => page.evaluate(() => (window as unknown as { moments: string[] }).moments);
  await fadeThePathLinkAsTheSunStops(page);
  await expect.poll(moments).toEqual(['sun rising, fireworks paused', 'sun up, fireworks running']);

  const picture = page.locator('.fireworks-sky');
  await picture.evaluate((sky) => {
    for (const animation of sky.getAnimations({ subtree: true })) animation.updatePlaybackRate(20);
  });
  await expect(picture).not.toHaveAttribute('data-playing');
  await expect(picture.locator('.firework-shell').last()).toHaveCSS('opacity', '1');

  await page.reload();
  await expect(picture).toBeVisible();
  expect(await moments()).toEqual([]);
});

test('an open menu casts a deeper shadow in dark than in light', async ({ page }) => {
  await showTodayWithDueCards(page);
  await page.setViewportSize({ width: 1032, height: 1332 });
  await page.goto('/library');
  await page.getByRole('button', { name: 'Library actions' }).click();
  const menu = page.locator('.library-actions-menu');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(menu).toHaveCSS('box-shadow', /rgba\(0, 0, 0, 0\.4\) 0px 4px 24px 0px/);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(menu).toHaveCSS('box-shadow', /0\.07\) 0px 4px 24px 0px/);
});

test('an account that can’t load shows its card below the phone logo', async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem(key, 'true'), SIGNED_IN_HINT_KEY);
  await showTodayWithDueCards(page);
  await page.route('**/api/v1/me', (route) => route.fulfill({ status: 503 }));
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 763 });
    for (const path of ['/today', '/published']) {
      await page.goto(path);
      const notice = page
        .locator('section')
        .filter({ has: page.getByRole('heading', { name: 'Your account couldn’t load' }) });
      await expect(notice).toBeVisible();
      const [logo, card] = await Promise.all([page.locator('.workspace-help').boundingBox(), notice.boundingBox()]);
      expect(card!.y, `${path} at ${width}`).toBeGreaterThan(logo!.y + logo!.height);
    }
  }
});

test('a failed account check on an open page leaves its whole card in view', async ({ page, context }) => {
  const devtools = await context.newCDPSession(page);
  for (const [path, width, height, topInset] of [
    ['/wins', 390, 763, 0],
    ['/wins', 1366, 650, 0],
    ['/wins', 1032, 1332, 0],
    ['/library', 1032, 1332, 0],
    ['/library', 390, 844, 47],
    ['/wins', 390, 844, 47],
  ] as const) {
    await test.step(`${path} at ${width} × ${height} with a top inset of ${topInset}`, async () => {
      await devtools.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: topInset } });
      await showTodayWithDueCards(page);
      await page.route('**/api/v1/me/aces', (route) => route.fulfill({ status: 503 }));
      await page.setViewportSize({ width, height });
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.route('**/api/v1/me', (route) => route.fulfill({ status: 503 }));
      await moveClockPastSessionReuse(page);
      await page.evaluate(() => {
        window.dispatchEvent(new Event('blur'));
        window.dispatchEvent(new Event('focus'));
      });
      const notice = page
        .locator('section')
        .filter({ has: page.getByRole('heading', { name: 'Your account couldn’t load' }) });
      await expect(notice).toBeVisible();
      const [card, logoRowFill, headerFill] = await Promise.all([
        notice.boundingBox(),
        page.locator('.workspace-brand > .pinned-fill').boundingBox(),
        page.locator('.workspace-page-header > .pinned-fill').boundingBox(),
      ]);
      expect(headerFill!.y).toBeGreaterThanOrEqual(card!.y + card!.height);
      const hasLogoRow = width >= 640;
      if (hasLogoRow) expect(logoRowFill!.y + logoRowFill!.height).toBeLessThanOrEqual(card!.y);
      if (!hasLogoRow && path === '/wins') {
        await page.setViewportSize({ width, height: 480 });
        const help = page.getByRole('link', { name: 'Help' });
        const helpAtRest = (await help.boundingBox())!.y;
        await page.evaluate(() => window.scrollTo({ top: 90, behavior: 'instant' }));
        const scrolled = await page.evaluate(() => window.scrollY);
        expect(scrolled).toBeGreaterThan(0);
        expect((await help.boundingBox())!.y, 'Help leaves with the card').toBeCloseTo(helpAtRest - scrolled, 0);
      }
    });
  }
});

test('a failed account check on a scrolled page shows Try again at once and keeps the learner’s place', async ({
  page,
}) => {
  await showTodayWithDueCards(page);
  await showAccountSettings(page);
  for (const [width, height] of [
    [1280, 500],
    [390, 763],
    [750, 341],
  ]) {
    await test.step(`${width} × ${height}`, async () => {
      await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'path_learner' } }));
      await page.setViewportSize({ width, height });
      await page.goto('/account');
      await page.getByRole('button', { name: 'Password', exact: true }).click();
      const password = page.getByLabel('Current password', { exact: true });
      await password.fill('half-typed');
      await page.evaluate(() => window.scrollTo({ top: 120, behavior: 'instant' }));
      await letPageScroll(page);
      const place = await page.evaluate(() => window.scrollY);
      expect(place).toBeGreaterThan(0);

      await failNextAccountCheck(page);
      const tryAgain = page.getByRole('button', { name: 'Try again' });
      await expect(tryAgain).toBeInViewport({ ratio: 1 });
      const secondFailure = page.waitForResponse('**/api/v1/me');
      await tryAgain.click();
      await secondFailure;
      await expect(tryAgain).toBeInViewport({ ratio: 1 });
      await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'path_learner' } }));
      await tryAgain.click();

      await expect(password).toBeFocused();
      await expect(password).toHaveValue('half-typed');
      expect(await page.evaluate(() => window.scrollY)).toBe(place);
    });
  }
});

test('a review paused by a failed account check never scrolls Try again away', async ({ page }) => {
  const question = 'Water moves toward the side with more dissolved particles. '.repeat(12).trim();
  const dueCards = {
    json: {
      totalCards: 1,
      availableCards: 1,
      dueCards: 1,
      newCards: 0,
      nextReviewDate: null,
      cards: [
        {
          id: '23',
          question,
          answer: 'Osmosis',
          explanation: null,
          memoryHook: null,
          source: 'Study notes',
          setTitle: 'Biology',
          publisherName: 'Revue',
          contentVersion: 1,
          version: 0,
        },
      ],
    },
  };
  const tryAgain = page.getByRole('button', { name: 'Try again' });
  const draft = page.getByRole('textbox', { name: 'Your answer (optional)' });
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'path_learner' } }));
  await page.setViewportSize({ width: 1280, height: 500 });

  await test.step('while the learner types an answer', async () => {
    await page.route('**/api/v1/cards/due?*', (route) => route.fulfill(dueCards));
    await page.goto('/review/set-1');
    await openAnswerField(page);
    await draft.fill('half-typed');
    await failNextAccountCheck(page);
    await expect(tryAgain).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 480 });
    await letPageScroll(page);
    await expect(tryAgain).toBeInViewport({ ratio: 1 });

    await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'path_learner' } }));
    await tryAgain.click();
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue('half-typed');
  });

  await test.step('when the cards arrive after the failure', async () => {
    let sendCards = () => {};
    const cardsReady = new Promise<void>((resolve) => (sendCards = resolve));
    await page.route('**/api/v1/cards/due?*', async (route) => {
      await cardsReady;
      await route.fulfill(dueCards);
    });
    await page.goto('/review/set-1');
    await expect(page.getByText('Loading your cards…')).toBeVisible();
    await failNextAccountCheck(page);
    await expect(tryAgain).toBeVisible();
    sendCards();
    await expect(page.getByText(question)).toBeAttached();
    await letPageScroll(page);
    await expect(tryAgain).toBeInViewport({ ratio: 1 });
  });
});

test('workspace navigation stays unique and reachable across layouts and enlarged text', async ({ page, pilot }) => {
  await openSignup(page, pilot.signupUrl);
  await page.getByLabel('Username').fill(`workspace_${randomUUID().slice(0, 16)}`);
  const password = randomUUID();
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await skipRecoveryEmail(page);
  await expect(page).toHaveURL(/\/today$/);
  const navigation = page.getByRole('navigation', { name: 'Your workspace' });

  for (const [width, height, textSize] of [
    [320, 568, '100%'],
    [360, 640, '100%'],
    [390, 844, '100%'],
    [640, 900, '100%'],
    [768, 1024, '100%'],
    [1023, 900, '100%'],
    [1024, 768, '100%'],
    [1366, 900, '100%'],
    [320, 568, '200%'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = size;
    }, textSize);
    if (width === 390) await expect(navigation).toHaveCSS('border-top-left-radius', '999px');
    const tablet = width >= 640 && width < 1024;
    const tabletHeaderPositions: number[][] = [];
    const headingEdges: number[] = [];
    for (const [destination, title] of [
      ['Library', 'Library'],
      ['Browse', 'Reviewers'],
      ['Wins', 'Wins'],
      ['Account', 'Account'],
      ['Help', 'Help'],
      ['Today', 'Your review'],
    ]) {
      const link = page.getByRole('link', { name: destination, exact: true });
      await expect(link).toHaveCount(1);
      await expectTouchTarget(link);
      await link.focus();
      await page.keyboard.press('Enter');
      const heading = page.getByRole('heading', { name: title, exact: true });
      await expect(heading).toBeFocused();
      headingEdges.push((await heading.boundingBox())!.x);
      const backdrop = page.locator('.page-framing');
      await expect(backdrop).toHaveCount(1);
      expect(await backdrop.boundingBox()).toEqual({ x: 0, y: 0, width, height });
      expect(await heading.evaluate((element) => getComputedStyle(element, '::after').content)).toBe(
        destination === 'Help' ? 'none' : '""',
      );
      if (destination === 'Help') await expect(link).toHaveCount(0);
      else await expect(link).toHaveAttribute('aria-current', 'page');
      await expect(navigation).toHaveCount(1);
      const firstDeckLinks = ['Library', 'Today'].includes(destination) ? 1 : 0;
      await expect(page.getByRole('link', { name: 'Browse reviewers', exact: true })).toHaveCount(firstDeckLinks);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

      if (destination === 'Help' && width === 390) {
        const back = page.getByRole('button', { name: 'Back', exact: true });
        const contentTop = await page.getByRole('main').evaluate((main) => {
          return main.getBoundingClientRect().top + Number.parseFloat(getComputedStyle(main).paddingTop);
        });
        expect((await back.boundingBox())!.y).toBeCloseTo(contentTop);
        await expect(back).toHaveCSS('font-size', '15px');
        await expect(back).toHaveCSS('color', 'rgb(55, 48, 163)');
      }

      if (tablet) {
        const brand = page.getByRole('link', { name: 'Revue', exact: true });
        await expect(brand).toBeVisible();
        const boxes = await Promise.all([brand, navigation].map((element) => element.boundingBox()));
        expect(boxes[1]!.x).toBeCloseTo((await heading.boundingBox())!.x);
        const tabs = await navigation.getByRole('link').evaluateAll((links) =>
          links.map((tab) => {
            const { x, y, width, height } = tab.getBoundingClientRect();
            return [x, y, width, height];
          }),
        );
        expect(tabs).toHaveLength(5);
        for (const [, , tabWidth, tabHeight] of tabs) {
          expect(tabWidth).toBe(tabs[0][2]);
          expect(tabHeight).toBeGreaterThanOrEqual(48);
        }
        await expect
          .poll(() => navigation.evaluate((element) => getComputedStyle(element, '::before').opacity))
          .toBe(destination === 'Help' ? '0' : '1');
        tabletHeaderPositions.push([...boxes.flatMap((box) => [box!.x, box!.y]), ...tabs.flat()]);
      }

      if (destination === 'Help' && width >= 768 && textSize === '100%') {
        const directory = page.getByRole('navigation', { name: 'Help and policies' });
        const [howItWorks, support, privacy, terms] = await Promise.all(
          ['How it works', 'Contact support', 'Privacy notice', 'Terms'].map(async (name) => {
            const link = directory.getByRole('link', { name, exact: true });
            await expectTouchTarget(link);
            return (await link.boundingBox())!;
          }),
        );
        expect(howItWorks.y + howItWorks.height).toBeLessThanOrEqual(support.y);
        expect(privacy.x).toBeCloseTo(support.x);
        expect(terms.x).toBeCloseTo(support.x);
        expect(support.y + support.height).toBeLessThanOrEqual(privacy.y);
        expect(privacy.y + privacy.height).toBeLessThanOrEqual(terms.y);
      }

      if (destination === 'Account') {
        const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
        await signOut.scrollIntoViewIfNeeded();
        await expect(signOut).toBeInViewport({ ratio: 1 });
        if (width >= 768 && textSize === '100%') {
          const hint = page.getByText('For all your decks and reviewers.');
          const choices = page.getByRole('group', { name: 'Daily new cards' });
          await expect(choices).toBeVisible();
          const [label, control] = await Promise.all([hint.boundingBox(), choices.boundingBox()]);
          expect(control!.x).toBeGreaterThanOrEqual(label!.x + label!.width);
          expect(control!.y).toBeLessThan(label!.y + label!.height);
        }
        if (width === 390) {
          const navBox = (await navigation.boundingBox())!;
          const action = (await signOut.boundingBox())!;
          expect(action.y + action.height).toBeLessThanOrEqual(navBox.y);
        }
      }
    }
    for (const edge of headingEdges) expect(edge).toBeCloseTo(headingEdges[0]);
    if (tablet) {
      expect(headingEdges[0]).toBeCloseTo(32);
      expect(tabletHeaderPositions).toHaveLength(6);
      for (const header of tabletHeaderPositions) expect(header).toEqual(tabletHeaderPositions[0]);
    }
  }

  await page.evaluate(() => document.documentElement.style.setProperty('--radius-inset', '0.5rem'));
  const { outerRadius, innerRadius, inset } = await navigation.evaluate((element) => {
    const outer = getComputedStyle(element);
    const inner = getComputedStyle(element.querySelector('[aria-current="page"]')!);
    return {
      outerRadius: Number.parseFloat(outer.borderTopLeftRadius),
      innerRadius: Number.parseFloat(inner.borderTopLeftRadius),
      inset: Number.parseFloat(outer.paddingTop) + Number.parseFloat(outer.borderTopWidth),
    };
  });
  expect(outerRadius).toBeCloseTo(innerRadius + inset);
});

test('on tall tablets and wider, the logo, tabs and Library controls stay while only the decks scroll', async ({
  page,
}) => {
  await showLibraryWithThirtyDecks(page);
  const box = async (locator: Locator) => (await locator.boundingBox())!;
  await page.emulateMedia({ colorScheme: 'light' });
  for (const [width, height, pinned] of [
    [744, 1089, true],
    [1376, 988, true],
    [1133, 700, false],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/library');
    const heading = page.getByRole('heading', { name: 'Library', exact: true });
    await expect(heading).toBeVisible();
    const search = page.getByRole('searchbox', { name: 'Search decks' });
    const parts = [
      page.getByRole('link', { name: 'Revue', exact: true }),
      page.getByRole('navigation', { name: 'Your workspace' }).getByRole('link', { name: 'Today', exact: true }),
      heading,
      search,
    ];
    const firstDeck = page.locator('.collection-grid > li').first();
    const scrollTo = async (top: number) => {
      await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), top);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(top);
      return { parts: await Promise.all(parts.map(box)), deck: await box(firstDeck) };
    };
    await expect(firstDeck).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight))
      .toBeGreaterThanOrEqual(600);
    const before = await scrollTo(0);
    const after = await scrollTo(300);
    expect(after.deck.y).toBeCloseTo(before.deck.y - 300, 0);
    for (const [index, part] of after.parts.entries()) {
      if (!pinned && index === 1 && width >= 1024) {
        expect(part.y, `${width}x${height} rail stays on screen`).toBeGreaterThanOrEqual(0);
        continue;
      }
      const expected = pinned ? before.parts[index].y : before.parts[index].y - 300;
      expect(part.y, `${width}x${height} part ${index}`).toBeCloseTo(expected, 0);
    }
    const searchBottom = after.parts[3].y + after.parts[3].height;
    const padding = await page.evaluate(
      () => Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingBlockStart) || 0,
    );
    expect(padding).toBeGreaterThanOrEqual(pinned ? searchBottom - 1 : 0);
    if (pinned) {
      const searchRow = page.locator('.library-search-row');
      expect(
        await fillDifferenceFromBackdrop(page, searchRow),
        `${width}x${height} pinned bars against the backdrop`,
      ).toBeLessThanOrEqual(3);
    }
  }
});

test('in dark, pinned Library bars match the page: flat on tall screens, a copy of the backdrop on wide ones', async ({
  page,
}) => {
  await showLibraryWithThirtyDecks(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  const searchRow = page.locator('.library-search-row');
  const openScrolled = async (width: number, height: number) => {
    await page.setViewportSize({ width, height });
    await page.goto('/library');
    await expect(page.locator('.collection-grid > li').first()).toBeVisible();
    await page.evaluate(() => window.scrollTo({ top: 300, behavior: 'instant' }));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(300);
  };
  for (const [width, height] of [
    [693, 832],
    [744, 1089],
    [1032, 1332],
  ] as const) {
    await openScrolled(width, height);
    await expectFlatFillMatchesBackdrop(page, searchRow, `${width}x${height}`);
  }
  for (const [width, height] of [
    [832, 832],
    [1440, 900],
  ] as const) {
    await openScrolled(width, height);
    await expect(searchRow.locator('.pinned-backdrop'), `${width}x${height}`).toBeVisible();
    expect(await fillDifferenceFromBackdrop(page, searchRow), `${width}x${height}`).toBeLessThanOrEqual(1);
  }
});

async function showLibraryWithThirtyDecks(page: Page) {
  const decks = Array.from({ length: 30 }, (_, index) => ({
    id: String(index + 1),
    title: `Deck ${index + 1}`,
    cardCount: 20,
    archived: false,
  }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'pinned_learner' } }));
  await page.route('**/api/v1/decks', (route) =>
    route.fulfill({ json: { items: decks, undoableDeletions: [], serverTime: new Date().toISOString() } }),
  );
  await page.route('**/api/v1/me/saved-sets?**', (route) =>
    route.fulfill({ json: { items: [], nextCursor: null, counts: { active: 0, paused: 0 } } }),
  );
}

test('from 1024 px, the Library shelves, filter and search share one row that works by touch, keyboard and rotation', async ({
  page,
}) => {
  const decks = Array.from({ length: 40 }, (_, index) => ({
    id: String(index + 1),
    title: `Deck ${index + 1}`,
    cardCount: 20,
    archived: index > 27,
  }));
  const reviewers = Array.from({ length: 2 }, (_, index) => ({
    id: String(index + 101),
    setKey: `reviewer-${index + 1}`,
    title: `Reviewer ${index + 1}`,
    description: '',
    publisherName: 'Revue',
    cardCount: 5,
    retired: false,
    saveAllowed: true,
    reviewsPaused: false,
    savedAt: '2026-12-01T00:00:00Z',
  }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'library_learner' } }));
  await page.route('**/api/v1/decks', (route) =>
    route.fulfill({ json: { items: decks, undoableDeletions: [], serverTime: new Date().toISOString() } }),
  );
  await page.route('**/api/v1/me/saved-sets?**', (route) =>
    route.fulfill({ json: { items: reviewers, nextCursor: 'next-page', counts: { active: 52, paused: 1 } } }),
  );
  await page.route('**/api/v1/cards/due**', (route) =>
    route.fulfill({
      json: {
        totalCards: 600,
        availableCards: 120,
        dueCards: 120,
        newCards: 0,
        nextReviewDate: null,
        cards: [],
        topics: [{ id: 'deck-1', title: 'Deck 1', dueCards: 120 }],
      },
    }),
  );
  const box = async (locator: Locator) => (await locator.boundingBox())!;
  const shelves = page.getByRole('group', { name: 'Library collections' });
  const filter = page.getByRole('group', { name: 'Review status' });
  const searchDecks = page.getByRole('searchbox', { name: 'Search decks' });
  const create = page.getByRole('link', { name: 'Create a deck', exact: true });

  for (const [width, height, pinned] of [
    [1024, 1332, true],
    [1440, 900, true],
    [1133, 700, false],
  ] as const) {
    await test.step(`${width} × ${height}`, async () => {
      await page.setViewportSize({ width, height });
      await page.goto('/library');
      await expect(searchDecks).toHaveAttribute('placeholder', 'Search decks');
      const [shelfBox, filterBox, searchBox, createBox] = await Promise.all(
        [shelves, filter, searchDecks, create].map(box),
      );
      for (const control of [shelfBox, filterBox, searchBox]) {
        expect(control.y).toBeCloseTo(shelfBox.y, 0);
        expect(control.height).toBeCloseTo(48, 0);
      }
      expect(searchBox.x).toBeGreaterThanOrEqual(shelfBox.x + shelfBox.width + 16);
      expect(filterBox.x).toBeCloseTo(searchBox.x + searchBox.width + 16, 0);
      expect(filterBox.x + filterBox.width).toBeCloseTo(createBox.x + createBox.width, 0);

      const firstDeck = page.getByRole('link', { name: 'Open Deck 1', exact: true });
      expect((await box(firstDeck)).y).toBeCloseTo(shelfBox.y + shelfBox.height + 24, 0);
      const [icon, badge] = await Promise.all([
        box(firstDeck.locator('.collection-icon')),
        box(firstDeck.locator('.collection-due-badge')),
      ]);
      expect(badge.x).toBeCloseTo(icon.x + icon.width - 12, 0);

      await page.getByRole('button', { name: 'Library actions', exact: true }).click();
      await expect(page.getByRole('button', { name: /^Select decks/ })).toBeVisible();
      if (pinned) {
        const headerBackdrop = await box(page.locator('.workspace-page-header > .pinned-fill'));
        expect(headerBackdrop.y + headerBackdrop.height).toBeLessThanOrEqual(searchBox.y);
      }
      await page.mouse.click(searchBox.x + 24, searchBox.y + searchBox.height / 2);
      await expect(searchDecks).toBeFocused();

      await create.focus();
      for (const control of [
        shelves.getByRole('button', { name: /^My decks/ }),
        shelves.getByRole('button', { name: /^Saved/ }),
        searchDecks,
        filter.getByRole('button', { name: 'Active 28' }),
        filter.getByRole('button', { name: 'Paused 12' }),
      ]) {
        await page.keyboard.press('Tab');
        await expect(control).toBeFocused();
      }

      await page.evaluate(() => window.scrollTo({ top: 300, behavior: 'instant' }));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(300);
      for (const control of [shelves, filter, searchDecks]) {
        expect((await box(control)).y).toBeCloseTo(pinned ? shelfBox.y : shelfBox.y - 300, 0);
      }
      if (pinned) {
        expect(await fillDifferenceFromBackdrop(page, page.locator('.workspace-page-header'))).toBeLessThanOrEqual(3);
        await page.getByRole('button', { name: 'Library actions', exact: true }).dispatchEvent('click');
        await expect(page.getByRole('button', { name: /^Select decks/ })).toBeVisible();
        const blankHeader = { x: shelfBox.x + shelfBox.width / 2, y: shelfBox.y - 8 };
        const reachesCard = await page.evaluate(
          ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('.collection-grid')),
          blankHeader,
        );
        expect(reachesCard).toBe(false);
        await page.mouse.click(blankHeader.x, blankHeader.y);
      }
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));

      const saved = await box(shelves.getByRole('button', { name: /^Saved/ }));
      await page.mouse.click(saved.x + saved.width / 2, shelfBox.y + shelfBox.height - 1);
      await expect(page.getByRole('searchbox', { name: 'Search reviewers on this page' })).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'Library pages' })).toHaveCount(0);
      await expect(page.getByRole('navigation', { name: 'Pages below the list' })).toBeVisible();
      expect((await box(filter)).y).toBeCloseTo(shelfBox.y, 0);
    });
  }

  await test.step('the loading cards hold the place of the decks', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    let sendDecks = () => {};
    const decksReady = new Promise<void>((resolve) => (sendDecks = resolve));
    await page.route('**/api/v1/decks', async (route) => {
      await decksReady;
      await route.fallback();
    });
    await page.goto('/library?shelf=mine');
    await expect(shelves).toBeVisible();
    const placeholder = page.locator('.loading-content');
    await expect(placeholder).toBeVisible();
    const loadingTop = (await box(placeholder)).y;
    sendDecks();
    const firstDeck = page.getByRole('link', { name: 'Open Deck 1', exact: true });
    await expect(firstDeck).toBeVisible();
    expect((await box(firstDeck)).y).toBeCloseTo(loadingTop, 0);
  });

  await test.step('Active and Paused keep their side and their focus when a tablet turns', async () => {
    const active = filter.getByRole('button', { name: 'Active 28' });
    await page.setViewportSize({ width: 744, height: 1089 });
    await page.goto('/library');
    await active.focus();
    const [shelfBox, filterBox, searchBox] = await Promise.all([shelves, filter, searchDecks].map(box));
    expect(searchBox.y).toBeGreaterThanOrEqual(shelfBox.y + shelfBox.height);
    for (const control of [shelfBox, filterBox, searchBox]) expect(control.height).toBeCloseTo(48, 0);
    expect(filterBox.y).toBeCloseTo(searchBox.y, 0);
    expect(filterBox.x).toBeCloseTo(searchBox.x + searchBox.width + 12, 0);
    expect(filterBox.x + filterBox.width).toBeCloseTo(shelfBox.x + shelfBox.width, 0);
    await page.setViewportSize({ width: 1133, height: 700 });
    await expect(searchDecks).toHaveAttribute('placeholder', 'Search decks');
    expect((await box(filter)).x).toBeGreaterThan((await box(searchDecks)).x);
    await expect(active).toBeFocused();
  });

  await test.step('Active and Paused stay on the right without Search', async () => {
    await page.route('**/api/v1/decks', (route) =>
      route.fulfill({
        json: { items: [{ ...decks[0], archived: true }], undoableDeletions: [], serverTime: new Date().toISOString() },
      }),
    );
    await page.setViewportSize({ width: 744, height: 1089 });
    await page.goto('/library');
    await expect(filter).toBeVisible();
    await expect(searchDecks).toHaveCount(0);
    const [shelfBox, filterBox] = await Promise.all([shelves, filter].map(box));
    expect(filterBox.x + filterBox.width).toBeCloseTo(shelfBox.x + shelfBox.width, 0);
  });
});

test('desktop workspace keeps the tabs in a rail on the left, level with the page heading', async ({ page }) => {
  const decks = Array.from({ length: 12 }, (_, index) => ({
    id: String(index + 1),
    title: `Deck ${index + 1}`,
    cardCount: 20,
    archived: false,
  }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'wide_learner' } }));
  await page.route('**/api/v1/decks', (route) =>
    route.fulfill({ json: { items: decks, undoableDeletions: [], serverTime: new Date().toISOString() } }),
  );
  await page.route('**/api/v1/me/saved-sets?**', (route) =>
    route.fulfill({ json: { items: [], nextCursor: null, counts: { active: 0, paused: 0 } } }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/library');
  const heading = page.getByRole('heading', { name: 'Library', exact: true });
  const deckTiles = page.locator('.collection-grid > li');
  await expect(deckTiles).toHaveCount(decks.length);
  const navigation = page.getByRole('navigation', { name: 'Your workspace' });
  const box = async (locator: Locator) => (await locator.boundingBox())!;
  const logo = page.getByRole('link', { name: 'Revue', exact: true });
  const [mark, today, account, help, nav, title] = await Promise.all([
    box(logo.locator('svg')),
    box(navigation.getByRole('link', { name: 'Today', exact: true })),
    box(navigation.getByRole('link', { name: 'Account', exact: true })),
    box(page.getByRole('link', { name: 'Help', exact: true })),
    box(navigation),
    box(heading),
  ]);
  expect(nav.x).toBeCloseTo(144, 0);
  expect(title.x).toBeCloseTo(nav.x + nav.width + 24, 0);
  expect(nav.y - title.y).toBeCloseTo(6, 0);
  expect(today.x).toBeCloseTo(account.x, 0);
  expect(account.y).toBeGreaterThan(today.y + today.height);
  expect(help.y + help.height / 2).toBeCloseTo(mark.y + mark.height / 2, 0);
  expect(help.x + help.width).toBeCloseTo(1296, 0);
  await page.setViewportSize({ width: 1440, height: 500 });
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(400);
  expect((await box(navigation)).y).toBeCloseTo(24, 0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator('.collection-count').first()).toHaveCSS('font-size', '13px');
  expect((await box(deckTiles.nth(2))).y).toBeCloseTo((await box(deckTiles.first())).y, 0);
  expect((await box(deckTiles.nth(3))).y).toBeGreaterThan((await box(deckTiles.first())).y);

  await page.setViewportSize({ width: 1024, height: 768 });
  const [narrowMark, narrowHelp, narrowNav] = await Promise.all([
    box(logo.locator('svg')),
    box(page.getByRole('link', { name: 'Help', exact: true })),
    box(navigation),
  ]);
  expect(narrowNav.x).toBeCloseTo(32, 0);
  expect(narrowMark.x).toBeLessThanOrEqual(narrowNav.x);
  expect(narrowHelp.x + narrowHelp.width).toBeCloseTo(992, 0);
  expect((await box(heading)).x).toBeCloseTo(narrowNav.x + narrowNav.width + 24, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1024);

  const todayLabel = navigation.getByRole('link', { name: 'Today', exact: true }).getByText('Today', { exact: true });
  await expect(todayLabel).toHaveCSS('font-size', '13px');
  await page.setViewportSize({ width: 1000, height: 768 });
  await expect(todayLabel).toHaveCSS('font-size', '15px');
  const [tabletMark, tabletNav] = await Promise.all([box(logo.locator('svg')), box(navigation)]);
  expect(tabletNav.x).toBeCloseTo(32, 0);
  expect(tabletNav.y).toBeGreaterThan(tabletMark.y + tabletMark.height);

  await page.setViewportSize({ width: 1440, height: 900 });
  const workspaceLogo = await box(logo);
  await page.goto('/how-it-works');
  await expect(logo).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const publicLogo = await box(logo);
  expect((await box(logo.locator('svg'))).width).toBeCloseTo(mark.width, 0);
  expect(publicLogo.x).toBeCloseTo(workspaceLogo.x, 0);
  expect(publicLogo.width).toBeCloseTo(workspaceLogo.width, 0);
  expect(publicLogo.height).toBeCloseTo(workspaceLogo.height, 0);
});

test('only Android phones get the larger workspace navigation inset', async ({ browser, pilot }, info) => {
  const devices = [
    ['Android phone', 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36', 20],
    ['iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', 8],
    ['Android tablet', 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36', 8],
  ] as const;
  for (const [name, userAgent, inset] of devices) {
    const context = await browser.newContext({ userAgent, viewport: { width: 390, height: 844 }, hasTouch: true });
    try {
      const page = await context.newPage();
      await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'nav_learner' } }));
      await page.route('**/api/v1/public-sets/catalog/subjects', (route) =>
        route.fulfill({ json: [{ subject: 'Practical Math', topicCount: 3 }] }),
      );
      await page.goto(`${pilot.origin}/published`);
      await expect(page.getByRole('heading', { name: 'Reviewers' })).toBeVisible();
      const bar = page.getByRole('navigation', { name: 'Your workspace' });
      const side = inset === 20 ? 20 : 16;
      await expect(page.getByRole('main')).toHaveCSS('padding-left', `${side}px`);
      await expect(page.getByRole('main')).toHaveCSS('padding-right', `${side}px`);
      await expect(bar).toHaveCSS('bottom', `${inset}px`);
      await expect(bar).toHaveCSS('backdrop-filter', /^blur\(/);
      const bounds = (await bar.boundingBox())!;
      expect(844 - bounds.y - bounds.height).toBeCloseTo(inset, 0);
      await page.screenshot({ path: info.outputPath(`${name.toLowerCase().replace(' ', '-')}-nav.png`) });
      await page.setViewportSize({ width: 768, height: 844 });
      await expect(bar).not.toHaveCSS('bottom', `${inset}px`);
    } finally {
      await context.close();
    }
  }
});

test('public header and content share gutters at narrow and wide sizes', async ({ page }) => {
  const layouts = [
    { path: '/', heading: 'Get that ‘I know this’ feeling.' },
    { path: '/sets', heading: 'Reviewers' },
    { path: '/sets/watawat-at-lupang-hinirang/try' },
  ];
  const otherPublicPages = [
    { path: '/sets/watawat-at-lupang-hinirang', heading: 'Watawat at Lupang Hinirang' },
    { path: '/sign-in', heading: 'Welcome back' },
    { path: '/how-it-works', heading: 'How rare can you go?' },
    { path: '/help', heading: 'Help' },
    { path: '/privacy', heading: 'Privacy notice' },
    { path: '/terms', heading: 'Terms' },
  ];
  for (const [width, height, gutter] of [
    [320, 568, 16],
    [820, 1180, 32],
    [1279, 800, 32],
    [1280, 800, 64],
    [1440, 1000, 144],
    [2560, 1269, 704],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto('/sets');
    const referenceLogo = page.getByRole('link', { name: 'Revue', exact: true });
    const logoFontSize = await referenceLogo.evaluate((logo) => getComputedStyle(logo).fontSize);
    const logoMarkWidth = await referenceLogo.locator('svg').evaluate((mark) => getComputedStyle(mark).width);
    const pages = width === 320 ? [...layouts, ...otherPublicPages] : layouts;
    for (const { path, heading } of pages) {
      await page.goto(path);
      const isTrial = path.endsWith('/try');
      const ready = heading
        ? page.getByRole('heading', { name: heading, level: 1, exact: true })
        : page.getByRole('button', { name: 'Show answer', exact: true });
      await expect(ready).toBeVisible();
      const backdrop = page.locator('.page-framing');
      await expect(backdrop).toHaveAttribute('aria-hidden', 'true');
      expect(await backdrop.boundingBox()).toEqual({ x: 0, y: 0, width, height });
      const header = page.getByRole('banner');
      const main = page.getByRole('main');
      for (const region of [header, main]) {
        await expect(region).toHaveClass(/\bpublic-page-column\b/);
        const edges = await region.evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return [bounds.left + parseFloat(style.paddingLeft), bounds.right - parseFloat(style.paddingRight)];
        });
        expect(edges[0]).toBeCloseTo(gutter, 0);
        expect(width - edges[1]).toBeCloseTo(gutter, 0);
      }
      if (!isTrial) {
        const logo = header.getByRole('link', { name: 'Revue', exact: true });
        await expect(logo).toHaveCSS('font-size', logoFontSize);
        await expect(logo.locator('svg')).toHaveCSS('width', logoMarkWidth);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
  }
});

test('Android phone page edges line up across public, study, and workspace screens', async ({ browser, pilot }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
    reducedMotion: 'reduce',
  });
  try {
    const page = await context.newPage();
    const open = (path: string) => page.goto(`${pilot.origin}${path}`);
    const expectPageGutter = async () => {
      const content = page.locator('main.page-gutters, main > .page-gutters');
      await expect(content).toHaveCSS('padding-left', '20px');
      await expect(content).toHaveCSS('padding-right', '20px');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
    };

    for (const path of [
      '/',
      '/how-it-works',
      '/sets',
      '/sets/watawat-at-lupang-hinirang',
      '/sign-in',
      '/forgot-password',
      '/join',
      '/register',
      '/help',
      '/privacy',
      '/terms',
      '/missing-page',
    ]) {
      if (path === '/register') await openSignup(page, pilot.signupUrl);
      else await open(path);
      await expectPageGutter();
    }

    await open('/sets/watawat-at-lupang-hinirang');
    const studyDock = page.locator('.set-detail-study');
    await expect(studyDock).toHaveCSS('bottom', '20px');
    await open('/sets/watawat-at-lupang-hinirang/try');
    await expectPageGutter();
    await page.getByRole('button', { name: 'Show answer' }).click();
    const ratings = page.locator('.review-dock-after-reveal');
    await expect(ratings).toBeInViewport({ ratio: 1 });
    const bounds = (await ratings.boundingBox())!;
    expect(844 - bounds.y - bounds.height).toBeCloseTo(20, 0);
    await waitForCardTurn(page);
    await page.getByRole('button', { name: 'Card details' }).click();
    const dialog = page.getByRole('dialog', { name: 'Card details' });
    await expect(dialog).toHaveCSS('width', '350px');
    await dialog.getByRole('button', { name: 'Close card details' }).click();
    await expect(dialog).toBeHidden();
    await page.setViewportSize({ width: 639, height: 844 });
    const card = (await page.locator('.review-card-content > .review-card-frame').boundingBox())!;
    expect(card.x).toBe(20);
    expect(card.width).toBe(599);
    expect((await ratings.boundingBox())!.x).toBe(20);
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(ratings).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.review-card-content > .review-card-frame')).toBeInViewport({ ratio: 1 });
    await expect(ratings.getByRole('button')).toHaveCount(4);
    for (const button of await ratings.getByRole('button').all()) await expectTouchTarget(button);
    await expectWordOnOneLine(ratings.getByText('Missed', { exact: true }), 'Missed');
    await page.setViewportSize({ width: 390, height: 844 });

    await openSignup(page, pilot.signupUrl);
    await page.getByLabel('Username').fill(`gutter_${randomUUID().slice(0, 16)}`);
    const password = randomUUID();
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await skipRecoveryEmail(page);
    await expect(page).toHaveURL(/\/today$/);
    for (const path of [
      '/signup-email',
      '/today',
      '/library',
      '/library/decks/new',
      '/published',
      '/account',
      '/help',
    ]) {
      await open(path);
      await expectPageGutter();
    }

    const subject = 'History';
    await page.route('**/api/v1/public-sets/catalog/subjects', (route) =>
      route.fulfill({ json: [{ subject, topicCount: 5 }] }),
    );
    await page.route('**/api/v1/public-sets?published=true*', (route) =>
      route.fulfill({
        json: Array.from({ length: 5 }, (_, index) => ({
          ...historySet,
          subject,
          setKey: `history-topic-${index}`,
          title: `History topic ${index + 1}`,
        })),
      }),
    );
    await page.setViewportSize({ width: 390, height: 480 });
    await open('/published?subject=History');
    await expect(page.getByRole('region', { name: 'Topics' })).toBeVisible();
    const help = page.getByRole('link', { name: 'Help', exact: true });
    await page.evaluate(() => window.scrollTo({ top: 250, behavior: 'instant' }));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(20);
    expect((await help.boundingBox())!.y).toBeCloseTo(20, 0);

    await page.setViewportSize({ width: 320, height: 568 });
    await open('/library');
    await expectPageGutter();
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await expectPageGutter();
    const create = page.getByRole('link', { name: 'Create a deck', exact: true });
    await create.scrollIntoViewIfNeeded();
    await expect(create).toBeInViewport({ ratio: 1 });
  } finally {
    await context.close();
  }
});

test('public pages do not bounce when dragged on phone and tablet touch screens', async ({ browser }) => {
  for (const viewport of [
    { width: 390, height: 763 },
    { width: 744, height: 1089 },
  ]) {
    const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true });
    try {
      const page = await context.newPage();
      for (const path of ['/', '/how-it-works', '/sign-in', '/help', '/privacy']) {
        await page.goto(path);
        await expect(page.locator('main')).toBeVisible();
        await expect(page.locator('html'), `${path} at ${viewport.width}px`).toHaveCSS('overscroll-behavior-y', 'none');
      }
    } finally {
      await context.close();
    }
  }
});

test('the floating phone navigation stays above the bottom edge while a long page scrolls', async ({ page, pilot }) => {
  const screen = { width: 390, height: 420 };
  await page.setViewportSize(screen);
  await openSignup(page, pilot.signupUrl);
  await page.getByLabel('Username').fill(`tabbar_${randomUUID().slice(0, 16)}`);
  const password = randomUUID();
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await skipRecoveryEmail(page);
  await expect(page).toHaveURL(/\/today$/);
  await openAccount(page);
  const signOut = page.getByRole('button', { name: 'Sign out', exact: true });
  await expect(signOut).toBeVisible();
  const bar = page.getByRole('navigation', { name: 'Your workspace' });
  await expect(page.locator('#root')).toHaveCSS('padding-block-start', '0px');
  await expect(page.locator('html')).toHaveCSS('overscroll-behavior-y', 'auto');
  await expect(bar.getByRole('link', { name: 'Account' })).toHaveAttribute('aria-current', 'page');
  await expect(bar.getByText('Account', { exact: true })).toHaveCSS('opacity', '1');
  await expect(bar.getByText('Library', { exact: true })).toHaveCSS('opacity', '0');
  await expectTouchTarget(bar.getByRole('link', { name: 'Library' }));
  expect((await bar.boundingBox())!.width).toBeLessThan(screen.width);
  const barBottom = async () => {
    const box = (await bar.boundingBox())!;
    return Math.round(box.y + box.height);
  };

  // Chrome before 129, Firefox before 133 and Safari before 18.4 also contain fixed descendants
  // of a query container. Layout containment reproduces that rule in the current browser.
  for (const olderContainment of [false, true]) {
    if (olderContainment) await page.addStyleTag({ content: '.workspace-container { contain: layout; }' });
    expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)).toBe(true);
    for (const edge of ['top', 'bottom'] as const) {
      await page.evaluate((target) => {
        window.scrollTo({ top: target === 'top' ? 0 : document.documentElement.scrollHeight, behavior: 'instant' });
      }, edge);
      expect(await barBottom()).toBe(screen.height - 8);
    }
    await signOut.scrollIntoViewIfNeeded();
    const action = (await signOut.boundingBox())!;
    expect(action.y + action.height).toBeLessThanOrEqual((await bar.boundingBox())!.y);
  }
});

test('the signup password field stays visible when the phone keyboard opens', async ({ browser, pilot }) => {
  const context = await browser.newContext({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 763 },
    screen: { width: 390, height: 844 },
  });
  try {
    const page = await context.newPage();
    await openSignup(page, pilot.signupUrl);
    const field = page.getByLabel('Password', { exact: true });
    await field.tap();
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperties(viewport, {
        height: { configurable: true, value: 240 },
        offsetTop: { configurable: true, value: 55 },
      });
      viewport.dispatchEvent(new Event('resize'));
    });
    await expect
      .poll(() =>
        field.evaluate((input) => {
          const label = (input as HTMLInputElement).labels![0].getBoundingClientRect();
          return label.top >= 55 && input.getBoundingClientRect().bottom <= 295;
        }),
      )
      .toBe(true);
    await expect(field).toBeFocused();
  } finally {
    await context.close();
  }
});

test('the signup password field responds to a pointer change without reloading', async ({ browser, pilot }) => {
  const context = await browser.newContext({
    isMobile: true,
    hasTouch: false,
    viewport: { width: 390, height: 763 },
    screen: { width: 390, height: 844 },
  });
  try {
    const page = await context.newPage();
    await openSignup(page, pilot.signupUrl);
    const field = page.getByLabel('Password', { exact: true });
    await expect(field).toBeVisible();
    const pointer = await context.newCDPSession(page);
    await pointer.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await expect.poll(() => page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    const rect = (await field.boundingBox())!;
    await pointer.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }],
    });
    await pointer.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(field).toBeFocused();
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperty(viewport, 'height', { configurable: true, value: 260 });
      viewport.dispatchEvent(new Event('resize'));
    });
    await expect.poll(() => field.evaluate((input) => input.getBoundingClientRect().bottom)).toBeLessThanOrEqual(260);
    await pointer.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await expect.poll(() => page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(false);
    await expect
      .poll(() =>
        field.evaluate((input) =>
          input.closest<HTMLElement>('.public-page-form')?.style.getPropertyValue('--touch-field-scroll-room'),
        ),
      )
      .toBe('');
    await expect(field).toBeFocused();
  } finally {
    await context.close();
  }
});

test('the phone keyboard leaves the links below the join and sign-in forms in place', async ({ browser }) => {
  const context = await browser.newContext({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 763 },
    screen: { width: 390, height: 844 },
  });
  try {
    const page = await context.newPage();
    for (const { path, field, submit, below } of [
      { path: '/join', field: 'Invite code', submit: 'Continue', below: 'Practice without an account' },
      { path: '/sign-in', field: 'Password', submit: 'Sign in', below: 'Forgot password?' },
    ]) {
      await page.goto(path);
      const action = page.getByRole('button', { name: submit, exact: true });
      const next = page.getByText(below, { exact: true });
      const gapBelowAction = async () => {
        const [actionBox, nextBox] = await Promise.all([action.boundingBox(), next.boundingBox()]);
        return Math.round(nextBox!.y - actionBox!.y - actionBox!.height);
      };
      await page.evaluate(() => document.fonts.ready);
      const closedGap = await gapBelowAction();
      await page.getByLabel(field, { exact: true }).tap();
      await page.evaluate(() => {
        Object.defineProperty(window.visualViewport!, 'height', { configurable: true, value: 360 });
        window.visualViewport!.dispatchEvent(new Event('resize'));
      });
      const keyboardRoom = () =>
        page.locator('.public-page-form').evaluate((form) => form.style.getPropertyValue('--touch-field-scroll-room'));
      await expect.poll(keyboardRoom).not.toBe('');
      expect(await gapBelowAction(), path).toBe(closedGap);
    }
  } finally {
    await context.close();
  }
});

test('long forms use document scrolling when the available keyboard viewport is short', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openSignup(page, pilot.signupUrl);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await page.getByLabel('Username').fill('form_' + randomUUID().slice(0, 12));
  await page.setViewportSize({ width: 320, height: 320 });
  const password = randomUUID();
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.route(
    '**/api/v1/auth/register',
    (route) => route.fulfill({ status: 400, json: { detail: 'That username is taken.' } }),
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  const error = page.getByRole('alert');
  await expect(error).toBeFocused();
  await expect(error).toBeInViewport();
  expect(await page.getByRole('main').evaluate((element) => getComputedStyle(element).overflowY)).toBe('visible');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await skipRecoveryEmail(page);
  await openAccount(page);
  await expect(page.getByRole('heading', { name: 'Your account', exact: true })).toBeVisible();
});

test('a failed session request offers retry before showing the signed-in workspace', async ({ page, pilot }) => {
  await openSignup(page, pilot.signupUrl);
  await page.getByLabel('Username').fill('retry_' + randomUUID().slice(0, 12));
  const password = randomUUID();
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.route('**/api/v1/me', (route) => route.abort('failed'));
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Check your connection and try again.');
  await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
  await page.unroute('**/api/v1/me');
  await page.getByRole('button', { name: 'Try again' }).click();
  await skipRecoveryEmail(page);
  await openAccount(page);
  await expect(page.getByRole('heading', { name: 'Your account', exact: true })).toBeVisible();
});

async function expectWordOnOneLine(heading: Locator, word: string) {
  const fragments = await heading.evaluate(async (element, text) => {
    await document.fonts.ready;
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const start = node.textContent?.indexOf(text) ?? -1;
      if (start === -1) continue;
      const range = new Range();
      range.setStart(node, start);
      range.setEnd(node, start + text.length);
      return range.getClientRects().length;
    }
    return 0;
  }, word);
  expect.soft(fragments, `“${word}” fits on one line`).toBe(1);
}

async function expectTouchTarget(link: Locator) {
  await link.scrollIntoViewIfNeeded();
  const target = await link.evaluate((element) => {
    const { width, height, x, y } = element.getBoundingClientRect();
    const centerX = x + width / 2;
    const centerY = y + height / 2;
    const hits = (px: number, py: number) => element.contains(document.elementFromPoint(px, py));
    const edgesHit =
      hits(centerX - 23, centerY) &&
      hits(centerX + 23, centerY) &&
      hits(centerX, centerY - 23) &&
      hits(centerX, centerY + 23);
    return { width, height, edgesHit };
  });
  expect.soft(target.width).toBeGreaterThanOrEqual(48);
  expect.soft(target.height).toBeGreaterThanOrEqual(48);
  expect.soft(target.edgesHit).toBe(true);
}
