import type { Page } from '@playwright/test';
import { test, expect, moveClockPastSessionReuse, registerLearner } from './fixtures';
import { historyCards, reviewerGroups } from '../src/test/fixtures';
import { SIGN_IN_LASTS_MS, SIGNED_IN_AT_KEY, SIGNED_IN_HINT_KEY } from '../src/shared/navigation/signedInHint';

async function runAndRender(page: Page, moduleUrl: string) {
  await page.evaluate(async (url) => {
    await import(url);
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  }, moduleUrl);
}

test('Today redirects after one account check and rechecks sign-in on reload', async ({ page, pilot }) => {
  const sessionReads: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/v1/me' || path === '/api/v1/auth/session') sessionReads.push(path);
  });

  await page.goto(`${pilot.origin}/today`);
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  expect(sessionReads).toEqual(['/api/v1/me']);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  expect(sessionReads).toEqual(['/api/v1/me', '/api/v1/auth/session']);
});

test('a launch after the sign-in cookie ended shows no workspace before sign-in', async ({ page }) => {
  await page.addInitScript(
    ([hint, signedInAt, start]) => {
      localStorage.setItem(hint, 'true');
      localStorage.setItem(signedInAt, start);
    },
    [SIGNED_IN_HINT_KEY, SIGNED_IN_AT_KEY, String(Date.now() - SIGN_IN_LASTS_MS)],
  );
  let answerCheck!: () => void;
  const held = new Promise<void>((resolve) => (answerCheck = resolve));
  await page.route('**/api/v1/me', async (route) => {
    await held;
    await route.fulfill({ status: 401 });
  });
  await page.goto('/today');
  await expect(page.getByText('Loading your account…')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Your workspace' })).toHaveCount(0);
  answerCheck();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});

test('the logo stays in place from a private address until sign-in has downloaded', async ({ page }) => {
  await page.addInitScript(() => {
    const gaps: string[] = [];
    let place: string | undefined;
    Object.assign(window, { logoGaps: gaps });
    requestAnimationFrame(function watch() {
      const logo = document.querySelector('header a[href] svg')?.getBoundingClientRect();
      const now = logo?.width ? `${logo.x},${logo.y}` : undefined;
      place ??= now;
      if (now !== place) gaps.push(`${location.pathname}: ${now ?? 'no logo'}`);
      requestAnimationFrame(watch);
    });
  });
  const requested: string[] = [];
  const release: Record<string, () => void> = {};
  async function hold(name: string, url: string) {
    const held = new Promise<void>((resolve) => (release[name] = resolve));
    await page.route(url, async (route) => {
      requested.push(name);
      await held;
      if (name === 'account check') await route.fulfill({ status: 401 });
      else await route.continue();
    });
  }
  await hold('account check', '**/api/v1/me');
  await hold('public pages', '**/assets/PublicRoutes-*.js');
  await hold('sign-in form', '**/assets/AccountForm-*.js');
  await page.goto('/today', { waitUntil: 'commit' });
  await expect(page.getByRole('link', { name: 'Revue', exact: true })).toBeVisible();
  await expect
    .poll(() => requested.toSorted(), 'sign-in downloads while the account check runs')
    .toEqual(['account check', 'public pages', 'sign-in form']);
  release['account check']();
  await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Ftoday$/);
  await expect(page.getByRole('main').getByText('Loading…')).toBeVisible();
  release['public pages']();
  release['sign-in form']();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { logoGaps: string[] }).logoGaps)).toEqual([]);
});

test('a rejected private read opens sign-in even after a recent account check', async ({ page }) => {
  let profileRequests = 0;
  let publicSessionRequests = 0;
  let dueRequests = 0;
  await page.route('**/api/v1/me', (route) => {
    profileRequests++;
    return route.fulfill({ json: { username: 'session_learner' } });
  });
  await page.route('**/api/v1/auth/session', (route) => {
    publicSessionRequests++;
    return route.fulfill({ json: { signedIn: false } });
  });
  await page.route('**/api/v1/cards/due*', (route) => {
    dueRequests++;
    return route.fulfill({ status: dueRequests === 1 ? 401 : 503 });
  });

  await page.goto('/today');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Ftoday$/);
  expect({ profileRequests, publicSessionRequests, dueRequests }).toEqual({
    profileRequests: 1,
    publicSessionRequests: 1,
    dueRequests: 1,
  });
});

test('a review that finishes loading waits for the new learner to be confirmed', async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem(key, 'true'), SIGNED_IN_HINT_KEY);
  let learner = 'learner_a';
  let verifying = false;
  let confirmed = false;
  let confirmLearner!: () => void;
  const accountCheck = new Promise<void>((resolve) => {
    confirmLearner = resolve;
  });
  await page.route('**/api/v1/me', async (route) => {
    if (learner === 'learner_b') {
      verifying = true;
      await accountCheck;
      confirmed = true;
    }
    await route.fulfill({ json: { username: learner } });
  });
  let releaseCode!: () => void;
  const reviewCode = new Promise<void>((resolve) => {
    releaseCode = resolve;
  });
  await page.route('**/assets/ReviewPage-*.js', async (route) => {
    await reviewCode;
    await route.continue();
  });
  const reviewReads: { learner?: string; confirmed: boolean }[] = [];
  const question = 'A question for the new learner';
  const previousQuestion = 'A question for the previous learner';
  await page.route('**/api/v1/cards/due*', (route) => {
    const reader = route.request().headers()['x-revue-learner'];
    reviewReads.push({ learner: reader, confirmed });
    const shown = reader === 'learner_b' ? question : previousQuestion;
    return route.fulfill({
      headers: { 'X-Revue-Learner': reader ?? learner },
      json: {
        totalCards: 1,
        availableCards: 1,
        dueCards: 1,
        newCards: 0,
        nextReviewDate: null,
        cards: [
          { ...historyCards.cards[0], id: '23', question: shown, setTitle: 'History', contentVersion: 1, version: 0 },
        ],
      },
    });
  });

  const styles = page.waitForResponse('**/assets/FlashCard-*.css');
  try {
    await page.goto('/review/set-1/start', { waitUntil: 'commit' });
    await expect(page.getByText('Loading your cards…', { exact: true })).toBeVisible();
    learner = 'learner_b';
    await page.evaluate(() => {
      const key = 'revue.session-revision';
      localStorage.setItem(key, 'new-learner');
      window.dispatchEvent(new StorageEvent('storage', { key, newValue: 'new-learner' }));
    });
    await expect.poll(() => verifying).toBe(true);
    await expect(page.getByText('Checking your session…', { exact: true })).toBeVisible();
    const moduleResponse = page.waitForResponse('**/assets/ReviewPage-*.js');
    releaseCode();
    const moduleUrl = (await moduleResponse).url();
    await (await styles).finished();
    await runAndRender(page, moduleUrl);
    expect(reviewReads).toEqual([{ learner: undefined, confirmed: false }]);
    await expect(page.getByText(previousQuestion)).toHaveCount(0);
    confirmLearner();
    await expect(page.getByRole('heading', { name: question })).toBeVisible();
    await expect(page.getByText(previousQuestion)).toHaveCount(0);
    const pausedReview = (username: string) =>
      page.evaluate((name) => localStorage.getItem(`revue.paused-review.${name}`), username);
    await expect.poll(() => pausedReview('learner_b')).toBe('set-1');
    expect(await pausedReview('learner_a')).toBeNull();
    expect(reviewReads).toEqual([
      { learner: undefined, confirmed: false },
      { learner: 'learner_b', confirmed: true },
    ]);
  } finally {
    releaseCode();
    confirmLearner();
  }
});

test('review and Help reuse the current session until the freshness window closes', async ({ page }) => {
  const checks: string[] = [];
  await page.route('**/api/v1/me', (route) => {
    checks.push('account');
    return route.fulfill({ json: { username: 'session_learner' } });
  });
  await page.route('**/api/v1/auth/session', (route) => {
    checks.push('public session');
    return route.fulfill({ json: { signedIn: true } });
  });
  await page.route('**/api/v1/cards/due*', (route) =>
    route.fulfill({
      json: {
        totalCards: 1,
        availableCards: 1,
        dueCards: 1,
        newCards: 0,
        nextReviewDate: null,
        topics: [{ id: 'set-1', title: 'History', dueCards: 1 }],
        cards: [{ ...historyCards.cards[0], id: '23', setTitle: 'History', contentVersion: 1, version: 0 }],
      },
    }),
  );
  await page.goto('/today');
  await page.getByRole('link', { name: 'Review 1 card', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Show answer' })).toBeEnabled();
  await page.getByRole('link', { name: 'Finish for now' }).click();
  await expect(page.getByRole('heading', { name: 'Your review', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Help', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Review 1 card', exact: true })).toBeEnabled();
  expect(checks).toEqual(['account']);

  await page.getByRole('link', { name: 'Help', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
  await moveClockPastSessionReuse(page);
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect.poll(() => checks).toEqual(['account', 'account']);
});

async function delaySession(page: Page, signedIn = true) {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/v1/auth/session') {
      await pending;
      return route.fulfill({ json: { signedIn } });
    }
    if (path.endsWith('/demo-cards')) return route.fulfill({ json: historyCards });
    return route.fulfill({ status: 404 });
  });
  return release;
}

for (const signedIn of [true, false]) {
  test(`blocked storage waits on repeated home visits at 375px (signed in: ${signedIn})`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('Storage blocked', 'SecurityError');
        },
      });
      new MutationObserver(() => {
        if (document.querySelector('.landing-hero')) document.documentElement.dataset.landingSeen = 'true';
      }).observe(document, { childList: true, subtree: true });
    });
    for (let visit = 1; visit <= 2; visit++) {
      const release = await delaySession(page, signedIn);
      await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'storage_learner' } }));
      await page.route('**/api/v1/cards/due*', (route) =>
        route.fulfill({
          json: {
            totalCards: 0,
            availableCards: 0,
            dueCards: 0,
            newCards: 0,
            nextReviewDate: null,
            cards: [],
          },
        }),
      );
      try {
        await page.goto('/');
        await expect(page.getByRole('status')).toHaveText('Checking your session…');
        await expect(page.getByRole('heading', { name: 'Get that ‘I know this’ feeling.' })).toHaveCount(0);
        await expect(page.locator('html')).not.toHaveAttribute('data-landing-seen');
        release();
        await expect(
          page.getByRole('heading', {
            name: signedIn ? 'Your review' : 'Get that ‘I know this’ feeling.',
            exact: true,
          }),
        ).toBeVisible();
        if (signedIn) await expect(page.locator('html')).not.toHaveAttribute('data-landing-seen');
      } finally {
        release();
      }
    }
  });
}

test('a guest sees the homepage at once while the session check is still pending', async ({ page }, info) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  const release = await delaySession(page, false);
  try {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Get that ‘I know this’ feeling.' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Start studying' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Create account' }).filter({ visible: true })).toHaveCount(0);
    const sample = page.getByRole('list', { name: /^Sample questions/ });
    const pendingBox = await sample.boundingBox();
    await page.screenshot({ path: info.outputPath('guest-home-pending.png'), fullPage: true });
    release();
    await expect(page.getByRole('link', { name: 'Sign in' }).filter({ visible: true })).toHaveCount(1);
    // The account links had their space reserved, so the page does not shift when they appear.
    expect(await sample.boundingBox()).toEqual(pendingBox);
    await expect(page.getByRole('status')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('guest-home-ready.png'), fullPage: true });
  } finally {
    release();
  }
});

test('a remembered session can open reviewers from Home while the session check is pending', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript((key) => localStorage.setItem(key, 'true'), SIGNED_IN_HINT_KEY);
  const release = await delaySession(page, false);
  await page.route('**/api/v1/public-sets/catalog/groups', (route) => route.fulfill({ json: reviewerGroups }));
  try {
    await page.goto('/');
    const browse = page.getByRole('link', { name: 'Browse reviewers' });
    await expect(page.getByText('Checking your session…')).toBeVisible();
    await browse.click();
    await expect(page).toHaveURL(/\/sets$/);
    await expect(page.getByRole('link', { name: /Watawat at Lupang Hinirang/ })).toBeVisible();
  } finally {
    release();
  }
});

test('direct Help controls work while the session check is pending', async ({ page }) => {
  const release = await delaySession(page, false);
  try {
    await page.goto('/help');
    await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Privacy notice' }).click();
    await expect(page).toHaveURL(/\/privacy$/);
  } finally {
    release();
  }
});

test('the policy list stays in view and leads back to Help', async ({ page }) => {
  await page.setViewportSize({ width: 1133, height: 700 });
  await page.goto('/help');
  await page.getByRole('link', { name: 'Privacy notice' }).click();
  const policyList = page.getByRole('navigation', { name: 'Policy navigation' });
  const terms = policyList.getByRole('link', { name: 'Terms' });
  await expect(policyList.getByRole('link', { name: 'Privacy notice' })).toHaveAttribute('aria-current', 'page');

  for (const topic of await page.locator('summary').all()) await topic.click();
  await page.getByText('The latest notice is always here.').scrollIntoViewIfNeeded();
  await expect(terms).toBeInViewport({ ratio: 1 });

  await terms.click();
  await expect(terms).toHaveAttribute('aria-current', 'page');
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByRole('heading', { name: 'Terms', level: 1 })).toBeFocused();
  await terms.click();
  await policyList.getByRole('link', { name: 'Privacy notice' }).click();
  await expect(page.getByRole('heading', { name: 'Privacy notice', level: 1 })).toBeFocused();
  await page.getByRole('button', { name: 'Back to Help' }).click();
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
});

test('Skip to content reaches the page without losing the way back to Help', async ({ page }) => {
  await page.setViewportSize({ width: 1133, height: 500 });
  await page.goto('/help');
  await page.getByRole('link', { name: 'Privacy notice' }).click();
  const backToHelp = page.getByRole('button', { name: 'Back to Help' });
  await expect(backToHelp).toBeVisible();

  await page.getByRole('link', { name: 'Skip to content' }).focus();
  await page.keyboard.press('Enter');
  const content = page.getByRole('main');
  await expect(content).toBeFocused();
  await expect.poll(async () => Math.round((await content.boundingBox())!.y)).toBe(0);

  await backToHelp.click();
  await expect(page).toHaveURL(/\/help$/);
});

for (const control of ['Terms', 'Revue', 'Skip to content'] as const) {
  test(`direct Help keeps focus on ${control} after sign-in confirmation`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const release = await delaySession(page, true);
    try {
      await page.goto('/help');
      const target = page.getByRole('link', { name: control, exact: true });
      await target.focus();
      await expect(target).toBeFocused();
      release();
      await expect(page.getByRole('navigation', { name: 'Your workspace' })).toBeVisible();
      await expect(target).toBeFocused();
    } finally {
      release();
    }
  });
}

test(`not-found navigation waits for the account at 320px`, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const release = await delaySession(page);
  try {
    await page.goto('/missing-page');
    await page.addStyleTag({ content: 'html { font-size: 200%; }' });
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeFocused();
    await expect(page.getByRole('link', { name: 'Go to the home page' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Go to Today' })).toHaveCount(0);
    release();
    const action = page.getByRole('link', { name: 'Go to Today' });
    await expect(action).toHaveAttribute('href', '/today');
    await expect(page.getByRole('link', { name: 'Go to the home page' })).toHaveCount(0);
    await action.focus();
    await expect(action).toBeFocused();
  } finally {
    release();
  }
});

for (const { from, link, code, heading } of [
  { from: '/', link: 'Start studying', code: 'SetsPage', heading: /^Get that/ },
  { from: '/help', link: 'Terms', code: 'TermsPage', heading: 'Help' },
  { from: '/wins', link: 'Account', code: 'AccountPage', heading: 'Your wins' },
]) {
  test(`Back from a page whose code is still loading shows ${from} again`, async ({ page, pilot }) => {
    if (from === '/wins') await registerLearner(page, pilot.origin);
    let releaseCode!: () => void;
    const heldCode = new Promise<void>((resolve) => {
      releaseCode = resolve;
    });
    await page.route(`**/assets/${code}-*.js`, async (route) => {
      await heldCode;
      await route.continue();
    });
    await page.goto(from);
    const previousPage = page.getByRole('heading', { name: heading });
    await expect(previousPage).toBeVisible();

    await page.getByRole('link', { name: link, exact: true }).click();
    await expect(page.getByText(/^Loading/)).toBeVisible();
    await page.goBack();
    await expect(previousPage).toBeVisible();

    const codeArrived = page.waitForResponse(`**/assets/${code}-*.js`);
    releaseCode();
    await runAndRender(page, (await codeArrived).url());
    await expect(previousPage).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${from}$`));
  });
}
