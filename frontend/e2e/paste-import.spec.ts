import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import {
  test,
  expect,
  BEFORE_MESSAGE_LEAVES,
  signOut,
  openSignup,
  skipRecoveryEmail,
  selectFromCardMenu,
  PASSWORD,
} from './fixtures';

const MIXED_PASTE = `What is an archipelago?
A group of islands.

What is a strait?

Q: What is an isthmus?
A: A narrow strip of land joining two larger land areas.`;

async function signup(page: Page, signupUrl: string) {
  await openSignup(page, signupUrl);
  const username = `paste_${randomUUID().slice(0, 16)}`;
  await page.getByLabel('Username', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await skipRecoveryEmail(page);
  await expect(page).toHaveURL(/\/today$/);
  return username;
}

async function createDeckAndOpenPaste(page: Page, title: string) {
  await page.goto('/library/decks/new');
  await page.getByLabel('Name', { exact: true }).fill(title);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await page.locator('form').getByRole('link', { name: 'Paste cards', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Paste cards', level: 1 })).toBeVisible();
}

async function previewPaste(page: Page, text: string) {
  await page.getByLabel('Questions and answers').fill(text);
  await page.getByRole('button', { name: /^Preview / }).click();
  await expect(page.getByRole('heading', { name: 'Preview cards', level: 1 })).toBeFocused();
}

async function deckCardCount(page: Page) {
  const { items } = (await (await page.request.get('/api/v1/decks')).json()) as { items: { cardCount: number }[] };
  return items.map((deck) => deck.cardCount);
}

async function hasSidewaysScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

test('the AI chat helper survives a reload while the learner is in their chat, and imports the whole reply', async ({
  page,
  pilot,
}) => {
  await signup(page, pilot.signupUrl);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.resolve() } });
  });
  await page.goto('/library/decks/new');
  await page.getByLabel('Name', { exact: true }).fill('Geography notes');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await page.getByRole('link', { name: 'Make cards with your AI chat', exact: true }).click();
  await page.getByRole('button', { name: 'Copy prompt', exact: true }).click();
  await expect(page.getByText('Prompt copied', { exact: true })).toBeVisible();

  await page.reload();
  const box = page.getByLabel('Questions and answers');
  await expect(box).toHaveAttribute('placeholder', 'Paste your AI chat’s cards here');
  await box.fill(
    'Here are 2 cards:\n\n```\n**Q:** Bay?\n**A:** An inlet.\n\nQ1: Strait?\nA1: A channel.\n```\n\nMore?',
  );
  page.on('dialog', (dialog) => void dialog.accept());
  await page.reload();
  await expect(box).toHaveValue(/Strait/);

  const previewButton = page.getByRole('button', { name: /^Preview / });
  if (await previewButton.isVisible()) await previewButton.click();
  await expect(page.getByText('Left out 2 lines that aren’t cards')).toBeVisible();
  await page.getByRole('button', { name: /^Import 2/ }).click();
  await expect(page.getByRole('heading', { name: 'Geography notes', level: 1 })).toBeVisible();
  const cards = await page.request.get(`/api/v1${new URL(page.url()).pathname.replace('/library', '')}/cards`);
  expect(((await cards.json()) as { items: unknown }).items).toMatchObject([
    { question: 'Bay?', answer: 'An inlet.' },
    { question: 'Strait?', answer: 'A channel.' },
  ]);
});

test('an expired paste destination offers sign-in and keeps the draft until discarded', async ({ page, pilot }) => {
  const username = await signup(page, pilot.signupUrl);
  await createDeckAndOpenPaste(page, 'Geography notes');
  const path = new URL(page.url()).pathname;
  let reloaded = false;
  let expired = false;
  await page.route('**/api/v1/decks', async (route) => {
    if (!reloaded || expired || route.request().method() !== 'GET') return route.continue();
    expired = true;
    await page.context().clearCookies();
    await route.fulfill({ status: 401, json: {} });
  });
  const committed = page
    .waitForEvent('framenavigated', (frame) => frame === page.mainFrame())
    .then(() => {
      reloaded = true;
    });
  await Promise.all([committed, page.reload()]);
  const text = 'What is a strait?\nA narrow waterway.';
  await previewPaste(page, text);
  await expect(page.getByRole('button', { name: 'Import 1 card' })).toHaveCount(0);
  const signIn = page.getByRole('button', { name: 'Sign in again' });
  await signIn.click();
  const confirmation = page.getByRole('dialog', { name: 'Discard your changes?' });
  await confirmation.getByRole('button', { name: 'Keep editing' }).click();
  await page.getByRole('button', { name: 'Edit text' }).click();
  await expect(page.getByLabel('Questions and answers')).toHaveValue(text);
  await page.getByRole('button', { name: 'Preview 1 card' }).click();
  await signIn.click();
  await confirmation.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page).toHaveURL((url) => url.pathname === '/sign-in' && url.searchParams.get('returnTo') === path);
  await page.getByLabel('Username or email').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === path);
  await expect(page.getByLabel('Questions and answers')).toHaveValue('');
  expect(await deckCardCount(page)).toEqual([0]);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('Create a deck hides the phone tabs and undocks its buttons until typing ends', async ({ page, pilot }) => {
    await page.setViewportSize({ width: 390, height: 763 });
    await signup(page, pilot.signupUrl);
    await page.goto('/library/decks/new');
    const name = page.getByLabel('Name', { exact: true });
    const actions = page.getByRole('button', { name: 'Create', exact: true }).locator('..');
    const nav = page.getByRole('navigation', { name: 'Your workspace' });
    await expect(actions).toHaveCSS('position', 'sticky');

    await name.tap();
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperty(viewport, 'height', { configurable: true, value: 427 });
      viewport.dispatchEvent(new Event('resize'));
    });
    await expect(nav).toBeHidden();
    await expect(actions).toHaveCSS('position', 'static');

    await name.blur();
    await expect(nav).toBeVisible();
    await expect(actions).toHaveCSS('position', 'sticky');
  });

  test('the phone Preview button docks when ready and returns to the form while typing', async ({ page, pilot }) => {
    const phone = { width: 390, height: 763 };
    await page.setViewportSize(phone);
    await signup(page, pilot.signupUrl);
    await createDeckAndOpenPaste(page, 'Phone paste entry');

    const field = page.getByLabel('Questions and answers');
    const preview = page.getByRole('button', { name: /^Preview / });
    const actions = preview.locator('..');
    const nav = page.getByRole('navigation', { name: 'Your workspace' });
    await expect(preview).toBeDisabled();
    await expect(actions).toHaveCSS('position', 'static');
    await field.fill('What is a strait?');
    await expect(preview).toBeEnabled();
    await expect(preview).toHaveText('Preview cards');
    await expect(actions).toHaveCSS('position', 'static');
    await field.fill(MIXED_PASTE);
    await expect(preview).toHaveText('Preview 3 cards');
    await expect(actions).toHaveCSS('position', 'sticky');
    const navGap = async () => (await nav.boundingBox())!.y - (await actions.boundingBox())!.y;
    const gap = await navGap();
    await page.getByText('Example and other formats', { exact: true }).tap();
    await expect.poll(navGap).toBeCloseTo(gap, 0);

    await field.tap();
    await page.setViewportSize({ ...phone, height: 610 });
    await expect(actions).toHaveCSS('position', 'static');
    await expect(field).toBeFocused();
    await page.setViewportSize(phone);
    await expect(actions).toHaveCSS('position', 'sticky');

    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperty(viewport, 'height', { configurable: true, value: 410 });
      viewport.dispatchEvent(new Event('resize'));
    });
    await expect(actions).toHaveCSS('position', 'static');
    await expect(nav).toBeHidden();
    await field.evaluate((input) => input.blur());
    await expect(nav).toBeVisible();
    await field.tap();
    await expect(nav).toBeHidden();
    const fieldBox = (await field.boundingBox())!;
    const actionsBox = (await actions.boundingBox())!;
    expect(actionsBox.y).toBeGreaterThan(fieldBox.y + fieldBox.height);
    await expect(field).toBeFocused();
    await preview.tap();
    await expect(page.getByRole('heading', { name: 'Preview cards', exact: true })).toBeFocused();
  });

  test('Paste Cards keeps a scrollable field and the phone import bar stays put when a card expands', async ({
    page,
    pilot,
  }) => {
    await page.setViewportSize({ width: 390, height: 763 });
    await signup(page, pilot.signupUrl);
    await createDeckAndOpenPaste(page, 'Pinned import');
    const field = page.getByLabel('Questions and answers');
    const cards = Array.from({ length: 3 }, (_, index) => `Question ${index + 1}?\nAnswer ${index + 1}.`).join('\n\n');
    await field.fill(cards);
    await expect(field).toHaveCSS('resize', 'none');
    expect(await field.evaluate((input) => input.scrollHeight > input.clientHeight)).toBe(true);
    await previewPaste(page, cards);

    const button = page.getByRole('button', { name: 'Import 3 cards', exact: true });
    const nav = page.getByRole('navigation', { name: 'Your workspace' });
    const gap = async () => (await nav.boundingBox())!.y - (await button.boundingBox())!.y;
    await expect.poll(gap).toBeLessThanOrEqual(100);
    const start = await gap();
    await page.getByRole('button', { name: /^Card 3, Question 3\?/ }).tap();
    await expect(page.getByRole('textbox', { name: 'Answer', exact: true })).toBeVisible();
    await expect.poll(gap).toBeCloseTo(start, 0);
    const done = page.getByRole('button', { name: 'Done', exact: true });
    const [removeBox, doneBox] = await Promise.all([
      page.getByRole('button', { name: 'Remove', exact: true }).boundingBox(),
      done.boundingBox(),
    ]);
    expect(doneBox!.width).toBeCloseTo(removeBox!.width, 0);
    expect(doneBox!.y).toBeCloseTo(removeBox!.y, 0);
    await done.tap();
    await expect.poll(gap).toBeCloseTo(start, 0);

    const actions = button.locator('..');
    await expect(actions).toHaveCSS('position', 'sticky');
    await page.getByRole('searchbox', { name: 'Search cards' }).tap();
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperties(viewport, {
        height: { configurable: true, value: 427 },
        offsetTop: { configurable: true, value: window.innerHeight - 427 },
      });
      viewport.dispatchEvent(new Event('resize'));
    });
    await expect(nav).toBeHidden();
    await expect(actions).toHaveCSS('position', 'relative');
    await button.tap();
    await expect(page.getByText('3 cards imported.', { exact: true })).toBeVisible();
    expect(await deckCardCount(page)).toEqual([3]);
  });

  test('the Undo message moves back above the Import bar when a search in Preview cards ends', async ({
    page,
    pilot,
  }) => {
    await page.setViewportSize({ width: 390, height: 763 });
    await signup(page, pilot.signupUrl);
    await createDeckAndOpenPaste(page, 'Undo above import');
    const cards = Array.from({ length: 14 }, (_, index) => `Question ${index + 1}?\nAnswer ${index + 1}.`).join('\n\n');
    await previewPaste(page, cards);
    await page.getByRole('button', { name: /^Card 2, Question 2\?/ }).tap();
    await page.getByRole('button', { name: 'Remove', exact: true }).tap();
    const message = page
      .locator('.revue-toast')
      .filter({ has: page.getByRole('button', { name: 'Undo', exact: true }) });
    const actions = page.getByRole('button', { name: 'Import 13 cards', exact: true }).locator('..');
    const gap = async () => {
      const [messageBox, actionsBox] = await Promise.all([message.boundingBox(), actions.boundingBox()]);
      return actionsBox!.y - (messageBox!.y + messageBox!.height);
    };
    await expect.poll(gap).toBeGreaterThanOrEqual(8);
    const messageBottom = async () => {
      const box = (await message.boundingBox())!;
      return box.y + box.height;
    };
    const dockedBottom = await messageBottom();

    const search = page.getByRole('searchbox', { name: 'Search cards' });
    await search.tap();
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperty(viewport, 'height', { configurable: true, value: 427 });
      viewport.dispatchEvent(new Event('resize'));
    });
    await expect(actions).toHaveCSS('position', 'relative');
    await search.fill('Question 14');
    await expect(page.getByRole('button', { name: /^Card \d+, Question/ })).toHaveCount(1);
    await expect.poll(messageBottom).toBeGreaterThan(dockedBottom);
    await search.evaluate((field) => {
      const viewport = window.visualViewport!;
      Reflect.deleteProperty(viewport, 'height');
      field.blur();
      viewport.dispatchEvent(new Event('resize'));
    });
    await expect(actions).toHaveCSS('position', 'sticky');
    await expect.poll(gap).toBeGreaterThanOrEqual(8);
  });

  test('a card opened beside the tablet paste text stays above the keyboard in both viewport modes', async ({
    page,
    pilot,
  }) => {
    const tablet = { width: 768, height: 1024 };
    await page.setViewportSize(tablet);
    await signup(page, pilot.signupUrl);
    await createDeckAndOpenPaste(page, 'Tablet preview');
    await page.getByLabel('Questions and answers').fill('What is an archipelago?\nA group of islands.');
    await page.getByRole('button', { name: /^Card 1, What is an archipelago\?/ }).tap();
    const answer = page.getByRole('textbox', { name: 'Answer', exact: true });
    for (const visualOnly of [true, false]) {
      await answer.tap();
      if (visualOnly) {
        await page.evaluate(() => {
          const viewport = window.visualViewport!;
          Object.defineProperty(viewport, 'height', { configurable: true, value: 420 });
          viewport.dispatchEvent(new Event('resize'));
        });
      } else {
        await page.setViewportSize({ width: tablet.width, height: 600 });
      }
      await expect
        .poll(() =>
          answer.evaluate((input) => {
            const viewport = window.visualViewport!;
            const label = (input as HTMLTextAreaElement).labels![0].getBoundingClientRect();
            return (
              label.top >= viewport.offsetTop &&
              input.getBoundingClientRect().bottom <= viewport.offsetTop + viewport.height
            );
          }),
        )
        .toBe(true);
      await expect(answer).toBeFocused();
      await page.evaluate(() => {
        Reflect.deleteProperty(window.visualViewport!, 'height');
        window.visualViewport!.dispatchEvent(new Event('resize'));
      });
      await page.setViewportSize(tablet);
    }
    await answer.fill('A group of islands surrounded by water.');
    await page.getByRole('button', { name: 'Import 1 card', exact: true }).click();
    await expect(page.getByText('1 card imported.', { exact: true })).toBeVisible();
  });

  test('the inline paste preview adjusts when the primary pointer changes', async ({ page, pilot }) => {
    await page.setViewportSize({ width: 390, height: 763 });
    await signup(page, pilot.signupUrl);
    await createDeckAndOpenPaste(page, 'Pointer preview');
    await previewPaste(page, 'What is an archipelago?\nA group of islands.');
    const pointer = await page.context().newCDPSession(page);
    await pointer.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await expect.poll(() => page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(false);
    await page.getByRole('button', { name: /^Card 1, What is an archipelago\?/ }).click();
    const answer = page.getByRole('textbox', { name: 'Answer', exact: true });
    await expect(answer).toBeVisible();
    await pointer.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await expect.poll(() => page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    await answer.tap();
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperty(viewport, 'height', { configurable: true, value: 360 });
      viewport.dispatchEvent(new Event('resize'));
    });
    const importButton = page.getByRole('button', { name: 'Import 1 card', exact: true });
    await expect(importButton).toBeHidden();
    await expect(answer).toBeFocused();
    await pointer.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await expect(importButton).toBeVisible();
  });

  test('paste validation uses a frosted edge for keyboard and touch focus', async ({ page, pilot }, info) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await signup(page, pilot.signupUrl);
    await createDeckAndOpenPaste(page, 'Philippine geography');
    const preview = page.getByRole('button', { name: 'Preview cards', exact: true });
    const field = page.getByRole('textbox', { name: 'Questions and answers', exact: true });
    await expect(preview).toBeDisabled();
    await field.fill('#separator:tab\n#html:false');
    await preview.tap();
    const problem = page.getByRole('alert');
    await expect(problem).toContainText('Paste at least one question with its answer.');
    await expect(field).not.toBeFocused();

    await page.getByText('Example and other formats', { exact: true }).press('Shift+Tab');
    await expect(field).toBeFocused();
    await expect(field).toHaveCSS('outline-style', 'none');
    await expect(field).toHaveCSS('box-shadow', /inset/);

    await field.tap();
    await field.fill(Array.from({ length: 201 }, (_, index) => `Question ${index + 1}?\nAnswer`).join('\n\n'));
    await expect(problem).toContainText('This text has 201 cards.');
    await expect(preview).toBeDisabled();
    await expect(field).toBeFocused();
    await expect(field).toHaveCSS('outline-style', 'none');
    await expect(field).toHaveCSS('box-shadow', /inset/);
    await page.emulateMedia({ contrast: 'more' });
    await expect(field).toHaveCSS('border-top-color', 'rgb(157, 3, 17)');
    await expect(field).toHaveCSS('outline-style', 'solid');
    await page.emulateMedia({ contrast: null });
    const feedbackBox = (await problem.boundingBox())!;
    const fieldBox = (await field.boundingBox())!;
    expect(fieldBox.y - feedbackBox.y - feedbackBox.height).toBeCloseTo(12, 0);
    await expect(problem.getByText('This text has 201 cards.', { exact: false })).toHaveCSS(
      'color',
      'rgb(201, 42, 42)',
    );
    await expect(problem).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await page.screenshot({ path: info.outputPath('paste-limit-touch.png') });
  });

  test('on the smallest phone a learner fixes the incomplete card without retyping, imports and studies it @student-journey', async ({
    page,
    pilot,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await signup(page, pilot.signupUrl);
    await createDeckAndOpenPaste(page, 'Philippine geography');
    await previewPaste(page, MIXED_PASTE);

    const toFix = page.getByRole('button', { name: /^Fix 1\scard$/ });
    const importButton = page.getByRole('button', { name: /^Import 3\scards$/ });
    await expect(toFix).toBeVisible();
    await page.getByRole('button', { name: /^Card 3, What is an isthmus/ }).tap();
    const editorRail = await page.locator('[data-inline-editor]').evaluate((editor) => {
      const rail = getComputedStyle(editor, '::after');
      return { width: rail.inlineSize, opacity: rail.opacity };
    });
    expect(editorRail).toEqual({ width: '2px', opacity: '1' });
    await toFix.tap();
    const answer = page.getByLabel('Answer', { exact: true });
    await expect(answer).toBeFocused();
    await expect(answer).toHaveAttribute('aria-invalid', 'true');
    expect(await fieldClearsDock(page, 'Answer')).toBe(true);
    expect(await hasSidewaysScroll(page)).toBe(false);

    await page.keyboard.type('A narrow channel of water.');
    await expect(importButton).toBeEnabled();
    await importButton.tap();
    const confirmation = page.locator('[data-toast-viewport]');
    await expect(confirmation.getByRole('status')).toHaveText(/^3\scards imported\.$/);
    const start = page.getByRole('link', { name: 'Start review', exact: true });
    await expect(confirmation.getByRole('button')).toHaveCount(1);
    await expect(confirmation.getByRole('button', { name: 'Dismiss notification' })).toBeVisible();
    await expect
      .poll(() =>
        confirmation.evaluate((toast) => {
          const icon = toast.querySelector('.toast-icon')!.getBoundingClientRect().height;
          const frame = getComputedStyle(toast);
          const insets = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'] as const;
          const chrome = insets.reduce((sum, inset) => sum + Number.parseFloat(frame[inset]), 0);
          return toast.getBoundingClientRect().height - chrome - icon;
        }),
      )
      .toBeLessThanOrEqual(0.5);
    await expect(start).toBeInViewport({ ratio: 1 });
    await expect(start).toHaveText('Start');
    await expect(page.getByRole('heading', { name: 'Philippine geography', level: 1 })).toBeVisible();
    await page.reload();
    await expect(page.locator('[data-card-row]')).toHaveText([
      /What is an archipelago\?/,
      /What is a strait\?/,
      /What is an isthmus\?/,
    ]);
    expect(await page.getByText(/^3\scards imported\.$/).count()).toBe(0);
    expect(await deckCardCount(page)).toEqual([3]);

    await page.getByRole('link', { name: 'Library', exact: true }).click();
    await expect(page.getByRole('link', { name: /Open Philippine geography/ })).toContainText(/3\scards/);
    await page.getByRole('link', { name: /Open Philippine geography/ }).click();
    await page.getByRole('link', { name: 'Start review', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'What is an archipelago?', exact: true })).toBeFocused();
    await page.getByRole('button', { name: 'Show answer' }).click();
    await page.getByRole('button', { name: /^Good:/ }).click();
    await expect(page.getByRole('heading', { name: 'What is a strait?', exact: true })).toBeFocused();
  });

  for (const visualOnly of [false, true]) {
    test(`the active paste editor stays above the keyboard when the ${visualOnly ? 'visual' : 'layout'} viewport shrinks`, async ({
      page,
      pilot,
    }, info) => {
      await page.setViewportSize({ width: 390, height: 763 });
      await signup(page, pilot.signupUrl);
      await createDeckAndOpenPaste(page, 'Keyboard preview');
      await previewPaste(page, Array.from({ length: 15 }, (_, index) => `Question ${index + 1}?\nAnswer`).join('\n\n'));
      const card = page.getByRole('button', { name: /^Card 14, Question 14\?/ });
      await card.tap();
      const question = page.getByRole('textbox', { name: 'Question', exact: true });
      await expect
        .poll(() =>
          question.evaluate((field) => {
            const row = field.closest('li')!.getBoundingClientRect();
            const dock = document.querySelector('.paste-preview-page .paste-actions')!.getBoundingClientRect();
            const nav = document.querySelector('.workspace-navigation')!.getBoundingClientRect();
            return row.top >= 0 && row.bottom <= Math.min(dock.top, nav.top, window.innerHeight);
          }),
        )
        .toBe(true);
      await expect(question).not.toBeFocused();
      await question.tap();
      const top = visualOnly ? 60 : 0;
      const height = 360;
      if (visualOnly) {
        await page.evaluate(
          ({ height, top }) => {
            const viewport = window.visualViewport!;
            Object.defineProperties(viewport, {
              height: { configurable: true, value: height },
              offsetTop: { configurable: true, value: top },
            });
            viewport.dispatchEvent(new Event('resize'));
          },
          { height, top },
        );
      } else {
        for (const step of [710, 650, 590, 530, 470, 410, height]) {
          await page.setViewportSize({ width: 390, height: step });
          await page.evaluate(async () => {
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
          });
        }
      }
      await expect(question).toBeFocused();
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await expect
        .poll(async () => {
          const box = await question.boundingBox();
          return Boolean(box && box.y >= top && box.y + box.height <= top + height);
        })
        .toBe(true);
      const importButton = page.getByRole('button', { name: /^Import 15\scards$/ });
      await expect(importButton).toBeHidden();

      const answer = page.getByRole('textbox', { name: 'Answer', exact: true });
      await answer.tap();
      await answer.fill('The edited answer stays on this card.');
      await page.screenshot({ path: info.outputPath('paste-keyboard-emulated.png') });
      const done = page.getByRole('button', { name: 'Done', exact: true });
      if (visualOnly) {
        await answer.blur();
        await expect(importButton).toBeVisible();
        await expect(answer.locator('xpath=ancestor::li[1]')).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(question).toBeFocused();
        await done.tap();
        await page.evaluate(() => {
          const viewport = window.visualViewport!;
          Reflect.deleteProperty(viewport, 'height');
          Reflect.deleteProperty(viewport, 'offsetTop');
          viewport.dispatchEvent(new Event('resize'));
        });
      } else {
        await page.setViewportSize({ width: 390, height: 763 });
        await done.tap();
      }
      await expect(importButton).toBeVisible();
      await expect(card).toBeFocused();
      await card.tap();
      await expect(page.getByRole('textbox', { name: 'Answer', exact: true })).toHaveValue(
        'The edited answer stays on this card.',
      );
    });
  }
});

test('Android paste docks clear the navigation and the keyboard editor keeps the shared gutter', async ({
  browser,
  pilot,
}, info) => {
  const context = await browser.newContext({
    baseURL: pilot.origin,
    viewport: { width: 390, height: 763 },
    isMobile: true,
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
  });
  try {
    const page = await context.newPage();
    await signup(page, pilot.signupUrl);
    await createDeckAndOpenPaste(page, 'Android paste');
    await page.getByLabel('Questions and answers').fill('What is a strait?\nA narrow channel of water.');
    await page.getByRole('heading', { name: 'Paste cards', exact: true }).tap();
    const dock = page.locator('.paste-actions[data-dock-on-phone]');
    for (const action of ['Preview 1 card', 'Import 1 card']) {
      const button = dock.getByRole('button', { name: action, exact: true });
      await expect(button).toBeInViewport({ ratio: 1 });
      const geometry = await dock.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const nav = document.querySelector('.workspace-navigation')!.getBoundingClientRect();
        const underlay = getComputedStyle(element, '::before');
        const paddingEdgeTop = bounds.top + parseFloat(getComputedStyle(element).borderTopWidth);
        return {
          left: bounds.left,
          right: innerWidth - bounds.right,
          gap: nav.top - bounds.bottom,
          coversEdge: paddingEdgeTop + parseFloat(underlay.top) < bounds.bottom - 0.5,
        };
      });
      expect(geometry).toMatchObject({ left: 20, right: 20, coversEdge: false });
      expect(geometry.gap).toBeGreaterThan(0);
      await page.screenshot({ path: info.outputPath(`${action.toLowerCase().replaceAll(' ', '-')}.png`) });
      if (action.startsWith('Preview')) await button.tap();
    }

    await page.getByRole('button', { name: /What is a strait\?/ }).tap();
    await page.getByRole('textbox', { name: 'Answer', exact: true }).tap();
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperty(viewport, 'height', { configurable: true, value: 400 });
      viewport.dispatchEvent(new Event('resize'));
    });
    const editor = page.locator('[data-keyboard-edit]');
    await expect(editor).toHaveCSS('left', '20px');
    await expect(editor).toHaveCSS('right', '20px');
    await expect(dock).toBeHidden();
  } finally {
    await context.close();
  }
});

test.describe('card actions', () => {
  test.use({ hasTouch: true });

  test('a failed first selection dialog load keeps the edited paste draft', async ({ page, pilot }) => {
    await page.setViewportSize({ width: 390, height: 763 });
    await signup(page, pilot.signupUrl);
    await createDeckAndOpenPaste(page, 'Retained draft');
    await previewPaste(page, 'First question?\nFirst answer.');
    await page.getByRole('button', { name: /^Card 1, First question/ }).click();
    await page.getByRole('textbox', { name: 'Answer', exact: true }).fill('Keep this change');
    await page.route('**/CardActionsDialog-*.js', (route) => route.abort(), { times: 1 });
    await page.getByRole('button', { name: 'Select cards', exact: true }).click();
    const actions = page.getByRole('dialog', { name: 'Card actions' });
    await expect(actions.getByText('Card actions couldn’t load.')).toBeVisible();
    await actions.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Answer', exact: true })).toHaveValue('Keep this change');
    await expect(page.getByRole('button', { name: 'Import 1 card', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Select cards', exact: true }).click();
    await expect(
      page.getByRole('dialog', { name: 'Select cards' }).getByRole('checkbox', { name: 'First question?' }),
    ).toBeVisible();
  });

  test('a lost bulk delete waits for a verified result before enabling another delete', async ({ page, pilot }) => {
    await signup(page, pilot.signupUrl);
    await createDeckAndOpenPaste(page, 'Bulk result');
    await previewPaste(page, 'First question?\nFirst answer.\n\nSecond question?\nSecond answer.');
    await page.getByRole('button', { name: 'Import 2 cards' }).click();
    await expect(page.getByRole('heading', { name: 'Bulk result', exact: true })).toBeVisible();

    const requests: (string | null)[] = [];
    let allowCardRead = true;
    const cardsPath = /\/api\/v1\/decks\/\d+\/cards(?:\?|$)/;
    const receiptPath = /\/api\/v1\/decks\/\d+\/cards\/deletions\/[^/]+$/;
    await page.route(cardsPath, (route) => (allowCardRead ? route.continue() : route.abort()));
    await page.route('**/cards/deletions', async (route) => {
      requests.push(await route.request().headerValue('Idempotency-Key'));
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      allowCardRead = false;
      await route.abort();
    });
    await page.route(receiptPath, (route) => route.abort());
    await selectFromCardMenu(page);
    await page.getByRole('checkbox', { name: 'Select all 2 cards', exact: true }).check();
    await expect(page.getByText('2 of 2 selected', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Delete 2 cards' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete 2 cards?' });
    const deleteButton = confirm.getByRole('button', { name: 'Delete', exact: true });
    await deleteButton.click();
    const recheck = confirm.getByRole('button', { name: 'Check again', exact: true });
    await expect(recheck).toBeVisible();
    await expect(deleteButton).toBeDisabled();
    await page.unroute(receiptPath);
    allowCardRead = true;
    const refreshed = page.waitForResponse((response) => cardsPath.test(response.url()) && response.ok());
    await recheck.click();
    expect((await (await refreshed).json()).deck.cardCount).toBe(0);
    await expect(confirm).toBeHidden();
    await expect(page.getByText('2 cards deleted.', { exact: true })).toBeVisible();
    expect(requests).toEqual([expect.any(String), requests[0]]);
    expect(await deckCardCount(page)).toEqual([0]);
    const notice = page.locator('.revue-toast').filter({ hasText: '2 cards deleted.' });
    await notice.getByRole('button', { name: 'Dismiss notification' }).click();
    await expect(notice).toHaveCount(0, BEFORE_MESSAGE_LEAVES);
    await page.goto('/library');
    await page.getByRole('button', { name: 'Library actions' }).click();
    await page.getByRole('link', { name: 'Recently deleted' }).click();
    await page.getByRole('button', { name: 'Restore 2 cards from Bulk result', exact: true }).click();
    const recovery = page.getByRole('group', { name: 'Cards to restore' });
    await recovery.getByRole('checkbox', { name: 'First question?' }).check();
    await recovery.getByRole('checkbox', { name: 'Second question?' }).check();
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/cards/deletions/*/restore', async (route) => {
      await held;
      await route.continue();
    });
    await page.getByRole('button', { name: 'Restore 2 cards', exact: true }).press('Enter');
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Restoring…', exact: true })).toBeFocused();
    release();
    await expect(page.getByText('2 cards restored.', { exact: true })).toBeVisible();
    await expect(page.getByText('Nothing to restore', { exact: true })).toBeVisible();
  });

  test('preview hold supports undo and mobile deck Select supports confirmed bulk deletion', async ({
    page,
    pilot,
  }) => {
    await page.setViewportSize({ width: 390, height: 763 });
    await signup(page, pilot.signupUrl);
    await createDeckAndOpenPaste(page, 'Card actions');
    await previewPaste(
      page,
      'First question?\nFirst answer.\n\nSecond question?\nSecond answer.\n\nThird question?\nThird answer.',
    );
    async function hold(ariaName: RegExp) {
      const row = page.getByRole('button', { name: ariaName });
      await row.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true, button: 0, pointerId: 19 });
      // A retrying check would pass once the hold ends and its mark goes.
      expect(await page.locator('[data-holding]').count(), 'only deck cards sink').toBe(0);
      await expect(page.getByRole('dialog', { name: 'Card actions' })).toBeVisible();
      await row.dispatchEvent('pointerup', { pointerType: 'touch', isPrimary: true, pointerId: 19 });
    }
    async function selectSecondCard() {
      await page.getByRole('button', { name: 'Select more', exact: true }).click();
      await page.getByRole('checkbox', { name: 'Second question?' }).check();
    }

    await hold(/Card 1,.*First question/);
    await selectSecondCard();
    await page.getByRole('button', { name: 'Remove 2 cards' }).click();
    await page.getByRole('dialog', { name: 'Remove 2 cards?' }).getByRole('button', { name: 'Remove 2 cards' }).click();
    await expect(page.getByRole('button', { name: 'Import 1 card' })).toBeVisible();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await page.getByRole('button', { name: 'Import 3 cards' }).click();
    await expect(page.getByRole('heading', { name: 'Card actions', exact: true })).toBeVisible();
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(page.locator('[data-toast-viewport]')).toHaveCSS('backdrop-filter', /^blur\(/);
    const circles = ['Add cards', 'Search cards', 'Focus practice'].map((name) =>
      page.getByRole('button', { name, exact: true }),
    );
    const glass = await circles[0].evaluate((button) => {
      const style = getComputedStyle(button);
      return { gradient: style.backgroundImage, shadow: style.boxShadow, blur: style.backdropFilter };
    });
    expect(glass.gradient).toMatch(/^radial-gradient\(/);
    expect(glass.blur).toBe('none');
    for (const circle of circles) {
      await expect(circle).toHaveCSS('background-image', glass.gradient);
      await expect(circle).toHaveCSS('box-shadow', glass.shadow);
      await expect(circle).toHaveCSS('backdrop-filter', glass.blur);
      await expect(circle).toHaveCSS('border-inline-end-style', 'solid');
      const outline = await circle.evaluate((button) => ({
        radius: parseFloat(getComputedStyle(button).borderTopRightRadius),
        height: button.getBoundingClientRect().height,
      }));
      expect(outline.height).toBeGreaterThanOrEqual(48);
      expect(outline.radius).toBeGreaterThanOrEqual(outline.height / 2);
    }
    await page.setViewportSize({ width: 390, height: 763 });

    await expect(page.getByRole('link', { name: 'Paste cards', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Add cards', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Add cards', exact: true })
      .getByRole('link', { name: 'Paste cards', exact: true })
      .click();
    await expect(page.getByRole('heading', { name: 'Paste cards', exact: true })).toBeVisible();
    await page.goBack();

    await page.getByRole('button', { name: 'Search cards', exact: true }).click();
    const search = page.getByRole('searchbox', { name: 'Search cards' });
    await search.fill('Third question');
    await expect(page.locator('[data-card-row]')).toHaveText(['Third question?']);
    await page.getByRole('button', { name: 'Clear card search' }).click();
    await expect(page.locator('[data-card-row]')).toHaveCount(3);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Search cards', exact: true })).toBeFocused();

    const firstRow = page.getByRole('button', { name: /^First question/ });
    await expect(firstRow).toBeVisible();
    await expect(page.getByRole('button', { name: 'More actions for First question?' })).toHaveCount(0);
    await selectFromCardMenu(page);
    await page.getByRole('checkbox', { name: 'First question?' }).check();
    await page.getByRole('checkbox', { name: 'Second question?' }).check();
    await page.getByRole('button', { name: 'Delete 2 cards' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete 2 cards?' });
    await confirm.getByRole('button', { name: 'Keep', exact: true }).click();
    await page.getByRole('button', { name: 'Delete 2 cards' }).click();
    await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByText('2 cards deleted.', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: /^Third question/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^First question/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Second question/ })).toHaveCount(0);
  });
});

test('the preview fits 320 pixels at 200% text and keeps every action reachable', async ({ page, pilot }, info) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await signup(page, pilot.signupUrl);
  await createDeckAndOpenPaste(page, 'Enlarged text');
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  expect(await hasSidewaysScroll(page)).toBe(false);
  await previewPaste(page, MIXED_PASTE);
  expect(await hasSidewaysScroll(page)).toBe(false);
  for (const name of [/^Fix 1\scard$/, /^Remove$/, /^Done$/]) {
    const control = page.getByRole('button', { name });
    await control.scrollIntoViewIfNeeded();
    const box = (await control.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(48);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }
  await page.screenshot({ path: info.outputPath('paste-preview-320-200.png'), fullPage: true });

  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeInViewport({ ratio: 1 });
  await undo.click();
  await expect(page.getByText('Card restored.', { exact: true })).toBeAttached();
});

test('a long answer keeps its correction guidance visible in a short enlarged viewport', async ({
  page,
  pilot,
}, info) => {
  await page.setViewportSize({ width: 320, height: 300 });
  await signup(page, pilot.signupUrl);
  await createDeckAndOpenPaste(page, 'Long answer');
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  const original = 'Copying a full explanation into the answer makes this field grow. '.repeat(8).trim();
  await previewPaste(page, `Why use a short answer?\n${original}`);
  await page.getByRole('button', { name: /^Fix 1\scard$/ }).click();
  const answer = page.getByRole('textbox', { name: 'Answer', exact: true });
  const feedback = page.getByText('Max 190 characters. Move details to Explanation.', { exact: true });
  await expect(answer).toBeFocused();
  await expect(answer).toHaveValue(original);
  await expect(feedback).toBeInViewport({ ratio: 1 });
  const editor = (await answer.boundingBox())!;
  const feedbackBox = (await feedback.boundingBox())!;
  expect(editor.y - feedbackBox.y - feedbackBox.height).toBeCloseTo(24, 0);
  await expect(answer).toHaveAccessibleDescription(/Max 190 characters/);
  expect(editor.height).toBeLessThanOrEqual(121);
  expect(await answer.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await page.screenshot({ path: info.outputPath('long-answer-320-200.png') });

  await answer.fill('Short answers are easier to recall.');
  await page.getByRole('textbox', { name: 'Explanation', exact: true }).fill('Each card can test one idea.');
  await page.getByRole('button', { name: /^Import 1\scard$/ }).click();
  await expect(page.getByText(/^1\scard imported\.$/)).toBeVisible();
});

test('on a tablet the example waits beside the empty text, then the found cards replace it, open in place to fix, and keep the text in step', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await signup(page, pilot.signupUrl);
  await createDeckAndOpenPaste(page, 'Tablet preview');
  const text = page.getByLabel('Questions and answers');
  const waiting = page.getByRole('region', { name: 'Your cards show up here' });
  await expect(waiting).toBeVisible();
  await expect(waiting.getByText(/^What is an archipelago\?/)).toBeVisible();
  await expect(page.getByText('Example and other formats', { exact: true })).toHaveCount(0);
  const [emptyText, pane] = await Promise.all([text.boundingBox(), waiting.boundingBox()]);
  expect(pane!.x).toBeGreaterThan(emptyText!.x + emptyText!.width);
  await text.fill(MIXED_PASTE);
  await expect(waiting).toHaveCount(0);
  await expect(page.getByText(/^3\scards found · tap one to edit it$/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Preview / })).toHaveCount(0);
  const strait = page.getByRole('button', { name: /^Card 2, What is a strait\?/ });
  const [textBox, row] = await Promise.all([text.boundingBox(), strait.boundingBox()]);
  expect(row!.x).toBeGreaterThan(textBox!.x + textBox!.width);
  await strait.click();
  await page
    .getByRole('textbox', { name: 'Answer', exact: true })
    .fill('A narrow channel connecting two bodies of water.');
  await expect(text).toHaveValue(/Q: What is a strait\?\nA: A narrow channel connecting two bodies of water\./);
  const importCards = page.getByRole('button', { name: 'Import 3 cards', exact: true });
  await expect(importCards).toBeInViewport({ ratio: 1 });
  expect(await hasSidewaysScroll(page)).toBe(false);
  await importCards.click();
  await expect(page.getByText('3 cards imported.', { exact: true })).toBeVisible();
});

test('a second set pasted right after the first stays apart, and Undo and Redo still work', async ({ page, pilot }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await signup(page, pilot.signupUrl);
  await createDeckAndOpenPaste(page, 'Two sets');
  const text = page.getByLabel('Questions and answers');
  const [first, second] = ['Q: What is a bay?\nA: A wide inlet.', 'Q: What is a cape?\nA: A headland.'];
  for (const set of [first, second]) {
    await page.evaluate((value) => navigator.clipboard.writeText(value), set);
    await text.press('ControlOrMeta+V');
  }
  await expect(text).toHaveValue(`${first}\n\n${second}`);
  await text.press('ControlOrMeta+Z');
  await expect(text).toHaveValue(`${first}\n\n`);
  await text.press('ControlOrMeta+Z');
  await expect(text).toHaveValue(first);
  await text.press('ControlOrMeta+Shift+Z');
  await text.press('ControlOrMeta+Shift+Z');
  await expect(text).toHaveValue(`${first}\n\n${second}`);
});

test('paste text keeps its place on a tablet when the found cards appear beside it', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 952, height: 1024 });
  await signup(page, pilot.signupUrl);
  await createDeckAndOpenPaste(page, 'Tablet paste');
  const form = page.locator('form').filter({ has: page.getByLabel('Questions and answers') });
  const [gutter, before, heading] = await Promise.all([
    page.locator('.workspace-page').boundingBox(),
    form.boundingBox(),
    page.getByRole('heading', { name: 'Paste cards', level: 1 }).boundingBox(),
  ]);
  expect(heading!.x).toBeCloseTo(gutter!.x, 0);
  expect(before!.x).toBeCloseTo(gutter!.x, 0);
  await page.getByLabel('Questions and answers').fill('What is a strait?\nA narrow sea channel.');
  const found = page.getByRole('button', { name: /^Card 1, What is a strait\?/ });
  await expect(found).toBeVisible();
  const [after, row] = await Promise.all([form.boundingBox(), found.boundingBox()]);
  expect(after).toEqual(before);
  expect(row!.x).toBeGreaterThan(after!.x + after!.width);
  expect(await hasSidewaysScroll(page)).toBe(false);
});

test('pasted HTML images never trigger a browser request during import', async ({ page, pilot }) => {
  const imageRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('pasted-image')) imageRequests.push(request.url());
  });
  await signup(page, pilot.signupUrl);
  await createDeckAndOpenPaste(page, 'Anki set');
  await previewPaste(page, 'heart\tFour<br>chambers<img src="/pasted-image.png">');
  await expect(page.getByRole('button', { name: /^Card 1, heart Had an image$/ })).toBeVisible();
  await page.getByRole('button', { name: /^Import 1\scard$/ }).click();
  await expect(page.getByText(/^1\scard imported\.$/)).toBeVisible();
  expect(imageRequests).toEqual([]);
});

test('an import problem keeps the toast and Retry import visible after scrolling a long preview', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signup(page, pilot.signupUrl);
  await createDeckAndOpenPaste(page, 'Long preview');
  await previewPaste(page, Array.from({ length: 40 }, (_, index) => `Question ${index + 1}?\nAnswer`).join('\n\n'));
  await page.route('**/api/v1/decks/*/import', (route) => route.abort('failed'), { times: 1 });

  await page.getByRole('button', { name: /^Card 40, Question 40\?/ }).scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: /^Import 40\scards$/ }).click();
  const toast = page.locator('[data-toast-viewport]');
  await expect(toast).toContainText('Couldn’t confirm the import.');
  await expect(toast).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Retry import' })).toBeInViewport({ ratio: 1 });
});

async function fieldClearsDock(page: Page, label: string) {
  return page.evaluate((text) => {
    const fieldLabel = [...document.querySelectorAll('label')].find((item) => item.textContent === text);
    const field = fieldLabel?.control;
    const dock = document.querySelector('.paste-preview-page .paste-actions');
    if (!fieldLabel || !field || !dock) return false;
    const visibleBottom = Math.min(dock.getBoundingClientRect().top, window.innerHeight);
    const describedBy = field.getAttribute('aria-describedby')?.split(' ') ?? [];
    const feedback = describedBy
      .map((id) => document.getElementById(id))
      .find((element) => element?.textContent === 'Add an answer.');
    const feedbackBox = feedback?.getBoundingClientRect();
    return (
      fieldLabel.getBoundingClientRect().top >= 0 &&
      field.getBoundingClientRect().bottom <= visibleBottom &&
      feedbackBox !== undefined &&
      feedbackBox.top >= 0 &&
      feedbackBox.bottom <= visibleBottom
    );
  }, label);
}

test('the card to fix and its label stay clear of the dock beside an import problem, also with the keyboard open', async ({
  page,
  pilot,
}) => {
  await signup(page, pilot.signupUrl);
  await createDeckAndOpenPaste(page, 'Keyboard open');
  await previewPaste(page, Array.from({ length: 30 }, (_, index) => `Question ${index + 1}?\nAnswer`).join('\n\n'));
  await page.route('**/api/v1/decks/*/import', (route) =>
    route.fulfill({ status: 409, json: { reason: 'CARD_LIMIT', availableCards: 10 } }),
  );
  await page.getByRole('button', { name: /^Import 30\scards$/ }).click();
  await expect(page.getByRole('alert')).toContainText('room for 10 more cards');
  await expect(page.getByRole('button', { name: 'Edit batch', exact: true })).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: /^Card 25, Question 25\?/ }).click();
  await page.getByRole('textbox', { name: 'Answer' }).fill('');
  await page.getByRole('button', { name: 'Done' }).click();

  for (const [width, height, textSize] of [
    [375, 667, '100%'],
    [375, 360, '100%'],
    [320, 300, '200%'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = size;
      window.scrollTo(0, 0);
    }, textSize);
    await page.getByRole('button', { name: /^Fix 1\scard$/ }).click();
    await expect(page.getByRole('textbox', { name: 'Answer' })).toBeFocused();
    await expect.poll(() => fieldClearsDock(page, 'Answer')).toBe(true);
  }
});

test('a sign-in in another tab hides the preview from the new learner at once and saves nothing @student-journey', async ({
  page,
  context,
  pilot,
}) => {
  const first = await signup(page, pilot.signupUrl);
  await createDeckAndOpenPaste(page, 'First learner’s deck');
  await previewPaste(page, 'Private question?\nPrivate answer');

  const other = await context.newPage();
  await other.goto('/account');
  await signOut(other);
  await expect(other).toHaveURL(/\/sign-in$/);
  await signup(other, pilot.signupUrl);

  await expect(page.getByText(/Private question/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Import 1\scard$/ })).toHaveCount(0);
  expect(await deckCardCount(other)).toEqual([]);

  await other.goto('/account');
  await signOut(other);
  await other.getByLabel('Username or email').fill(first);
  await other.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await other.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(other).toHaveURL(/\/today$/);
  expect(await deckCardCount(other)).toEqual([0]);
  await other.close();
});
