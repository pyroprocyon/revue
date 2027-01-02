import { randomUUID } from 'node:crypto';
import type { Frame, Locator, Page } from '@playwright/test';
import {
  test,
  expect,
  signOut,
  registrationHeaders,
  openAccount,
  openSignup,
  skipRecoveryEmail,
  moveClockPastSessionReuse,
  pauseClock,
  keepDeckUndo,
  restartDeckUndoOnReload,
  BEFORE_MESSAGE_LEAVES,
  deckNameButton,
  selectFromCardMenu,
  doubleTap,
  expectUnderFinger,
  PASSWORD,
} from './fixtures';

async function signup(page: Page, signupUrl: string) {
  await openSignup(page, signupUrl);
  const username = `deck_${randomUUID().slice(0, 16)}`;
  await page.getByLabel('Username', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await skipRecoveryEmail(page);
  await expect(page).toHaveURL(/\/today$/);
  return username;
}

async function registerDeckLearner(page: Page, origin: string) {
  const headers = await registrationHeaders(page.request, origin);
  const username = `deck_${randomUUID().slice(0, 16)}`;
  const registration = await page.request.post(`${origin}/api/v1/auth/register`, {
    form: { username, password: PASSWORD },
    headers,
  });
  await expect(registration).toBeOK();
  return username;
}

async function seedDeckCards(
  page: Page,
  origin: string,
  title: string,
  cards: { question: string; answer: string; explanation?: string }[],
) {
  const learner = await registerDeckLearner(page, origin);
  const { headerName, token } = await (await page.request.get('/api/v1/auth/csrf')).json();
  const headers = { [headerName]: token, 'X-Revue-Learner': learner };
  const deck = await page.request.post('/api/v1/decks', { headers, data: { title } });
  expect(deck.status()).toBe(201);
  const { id }: { id: string } = await deck.json();
  const imported = await page.request.post(`/api/v1/decks/${id}/import`, {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: { cards },
  });
  expect(imported.status()).toBe(201);
  expect(await imported.json()).toMatchObject({ deckId: id, importedCards: cards.length });
  return id;
}

async function addCard(page: Page, question: string, answer: string) {
  await page.getByLabel('Question', { exact: true }).fill(question);
  await page.getByLabel('Answer', { exact: true }).fill(answer);
  await page.getByRole('button', { name: 'Save card', exact: true }).click();
  await expect(page.getByText(question, { exact: true })).toBeVisible();
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('');
}

async function openAddCard(page: Page) {
  const add = page.getByRole('button', { name: /^Add cards?$/ });
  const opensMenu = (await add.getAttribute('aria-haspopup')) === 'dialog';
  await add.click();
  if (opensMenu) {
    await page
      .getByRole('dialog', { name: 'Add cards' })
      .getByRole('button', { name: 'Add card', exact: true })
      .click();
  }
}

async function editCard(page: Page, question: string) {
  await page
    .locator('[data-card-row]')
    .filter({ has: page.getByText(question, { exact: true }) })
    .click();
  await page.getByRole('button', { name: 'Edit card', exact: true }).click();
}

async function expectCardFieldClear(field: Locator) {
  await expect
    .poll(() =>
      field.evaluate((input) => {
        const rect = input.getBoundingClientRect();
        const label = (input as HTMLTextAreaElement).labels![0].getBoundingClientRect();
        const body = input.closest('.overflow-y-auto')?.getBoundingClientRect();
        const bar = input.closest('form')?.querySelector(':scope > .sticky')?.getBoundingClientRect();
        const viewport = window.visualViewport!;
        const top = Math.max(viewport.offsetTop, body?.top ?? 0, bar?.bottom ?? 0);
        const bottom = Math.min(viewport.offsetTop + viewport.height, body?.bottom ?? Infinity);
        return label.top >= top && rect.bottom <= bottom;
      }),
    )
    .toBe(true);
  await expect(field).toBeFocused();
}

async function panVisualViewport(page: Page, offsetTop: number) {
  await page.evaluate((top) => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, 'offsetTop', { configurable: true, value: top });
    viewport.dispatchEvent(new Event('scroll'));
  }, offsetTop);
}

async function expectScreenOnVisibleArea(screen: Locator) {
  await expect
    .poll(() =>
      screen.evaluate((element) => {
        const { offsetTop, height } = window.visualViewport!;
        const bounds = element.getBoundingClientRect();
        return Math.abs(bounds.top - offsetTop) < 1 && Math.abs(bounds.bottom - (offsetTop + height)) < 1;
      }),
    )
    .toBe(true);
}

async function rateShownCard(page: Page, answer: string) {
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(page.getByRole('heading', { name: answer, exact: true })).toBeFocused();
  await expect(page.getByText(/Published by/)).toHaveCount(0);
  await page.getByRole('button', { name: /^Good:/ }).click();
}

async function waitForSheetToSettle(sheet: Locator) {
  await expect(sheet).not.toHaveAttribute('data-action-view', 'loading');
  await sheet.evaluate((dialog) => Promise.all(dialog.getAnimations().map((animation) => animation.finished)));
}

async function openDeckSelection(page: Page) {
  await page.getByRole('button', { name: 'Library actions', exact: true }).click();
  await page.getByRole('button', { name: 'Select decks', exact: true }).click();
  return page.getByRole('dialog', { name: 'Select decks', exact: true });
}

async function seedActionDecks(page: Page, origin: string) {
  await registerDeckLearner(page, origin);
  const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
  const headers = { [csrf.headerName]: csrf.token };
  const titles = ['Philippine geography', 'Statistics basics', 'Cell structure and transport'];
  for (const title of titles) {
    expect((await page.request.post('/api/v1/decks', { headers, data: { title } })).status()).toBe(201);
  }
  await page.goto('/library');
}

for (const device of [
  { name: 'phone', width: 390, height: 763, screenHeight: 844, keyboardViewport: 360, explanationLines: 8 },
  { name: 'tablet', width: 768, height: 1024, screenHeight: 1024, keyboardViewport: 600, explanationLines: 8 },
  { name: 'landscape tablet', width: 1024, height: 768, screenHeight: 768, keyboardViewport: 340, explanationLines: 6 },
]) {
  test.describe(`${device.name} card editor visibility`, () => {
    test.use({
      isMobile: true,
      hasTouch: true,
      viewport: { width: device.width, height: device.height },
      screen: { width: device.width, height: device.screenHeight },
    });

    test('optional details and focused fields clear the bars in New card and Edit card', async ({ page, pilot }) => {
      await registerDeckLearner(page, pilot.origin);
      const { headerName, token } = await (await page.request.get('/api/v1/auth/csrf')).json();
      const headers = { [headerName]: token };
      const deck = await page.request.post('/api/v1/decks', { headers, data: { title: 'Philippine geography' } });
      expect(deck.status()).toBe(201);
      const { id } = await deck.json();
      const question = 'What is an archipelago?';
      const card = await page.request.post(`/api/v1/decks/${id}/cards`, {
        headers,
        data: { question, answer: 'A group of islands.' },
      });
      expect(card.status()).toBe(201);

      for (const title of ['New card', 'Edit card']) {
        await page.goto(`/library/decks/${id}`);
        if (title === 'New card') await openAddCard(page);
        else await editCard(page, question);
        const editor = device.name === 'phone' ? page.getByRole('dialog', { name: title, exact: true }) : page;
        await editor.getByText('Optional details', { exact: true }).tap();
        await expect(editor.getByLabel('Tip to remember', { exact: true })).toBeInViewport({ ratio: 1 });
        const field = editor.getByLabel('Explanation', { exact: true });
        await expect(field).not.toBeFocused();
        await field.tap();
        await page.evaluate((height) => {
          const viewport = window.visualViewport!;
          Object.defineProperties(viewport, {
            height: { configurable: true, value: height },
            offsetTop: { configurable: true, value: 55 },
          });
          viewport.dispatchEvent(new Event('resize'));
        }, device.keyboardViewport);
        await expectCardFieldClear(field);
        await page.keyboard.insertText(
          Array.from({ length: device.explanationLines }, (_, index) => `Explanation ${index + 1}.`).join('\n'),
        );
        await expectCardFieldClear(field);

        if (device.name === 'phone') {
          const screen = page.getByRole('dialog', { name: title, exact: true });
          await expectScreenOnVisibleArea(screen);
          await panVisualViewport(page, device.height - device.keyboardViewport);
          await expectScreenOnVisibleArea(screen);
          await expectCardFieldClear(field);
          await panVisualViewport(page, 55);
          await expectScreenOnVisibleArea(screen);
          await field.fill(Array.from({ length: 30 }, (_, index) => `Explanation ${index + 1}.`).join('\n'));
          await field.evaluate((input) => {
            const textarea = input as HTMLTextAreaElement;
            const caret = textarea.value.indexOf('Explanation 18') + 'Explanation 18'.length;
            textarea.setSelectionRange(caret, caret);
            const body = textarea.closest('.card-screen-body')!;
            const lineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight);
            body.scrollTop += textarea.getBoundingClientRect().top + 17 * lineHeight - 230;
          });
          await page.keyboard.insertText('x');
          await expect(field).toHaveValue(/Explanation 18x\./);
          await expect
            .poll(() =>
              field.evaluate((input) => {
                const lineHeight = Number.parseFloat(getComputedStyle(input).lineHeight);
                const line = input.getBoundingClientRect().top + 17 * lineHeight;
                return line >= 70 && line + lineHeight <= 415;
              }),
            )
            .toBe(true);
          await expect(field).toBeFocused();

          // iOS 26 can keep reporting the shrunken viewport after its keyboard closes.
          await field.blur();
          await expect
            .poll(() =>
              screen.evaluate((element) => ({
                height: Math.round(element.getBoundingClientRect().height),
                scrollRoom: element
                  .querySelector<HTMLElement>('.card-screen-body')!
                  .style.getPropertyValue('--touch-field-scroll-room'),
              })),
            )
            .toEqual({ height: device.height, scrollRoom: '' });
        }

        if (device.name === 'tablet') {
          await page.setViewportSize({ width: device.width, height: 600 });
          await page.evaluate(() => {
            Reflect.deleteProperty(window.visualViewport!, 'height');
            Reflect.deleteProperty(window.visualViewport!, 'offsetTop');
            window.visualViewport!.dispatchEvent(new Event('resize'));
          });
          const answer = editor.getByLabel('Answer', { exact: true });
          await editor.getByLabel('Source', { exact: true }).tap();
          await answer.evaluate((input) => {
            const pane = input.closest('.overflow-y-auto')!;
            const label = (input as HTMLTextAreaElement).labels![0];
            pane.scrollTop += label.getBoundingClientRect().top - pane.getBoundingClientRect().top - 16;
          });
          const rect = (await answer.boundingBox())!;
          await page.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height * 0.75);
          await expectCardFieldClear(answer);
          await page.setViewportSize({ width: device.width, height: device.height });
        }
      }
    });
  });
}

async function seedTwentyCardDeck(page: Page, origin: string, title: string) {
  await registerDeckLearner(page, origin);
  const { headerName, token } = await (await page.request.get('/api/v1/auth/csrf')).json();
  const headers = { [headerName]: token };
  const deck = await page.request.post('/api/v1/decks', { headers, data: { title } });
  expect(deck.status()).toBe(201);
  const { id } = await deck.json();
  for (let index = 1; index <= 20; index += 1) {
    const card = await page.request.post(`/api/v1/decks/${id}/cards`, {
      headers,
      data: { question: `Question ${index}?`, answer: `Answer ${index}.` },
    });
    expect(card.status()).toBe(201);
  }
  return id as string;
}

async function scrollPageTo(page: Page, top: number) {
  await page.evaluate((y) => window.scrollTo(0, y), top);
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(top);
}

function listPlacement(page: Page) {
  return page.evaluate(() => ({
    scrollY: Math.round(window.scrollY),
    firstRow: Math.round(document.querySelector('[data-card-row]')!.getBoundingClientRect().top),
  }));
}

async function showKeyboard(page: Page, visible: { top: number; height: number }) {
  await page.evaluate(({ top, height }) => {
    const viewport = window.visualViewport!;
    Object.defineProperties(viewport, {
      height: { configurable: true, value: height },
      offsetTop: { configurable: true, value: top },
    });
    viewport.dispatchEvent(new Event('resize'));
  }, visible);
}

async function hideKeyboard(page: Page) {
  await page.evaluate(() => {
    Reflect.deleteProperty(window.visualViewport!, 'height');
    Reflect.deleteProperty(window.visualViewport!, 'offsetTop');
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
}

function studySideBottom(page: Page) {
  return () =>
    page.evaluate(() => Math.round(document.querySelector('[data-study-side]')!.getBoundingClientRect().bottom));
}

async function expectEditorOnTopOfVisibleArea(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const viewport = window.visualViewport!;
        const bar = document.querySelector('[data-card-form-bar]')!;
        const bounds = bar.getBoundingClientRect();
        const hit = document.elementFromPoint(bounds.left + 8, bounds.top + bounds.height / 2);
        return bounds.top >= viewport.offsetTop - 1 && bar.contains(hit);
      }),
    )
    .toBe(true);
}

async function expectEditorUnderStudyPanel(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const panel = document.querySelector('.deck-study-panel')!.getBoundingClientRect();
        const bar = document.querySelector('[data-card-form-bar]')!.getBoundingClientRect();
        return bar.top >= panel.bottom;
      }),
    )
    .toBe(true);
}

test.describe('landscape tablet typing in the right column', () => {
  test.use({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 1024, height: 768 },
    screen: { width: 1024, height: 768 },
  });

  test('the editor moves above the keyboard without moving the list', async ({ page, pilot }) => {
    const id = await seedTwentyCardDeck(page, pilot.origin, 'Philippine geography and history exam reviewer');
    await page.goto(`/library/decks/${id}`);
    await openAddCard(page);
    const question = page.getByLabel('Question', { exact: true });
    await expect(question).toBeVisible();
    await scrollPageTo(page, 300);
    const placement = await listPlacement(page);

    await question.tap();
    await showKeyboard(page, { top: 55, height: 340 });
    await expectCardFieldClear(question);
    await expectEditorOnTopOfVisibleArea(page);
    expect(await listPlacement(page)).toEqual(placement);

    await panVisualViewport(page, 300);
    await expectCardFieldClear(question);
    await expectEditorOnTopOfVisibleArea(page);
    expect(await listPlacement(page)).toEqual(placement);

    await question.blur();
    await hideKeyboard(page);
    await expectEditorUnderStudyPanel(page);
    expect(await listPlacement(page)).toEqual(placement);

    await question.tap();
    await page.setViewportSize({ width: 1024, height: 340 });
    await expectCardFieldClear(question);
    await expectEditorOnTopOfVisibleArea(page);
    expect(await listPlacement(page)).toEqual(placement);

    await question.blur();
    await page.setViewportSize({ width: 1024, height: 768 });
    await expectEditorUnderStudyPanel(page);
    expect(await listPlacement(page)).toEqual(placement);
  });

  test('at the top of a portrait page the editor covers the panel but not the deck heading', async ({
    page,
    pilot,
  }) => {
    const id = await seedTwentyCardDeck(page, pilot.origin, 'Philippine geography and history exam reviewer');
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto(`/library/decks/${id}`);
    await openAddCard(page);
    const question = page.getByLabel('Question', { exact: true });
    await expect(question).toBeVisible();
    const placement = await listPlacement(page);

    await question.tap();
    await showKeyboard(page, { top: 0, height: 600 });
    await expectCardFieldClear(question);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const heading = document.querySelector('.deck-heading')!.getBoundingClientRect();
          const bar = document.querySelector('[data-card-form-bar]')!.getBoundingClientRect();
          return bar.top >= heading.bottom;
        }),
      )
      .toBe(true);
    await expect.poll(studySideBottom(page)).toBeLessThanOrEqual(600);
    expect(await listPlacement(page)).toEqual(placement);
  });

  test('at the top of a page that shrinks for the keyboard, the last editor field still scrolls into view', async ({
    page,
    pilot,
  }) => {
    const id = await seedTwentyCardDeck(page, pilot.origin, 'Philippine geography and history exam reviewer');
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto(`/library/decks/${id}`);
    await openAddCard(page);
    const editor = page.locator('[data-study-side]');
    await editor.getByText('Optional details', { exact: true }).tap();
    const tip = editor.getByLabel('Tip to remember', { exact: true });
    await expect(tip).toBeInViewport({ ratio: 1 });
    const placement = await listPlacement(page);

    await editor.getByLabel('Question', { exact: true }).tap();
    await page.setViewportSize({ width: 768, height: 600 });
    await expect.poll(studySideBottom(page)).toBeLessThanOrEqual(600);
    await tip.evaluate((field: HTMLElement) => field.focus({ preventScroll: true }));
    await expect(tip).toBeInViewport({ ratio: 1 });
    expect(await listPlacement(page)).toEqual(placement);
  });

  test('at the top of a page, a heading that leaves too little room above the keyboard is covered too', async ({
    page,
    pilot,
  }) => {
    const id = await seedTwentyCardDeck(page, pilot.origin, 'Philippine geography and history exam reviewer');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/library/decks/${id}`);
    await openAddCard(page);
    const question = page.getByLabel('Question', { exact: true });
    await expect(question).toBeVisible();
    const placement = await listPlacement(page);

    await question.tap();
    await page.setViewportSize({ width: 1280, height: 470 });
    await expectEditorOnTopOfVisibleArea(page);
    await expect.poll(studySideBottom(page)).toBeLessThanOrEqual(470);
    const editorHeight = await page.evaluate(
      () => document.querySelector('[data-study-side]')!.getBoundingClientRect().height,
    );
    expect(editorHeight).toBeGreaterThanOrEqual(18 * 16);
    expect(await listPlacement(page)).toEqual(placement);
  });

  test('the editor stays above the keyboard when content above the cards grows while typing', async ({
    page,
    pilot,
  }) => {
    const id = await seedTwentyCardDeck(page, pilot.origin, 'Philippine geography');
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto(`/library/decks/${id}`);
    await openAddCard(page);
    const question = page.getByLabel('Question', { exact: true });
    await question.tap();
    await showKeyboard(page, { top: 0, height: 600 });
    await expect.poll(studySideBottom(page)).toBeLessThanOrEqual(600);

    await page.evaluate(() => {
      const notice = document.createElement('div');
      notice.style.height = '96px';
      document.querySelector('.deck-heading')!.before(notice);
    });
    await expect.poll(studySideBottom(page)).toBeLessThanOrEqual(600);
    await expect(question).toBeFocused();
  });

  test('a short deck keeps its scroll position at the end of the page when the keyboard opens', async ({
    page,
    pilot,
  }) => {
    const id = await seedDeckCards(page, pilot.origin, 'Philippine geography', [
      { question: 'What is an archipelago?', answer: 'A group of islands.' },
    ]);
    await page.goto(`/library/decks/${id}`);
    await openAddCard(page);
    const question = page.getByLabel('Question', { exact: true });
    await expect(question).toBeVisible();
    const end = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    expect(end).toBeGreaterThan(0);
    await scrollPageTo(page, end);
    const placement = await listPlacement(page);

    await question.tap();
    await showKeyboard(page, { top: 55, height: 340 });
    await expectCardFieldClear(question);
    await expectEditorOnTopOfVisibleArea(page);
    expect(await listPlacement(page)).toEqual(placement);
  });

  test('an editor opened before the page widens keeps the list in place when the keyboard opens', async ({
    page,
    pilot,
  }) => {
    const id = await seedTwentyCardDeck(page, pilot.origin, 'Philippine geography');
    await page.setViewportSize({ width: 650, height: 768 });
    await page.goto(`/library/decks/${id}`);
    await openAddCard(page);
    await expect(page.getByRole('dialog', { name: 'New card', exact: true })).toBeVisible();
    await page.setViewportSize({ width: 1024, height: 768 });
    const question = page.getByLabel('Question', { exact: true });
    await expect(page.getByRole('dialog', { name: 'New card', exact: true })).toHaveCount(0);
    await expect(question).toBeVisible();
    await scrollPageTo(page, 300);
    const placement = await listPlacement(page);

    await question.tap();
    await showKeyboard(page, { top: 55, height: 340 });
    await expectCardFieldClear(question);
    await expectEditorOnTopOfVisibleArea(page);
    expect(await listPlacement(page)).toEqual(placement);
  });
});

test('a desktop resize while typing still unpins the right column on a short window', async ({ page, pilot }) => {
  const id = await seedTwentyCardDeck(page, pilot.origin, 'Philippine geography');
  await page.setViewportSize({ width: 1920, height: 950 });
  await page.goto(`/library/decks/${id}`);
  await openAddCard(page);
  const question = page.getByLabel('Question', { exact: true });
  await question.click();
  const rightColumnPosition = () =>
    page.evaluate(() => getComputedStyle(document.querySelector('[data-study-side]')!).position);
  await expect.poll(rightColumnPosition).toBe('sticky');
  await page.setViewportSize({ width: 1920, height: 475 });
  await expect.poll(rightColumnPosition).toBe('static');
  await expect(question).toBeFocused();
});

test('with enlarged text on a tablet, the deck page keeps the phone actions and card rows have no menu button', async ({
  page,
  pilot,
}) => {
  const id = await seedDeckCards(page, pilot.origin, 'Philippine geography', [
    { question: 'What is an archipelago?', answer: 'A group of islands.' },
    { question: 'What is a strait?', answer: 'A narrow passage of water.' },
  ]);
  await page.setViewportSize({ width: 744, height: 1089 });
  await page.goto(`/library/decks/${id}`);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await page.getByRole('button', { name: 'Add cards', exact: true }).click();
  const addMenu = page.getByRole('dialog', { name: 'Add cards', exact: true });
  await expect(addMenu.getByRole('link', { name: 'Paste cards', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await selectFromCardMenu(page);
  await page.getByRole('button', { name: 'Close selection', exact: true }).click();

  const row = page.locator('[data-card-row]').filter({ hasText: 'What is an archipelago?' });
  await expect(row).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(page.getByRole('button', { name: /^More actions for / })).toHaveCount(0);

  await row.click();
  const card = page.getByRole('dialog', { name: 'What is an archipelago?', exact: true });
  await expect(card.getByRole('button', { name: 'Edit card', exact: true })).toBeVisible();
  await card.getByRole('button', { name: 'Delete', exact: true }).click();
  const confirmation = card.getByRole('region', { name: 'Delete card?', exact: true });
  await confirmation.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(row).toHaveCount(0);
  await expect(page.locator('[data-card-row]')).toHaveCount(1);
});

test('on tall tablets and wider, the deck page keeps everything above the card list still while the cards scroll', async ({
  page,
  pilot,
}) => {
  const id = await seedTwentyCardDeck(page, pilot.origin, 'Philippine geography');
  const box = async (locator: Locator) => (await locator.boundingBox())!;
  for (const [width, height] of [
    [744, 1089],
    [1376, 988],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(`/library/decks/${id}`);
    const cardsHeader = page.getByRole('group', { name: 'Cards header', exact: true });
    await expect(cardsHeader.getByRole('searchbox')).toBeVisible();
    const parts = [
      page.getByRole('link', { name: 'Revue', exact: true }),
      page.getByRole('navigation', { name: 'Your workspace' }).getByRole('link', { name: 'Library', exact: true }),
      page.getByRole('heading', { name: 'Philippine geography', level: 1 }),
      cardsHeader.getByRole('searchbox'),
      page.getByRole('button', { name: 'Add card', exact: true }),
    ];
    const firstCard = page.locator('.deck-cards-header + *').getByRole('button').first();
    const read = async () => ({ parts: await Promise.all(parts.map(box)), card: await box(firstCard) });
    const atTop = await read();
    await page.evaluate(() => window.scrollTo({ top: 300, behavior: 'instant' }));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(300);
    const scrolled = await read();
    expect(scrolled.card.y).toBeCloseTo(atTop.card.y - 300, 0);
    for (const [index, part] of scrolled.parts.entries()) {
      expect(part.y, `${width}x${height} part ${index}`).toBeCloseTo(atTop.parts[index].y, 0);
    }
  }
});

test.describe('phone deck rename', () => {
  test.use({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 763 },
    screen: { width: 390, height: 844 },
  });

  test('Rename deck moves into the area above the keyboard', async ({ page, pilot }) => {
    await seedActionDecks(page, pilot.origin);
    await page.getByRole('button', { name: 'More actions for Philippine geography' }).tap();
    await page
      .getByRole('dialog', { name: 'Philippine geography' })
      .getByRole('button', { name: 'Rename', exact: true })
      .tap();
    const rename = page.getByRole('dialog', { name: 'Rename deck' });
    const name = rename.getByRole('textbox', { name: 'Name', exact: true });
    await name.tap();
    await name.fill('Philippine landmarks');
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperties(viewport, {
        height: { configurable: true, value: 360 },
        offsetTop: { configurable: true, value: 55 },
      });
      viewport.dispatchEvent(new Event('resize'));
    });

    await expect
      .poll(() =>
        rename.evaluate((dialog) => {
          const { offsetTop, height } = window.visualViewport!;
          const bounds = dialog.getBoundingClientRect();
          return bounds.top >= offsetTop && bounds.bottom <= offsetTop + height;
        }),
      )
      .toBe(true);
    await expect(rename.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
  });

  for (const screen of [
    { name: 'an upright phone', width: 390, height: 763, keyboardViewport: 438 },
    { name: 'a small phone held sideways', width: 568, height: 320, keyboardViewport: 150 },
  ]) {
    test(`renaming from the deck name keeps the page in place and the field above the keyboard on ${screen.name}`, async ({
      page,
      pilot,
    }) => {
      // An iPhone scrolls the page to a field that takes focus below the screen, and keeps the focus on that field when
      // a button is tapped. Desktop browsers do neither.
      await page.addInitScript(() => {
        const nativeFocus = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'focus')!
          .value as HTMLElement['focus'];
        HTMLElement.prototype.focus = function (options) {
          nativeFocus.call(this, options);
          const belowScreen = this.getBoundingClientRect().bottom > window.innerHeight;
          if (this instanceof HTMLInputElement && belowScreen && !options?.preventScroll) {
            window.scrollTo(0, document.documentElement.scrollHeight);
          }
        };
      });
      await page.setViewportSize(screen);
      const id = await seedTwentyCardDeck(page, pilot.origin, 'Philippine geography');
      await page.goto(`/library/decks/${id}`);
      await expect(deckNameButton(page)).toBeVisible();
      const settings = page.getByRole('dialog', { name: 'Deck settings' });
      const name = settings.getByRole('textbox', { name: 'Name', exact: true });
      const pressWithoutFocus = (button: Locator) =>
        button.evaluate((element: HTMLElement) => element.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      const scrollY = () => page.evaluate(() => Math.round(window.scrollY));

      for (const start of [
        { scrolled: 0, opener: deckNameButton(page) },
        { scrolled: 90, opener: deckNameButton(page) },
        { scrolled: 300, opener: page.locator('.deck-bar-name') },
        { scrolled: 300, opener: page.locator('.deck-bar-name') },
      ]) {
        await page.evaluate((top) => {
          (document.activeElement as HTMLElement).blur();
          window.scrollTo(0, top);
        }, start.scrolled);
        await expect(start.opener).toBeInViewport();
        await pressWithoutFocus(start.opener);
        await expect(name).toBeFocused();
        await waitForSheetToSettle(settings);
        await showKeyboard(page, { top: 0, height: screen.keyboardViewport });
        await expect(settings).toHaveAttribute('data-keyboard-open');
        expect(await scrollY()).toBe(start.scrolled);
        await expect
          .poll(() => name.evaluate((field) => field.getBoundingClientRect().bottom))
          .toBeLessThanOrEqual(screen.keyboardViewport);

        const behindKeyboard = page.locator('.sheet-behind-keyboard');
        const colorOf = (part: Locator) => part.evaluate((element) => getComputedStyle(element).backgroundColor);
        const fill = (await behindKeyboard.boundingBox())!;
        expect(fill).toMatchObject({ x: 0, y: screen.keyboardViewport, width: screen.width });
        expect(fill.y + fill.height, 'the page stays covered down to the keyboard').toBeGreaterThan(screen.height);
        expect(await colorOf(behindKeyboard)).toBe(await colorOf(settings));

        await pressWithoutFocus(settings.getByRole('button', { name: 'Close deck settings' }));
        await expect(settings).toHaveCount(0);
        await expect(behindKeyboard).toHaveCount(0);
        await hideKeyboard(page);
        await expect(start.opener).toBeFocused();
        expect(await scrollY()).toBe(start.scrolled);
      }
    });
  }

  test('scrolling Deck settings with the keyboard open stays where the learner left it', async ({ page, pilot }) => {
    await page.setViewportSize({ width: 390, height: 500 });
    const id = await seedTwentyCardDeck(page, pilot.origin, 'Philippine geography');
    await page.goto(`/library/decks/${id}`);
    await deckNameButton(page).tap();
    const settings = page.getByRole('dialog', { name: 'Deck settings' });
    await expect(settings.getByRole('textbox', { name: 'Name', exact: true })).toBeFocused();
    await showKeyboard(page, { top: 0, height: 300 });
    await expect(settings).toHaveAttribute('data-keyboard-open');
    const scrolledParts = () =>
      settings.evaluate((sheet) => [sheet, sheet.querySelector('.dialog-scroll')!].map((part) => part.scrollTop));
    await settings.evaluate((sheet) => {
      for (const part of [sheet, sheet.querySelector('.dialog-scroll')!]) part.scrollTop = part.scrollHeight;
    });
    const before = await scrolledParts();
    expect(Math.max(...before)).toBeGreaterThan(80);

    await page.evaluate(() => window.scrollTo(0, 60));
    await showKeyboard(page, { top: 12, height: 300 });

    await expect
      .poll(() => settings.evaluate((sheet) => sheet.style.getPropertyValue('--keyboard-viewport-top')))
      .toBe('12px');
    expect(await scrolledParts()).toEqual(before);
    const fill = await page.locator('.sheet-behind-keyboard').boundingBox();
    expect(fill?.y, 'the cover follows a page that moved').toBe(300);
  });

  test('a failed save shows its message after scrolling down a long card form', async ({ page, pilot }) => {
    const id = await seedTwentyCardDeck(page, pilot.origin, 'Philippine geography');
    await page.goto(`/library/decks/${id}`);
    await page.locator('[data-card-row]').first().click();
    await page.getByRole('button', { name: 'Edit card', exact: true }).click();
    await page.getByText('Optional details', { exact: true }).click();
    const explanation = page.getByRole('textbox', { name: 'Explanation' });
    await explanation.fill('Made up. '.repeat(60));
    await explanation.evaluate((field) => field.scrollIntoView({ block: 'end' }));
    await page.route('**/api/v1/cards/*', (route) => route.fulfill({ status: 500 }));
    await page.getByRole('button', { name: 'Save card', exact: true }).click();
    const problem = page.getByRole('dialog').getByRole('alert');
    await expect(problem).toBeFocused();
    await expect(problem).toBeInViewport({ ratio: 1 });
  });

  test('deck actions sit on the bottom edge and close with a swipe down or a tap above, but not after a name is typed', async ({
    page,
    pilot,
    browserName,
  }) => {
    await seedActionDecks(page, pilot.origin);
    const more = page.getByRole('button', { name: 'More actions for Philippine geography' });
    const actions = page.getByRole('dialog', { name: 'Philippine geography' });
    const openActions = async () => {
      await more.tap();
      await expect(actions).toBeVisible();
      await waitForSheetToSettle(actions);
    };
    const drag = async (sheet: Locator, distance: number, steps: number) => {
      const box = (await sheet.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + 12);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2, box.y + 12 + distance, { steps });
      await page.mouse.up();
    };

    await openActions();
    const resting = (await actions.boundingBox())!;
    expect(resting.x).toBe(0);
    expect(resting.width).toBe(390);
    expect(resting.y + resting.height).toBeCloseTo(763, 0);

    await drag(actions, 40, 8);
    await expect(actions).toBeVisible();
    await expect.poll(async () => (await actions.boundingBox())!.y).toBeCloseTo(resting.y, 0);

    await drag(actions, 220, 4);
    await expect(actions).toBeHidden();
    await expect(more).toBeFocused();
    await expect(page.locator('.action-sheet-leaving')).toHaveCount(0);

    if (browserName === 'chromium') {
      await openActions();
      const touch = await page.context().newCDPSession(page);
      const heading = (await actions.getByRole('heading').boundingBox())!;
      const finger = (y: number) => [{ x: heading.x + 20, y }];
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: finger(heading.y + 8) });
      for (let step = 1; step <= 6; step++) {
        await touch.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: finger(heading.y + 8 + step * 40),
        });
      }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(actions).toBeHidden();
    }

    await openActions();
    const leavingBackdrop = page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          new MutationObserver((_, observer) => {
            const copy = document.querySelector('.action-sheet-leaving');
            if (!copy) return;
            observer.disconnect();
            resolve(getComputedStyle(copy, '::backdrop').display);
          }).observe(document.body, { childList: true });
        }),
    );
    await page.mouse.click(195, resting.y / 2);
    await expect(actions).toBeHidden();
    expect(await leavingBackdrop).toBe('none');

    await openActions();
    await actions.getByRole('button', { name: 'Rename', exact: true }).tap();
    const rename = page.getByRole('dialog', { name: 'Rename deck' });
    await waitForSheetToSettle(rename);
    await drag(rename, 220, 4);
    await expect(rename).toBeHidden();

    await openActions();
    await actions.getByRole('button', { name: 'Rename', exact: true }).tap();
    await rename.getByRole('textbox', { name: 'Name', exact: true }).fill('Philippine landmarks');
    await drag(rename, 220, 4);
    await page.mouse.click(195, 40);
    await expect(rename).toBeVisible();
    await expect(rename.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Philippine landmarks');
  });

  test('a sheet reopened while it closes continues from where it is', async ({ page, pilot }) => {
    await seedActionDecks(page, pilot.origin);
    const more = page.getByRole('button', { name: 'More actions for Philippine geography' });
    const actions = page.getByRole('dialog', { name: 'Philippine geography' });
    await more.tap();
    await waitForSheetToSettle(actions);
    const resting = (await actions.boundingBox())!;

    const leaving = page.locator('.action-sheet-leaving');
    await page.evaluate(() => {
      new MutationObserver((_, observer) => {
        const copy = document.querySelector('.action-sheet-leaving');
        const slide = copy?.getAnimations()[0];
        if (!slide) return;
        observer.disconnect();
        slide.pause();
        slide.currentTime = 90;
      }).observe(document.body, { childList: true });
    });
    await page.mouse.click(195, resting.y / 2);
    await expect(leaving).toHaveCount(1);
    const leavingTop = (await leaving.boundingBox())!.y;
    expect(leavingTop).toBeGreaterThan(resting.y + 20);
    expect(leavingTop).toBeLessThan(resting.y + resting.height);

    const startOffset = await more.evaluate((button: HTMLButtonElement) => {
      button.click();
      return new Promise<number>((resolve) => {
        const readStart = () => {
          const slide = document.querySelector('dialog[open]')?.getAnimations()[0];
          if (!slide) return void requestAnimationFrame(readStart);
          const [start] = (slide.effect as KeyframeEffect).getKeyframes();
          resolve(new DOMMatrixReadOnly(String(start.transform)).m42);
        };
        readStart();
      });
    });
    expect(startOffset).toBeCloseTo(leavingTop - resting.y, 0);
    await expect(leaving).toHaveCount(0);
    await waitForSheetToSettle(actions);
    expect((await actions.boundingBox())!.y).toBeCloseTo(resting.y, 0);
  });

  test('a name typed before the dialog becomes a sheet survives a tap above it', async ({ page, pilot }) => {
    await seedActionDecks(page, pilot.origin);
    await page.setViewportSize({ width: 800, height: 390 });
    await page.getByRole('button', { name: 'More actions for Philippine geography' }).tap();
    await page.getByRole('button', { name: 'Rename', exact: true }).tap();
    const rename = page.getByRole('dialog', { name: 'Rename deck' });
    const name = rename.getByRole('textbox', { name: 'Name', exact: true });
    await name.fill('Philippine landmarks');
    await page.setViewportSize({ width: 390, height: 763 });
    await expect.poll(async () => (await rename.boundingBox())!.width).toBe(390);
    await page.mouse.click(195, 40);
    await expect(name).toHaveValue('Philippine landmarks');
  });

  test('tall Deck settings scroll by touch, and Reviews saves without losing a typed name or closing', async ({
    page,
    pilot,
    browserName,
  }) => {
    await seedActionDecks(page, pilot.origin);
    await page.getByRole('link', { name: 'Open Philippine geography', exact: true }).tap();
    await page.setViewportSize({ width: 568, height: 320 });
    await deckNameButton(page).click();
    const settings = page.getByRole('dialog', { name: 'Deck settings' });
    const reviews = settings.getByRole('switch', { name: 'Reviews' });
    await expect(reviews).toBeVisible();
    await waitForSheetToSettle(settings);
    const close = settings.getByRole('button', { name: 'Close deck settings' });
    if (browserName === 'chromium') {
      const touch = await page.context().newCDPSession(page);
      const finger = (y: number) => [{ x: 284, y }];
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: finger(280) });
      for (const y of [260, 220, 180, 140]) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: finger(y) });
      }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect
        .poll(() => settings.locator('.dialog-scroll').evaluate((area) => area.scrollTop))
        .toBeGreaterThan(40);
      expect(await settings.evaluate((sheet) => sheet.scrollTop)).toBe(0);
      await expect(close).toBeInViewport({ ratio: 1 });
    }

    await page.setViewportSize({ width: 390, height: 763 });
    const name = settings.getByRole('textbox', { name: 'Name', exact: true });
    async function switchReviews(saved: 'true' | 'false') {
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(
        '**/api/v1/decks/*/archive',
        async (route) => {
          await held;
          await route.continue();
        },
        { times: 1 },
      );
      await reviews.press('Space');
      await expect(reviews).toHaveAttribute('aria-disabled', 'true');
      await expect(reviews).toBeFocused();
      await page.mouse.click(195, 20);
      await expect(page.getByRole('dialog', { name: 'Discard your changes?' })).toHaveCount(0);
      await expect(settings).toBeVisible();
      release();
      await expect(reviews).not.toHaveAttribute('aria-disabled');
      await expect(reviews).toHaveAttribute('aria-checked', saved);
    }
    await switchReviews('false');
    await name.fill('Philippine landmarks');
    await switchReviews('true');
    await expect(name).toHaveValue('Philippine landmarks');
    const save = settings.getByRole('button', { name: 'Save', exact: true });
    await expect.poll(async () => (await save.boundingBox())!.width).toBe(48);
    const [saveBox, nameBox] = await Promise.all([save, name].map(async (part) => (await part.boundingBox())!));
    expect(saveBox.x).toBeGreaterThan(nameBox.x + nameBox.width);
    expect(saveBox.y + saveBox.height / 2).toBeCloseTo(nameBox.y + nameBox.height / 2, 0);
  });

  test('a double tap on Delete deck in Deck settings asks first and deletes nothing', async ({ page, pilot }) => {
    await seedActionDecks(page, pilot.origin);
    const deletions: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/api/v1/decks/deletions')) deletions.push(request.method());
    });
    await page.getByRole('link', { name: 'Open Philippine geography', exact: true }).tap();
    await deckNameButton(page).tap();
    const settings = page.getByRole('dialog', { name: 'Deck settings' });
    const deleteRow = settings.getByRole('button', { name: /^Delete deck/ });
    await deleteRow.scrollIntoViewIfNeeded();
    await waitForSheetToSettle(settings);
    const box = (await deleteRow.boundingBox())!;
    const finger = { x: box.x + box.width * 0.88, y: box.y + box.height / 2 };
    const confirmDelete = settings.getByRole('button', { name: 'Delete', exact: true });
    await doubleTap(page, finger, () => expectUnderFinger(confirmDelete, finger));
    await expect(settings.getByRole('button', { name: 'Keep', exact: true })).toBeFocused();
    expect(deletions).toEqual([]);
  });
});

test.describe('phone card screen scroll containment', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 763 } });

  test('scrolling at the pane boundary after keyboard dismissal leaves the deck in place', async ({
    page,
    pilot,
    browserName,
  }) => {
    const learner = await registerDeckLearner(page, pilot.origin);
    const { headerName, token } = await (await page.request.get('/api/v1/auth/csrf')).json();
    const headers = { [headerName]: token, 'X-Revue-Learner': learner };
    const deck = await page.request.post('/api/v1/decks', { headers, data: { title: 'Keyboard practice' } });
    expect(deck.status()).toBe(201);
    const { id } = await deck.json();
    const cards = Array.from({ length: 28 }, (_, index) => ({
      question: `Question ${index + 1}?`,
      answer: `Answer ${index + 1}.`,
    }));
    const imported = await page.request.post(`/api/v1/decks/${id}/import`, {
      headers: { ...headers, 'Idempotency-Key': randomUUID() },
      data: { cards },
    });
    expect(imported.status()).toBe(201);
    await page.goto(`/library/decks/${id}`);
    await expect(page.getByText('Question 15?', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.scrollingElement!.scrollHeight - window.innerHeight)).toBeGreaterThan(
      160,
    );
    await openAddCard(page);

    const editor = page.getByRole('dialog', { name: 'New card' });
    await editor.getByText('Optional details', { exact: true }).tap();
    const explanation = editor.getByRole('textbox', { name: 'Explanation' });
    await explanation.tap();
    await page.evaluate(() => {
      const viewport = window.visualViewport!;
      Object.defineProperties(viewport, {
        height: { configurable: true, value: 396 },
        offsetTop: { configurable: true, value: 55 },
      });
      viewport.dispatchEvent(new Event('resize'));
    });
    await expectScreenOnVisibleArea(editor);
    await explanation.blur();
    await expect(editor).not.toHaveAttribute('data-keyboard-open');
    const pane = editor.locator('.card-screen-body');
    await pane.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    const position = () =>
      editor.evaluate((element) => ({
        deck: window.scrollY,
        editor: element.getBoundingClientRect().top,
      }));
    const initial = await position();
    if (browserName === 'chromium') {
      const touch = await page.context().newCDPSession(page);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 8, y: 560 }] });
      for (const y of [530, 490, 450, 415, 385]) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 8, y }] });
        await page.evaluate(() => new Promise(requestAnimationFrame));
        expect(await position()).toEqual(initial);
      }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await touch.detach();
    } else {
      await page.mouse.move(8, 560);
      await page.mouse.wheel(0, 175);
    }
    await page.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    });
    expect(await position()).toEqual(initial);
  });
});

test('a double click on Delete in the deck menu asks first and deletes nothing', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedActionDecks(page, pilot.origin);
  const deletions: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/v1/decks/deletions')) deletions.push(request.method());
  });
  await page.getByRole('button', { name: 'More actions for Philippine geography' }).click();
  const deleteRow = page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true });
  const { width, height } = (await deleteRow.boundingBox())!;
  await deleteRow.dblclick({ position: { x: width * 0.88, y: height / 2 } });
  const confirmation = page.getByRole('dialog', { name: 'Delete deck?' });
  await expect(confirmation.getByRole('button', { name: 'Keep', exact: true })).toBeFocused();
  expect(deletions).toEqual([]);

  await confirmation.getByRole('button', { name: 'Delete', exact: true }).press('Enter');
  await expect(page.getByRole('link', { name: 'Philippine geography' })).toHaveCount(0);
  expect(deletions).toEqual(['POST']);
});

test('a double click on Cancel in Rename asks before it discards the typed name', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedActionDecks(page, pilot.origin);
  await page.getByRole('button', { name: 'More actions for Philippine geography' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Rename', exact: true }).click();
  const rename = page.getByRole('dialog', { name: 'Rename deck' });
  const name = rename.getByLabel('Name', { exact: true });
  await name.fill('Philippine landmarks');
  await rename.getByRole('button', { name: 'Cancel', exact: true }).dblclick();
  const prompt = page.getByRole('dialog', { name: 'Discard your changes?' });
  await prompt.getByRole('button', { name: 'Keep editing', exact: true }).press('Enter');
  await expect(name).toHaveValue('Philippine landmarks');
});

test('My decks confirms single actions and returns focus to the deck or Library', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedActionDecks(page, pilot.origin);
  const more = page.getByRole('button', { name: 'More actions for Philippine geography' });
  for (const viewport of [
    { width: 390, height: 763 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await expect
      .poll(() =>
        more.evaluate((element) => {
          const tile = element.parentElement!.getBoundingClientRect();
          const button = element.getBoundingClientRect();
          const outline = getComputedStyle(element, '::before');
          const top = button.top - tile.top + Number.parseFloat(outline.top);
          const right = tile.right - button.right + Number.parseFloat(outline.right);
          return Math.abs(top - right);
        }),
      )
      .toBeLessThan(1);
  }
  await more.click();
  const menu = page.getByRole('dialog', { name: 'Philippine geography' });
  await menu.getByRole('button', { name: 'Rename', exact: true }).click();
  const rename = page.getByRole('dialog', { name: 'Rename deck' });
  await rename.getByRole('textbox', { name: 'Name', exact: true }).fill('Philippine landmarks');
  await rename.getByRole('button', { name: 'Save', exact: true }).click();

  const renamed = page.getByRole('button', { name: 'More actions for Philippine landmarks' });
  await expect(renamed).toBeFocused();
  await renamed.click();
  const renamedMenu = page.getByRole('dialog', { name: 'Philippine landmarks' });
  await renamedMenu.getByRole('button', { name: 'Pause', exact: true }).click();
  const pause = page.getByRole('dialog', { name: 'Pause deck?' });
  await expect(pause.getByText('Philippine landmarks', { exact: true })).toBeVisible();
  const cornerRadii = await pause.evaluate((dialog) => {
    const style = getComputedStyle(dialog);
    return [
      style.borderTopLeftRadius,
      style.borderTopRightRadius,
      style.borderBottomRightRadius,
      style.borderBottomLeftRadius,
    ];
  });
  expect(new Set(cornerRadii).size).toBe(1);
  const cancel = pause.getByRole('button', { name: 'Cancel', exact: true });
  const pauseDeck = pause.getByRole('button', { name: 'Pause deck', exact: true });
  await expect(cancel).toBeFocused();
  await expect(pauseDeck).toHaveCSS('background-image', /^radial-gradient/);
  await expect(pause.getByRole('list')).toHaveCSS('background-image', /^linear-gradient/);
  await cancel.press('Tab');
  await expect(pauseDeck).toBeFocused();
  await expect(pauseDeck).toHaveCSS('outline-style', 'solid');
  await pause.evaluate((dialog) => dialog.focus());
  await expect(pause).toHaveCSS('outline-style', 'none');
  await cancel.click();
  await renamedMenu.getByRole('button', { name: 'Delete', exact: true }).click();
  const deletion = page.getByRole('dialog', { name: 'Delete deck?' });
  await expect(deletion).toHaveAccessibleDescription(/You can restore this from Recently deleted for 24 hours\./);
  const keep = deletion.getByRole('button', { name: 'Keep', exact: true });
  const deleteDeck = deletion.getByRole('button', { name: 'Delete', exact: true });
  await expect(keep).toBeFocused();
  const [keepBox, deleteBox] = await Promise.all([keep.boundingBox(), deleteDeck.boundingBox()]);
  expect(keepBox!.width).toBeCloseTo(deleteBox!.width, 0);
  expect(keepBox!.height).toBeCloseTo(deleteBox!.height, 0);
  await keep.press('Tab');
  await expect(deleteDeck).toBeFocused();
  await expect(deleteDeck).toHaveCSS('outline-color', 'rgb(55, 48, 163)');
  await page.emulateMedia({ contrast: 'more' });
  await expect(keep).toHaveCSS('box-shadow', 'none');
  await expect(deleteDeck).toHaveCSS('box-shadow', 'none');
  await expect(deleteDeck).toHaveCSS('outline-style', 'solid');
  await page.emulateMedia({ contrast: 'no-preference', forcedColors: 'active' });
  await expect(keep).toHaveCSS('border-top-width', '1px');
  await expect(deleteDeck).toHaveCSS('outline-style', 'solid');
  await page.emulateMedia({ forcedColors: 'none' });
  await deleteDeck.click();
  await expect(page.getByText('Deck deleted.', { exact: true })).toBeVisible();
  await expect(renamed).toHaveCount(0);
});

test.describe('touch and keyboard focus', () => {
  test.use({ viewport: { width: 390, height: 763 }, isMobile: true, hasTouch: true });

  test('Library stack shows keyboard focus only after keyboard input on a touch screen', async ({ page, pilot }) => {
    await seedActionDecks(page, pilot.origin);
    const surface = page.locator('.deck-carousel-card[data-slot="front"]');
    const deck = surface.getByRole('link', { name: /^Open / });
    await page.keyboard.press('Tab');
    await deck.focus();
    await expect(surface).toHaveCSS('outline-style', 'solid');

    await deck.press('Enter');
    await page.getByRole('link', { name: 'Back to Library', exact: true }).tap();
    await expect(deck).toBeFocused();
    await expect(surface).toHaveCSS('outline-style', 'none');

    await page.keyboard.press('Tab');
    await deck.focus();
    await expect(surface).toHaveCSS('outline-style', 'solid');
    await deck.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true, button: 0 });
    await expect(deck).toBeFocused();
    await expect(surface).toHaveCSS('outline-style', 'none');
  });
});

test('My decks keeps the selection through a cancelled or unconfirmed bulk action', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await seedActionDecks(page, pilot.origin);
  const selection = await openDeckSelection(page);
  const geography = selection.getByRole('checkbox', { name: /Philippine geography/ });
  const statistics = selection.getByRole('checkbox', { name: /Statistics basics/ });
  await expect(selection.getByText('0 of 3 selected', { exact: true })).toBeVisible();
  await expect(selection.getByRole('button', { name: 'Pause', exact: true })).toBeDisabled();
  await geography.check();
  const all = selection.getByRole('checkbox', { name: 'Select all 3 decks in this view' });
  await expect(all).toHaveJSProperty('indeterminate', true);
  await all.check();
  await expect(selection.getByText('3 of 3 selected', { exact: true })).toBeVisible();
  await expect(selection.getByRole('button').last(), 'the main action is last').toHaveText('Pause');
  await selection.getByRole('checkbox', { name: /Cell structure and transport/ }).uncheck();
  await expect(selection.getByText('2 of 3 selected', { exact: true })).toBeVisible();

  await selection.getByRole('button', { name: 'Delete', exact: true }).click();
  const deletion = page.getByRole('dialog', { name: 'Delete 2 decks?' });
  await expect(deletion.getByRole('listitem')).toHaveText(['Philippine geography', 'Statistics basics']);
  await expect(deletion.getByRole('list')).not.toHaveAttribute('tabindex', '0');
  await deletion.getByRole('button', { name: 'Keep', exact: true }).click();
  await expect(geography).toBeChecked();
  await expect(statistics).toBeChecked();

  await page.route('**/api/v1/decks/bulk', (route) => route.fulfill({ status: 503, json: {} }), { times: 1 });
  let refresh!: () => void;
  const freshRead = new Promise<void>((resolve) => {
    refresh = resolve;
  });
  await page.route(
    '**/api/v1/decks',
    async (route) => {
      await freshRead;
      await route.continue();
    },
    { times: 1 },
  );
  await selection.getByRole('button', { name: 'Pause', exact: true }).click();
  const pause = page.getByRole('dialog', { name: 'Pause 2 decks?' });
  const submit = pause.getByRole('button', { name: 'Pause 2 decks', exact: true });
  try {
    await submit.click();
    await expect(pause.getByRole('button', { name: 'Checking Library…' })).toBeDisabled();
    await expect(submit).toHaveCount(0);
  } finally {
    refresh();
  }
  await expect(pause.getByRole('alert')).toContainText('couldn’t confirm');
  await submit.click();
  await expect(page.getByText('Paused 2 decks.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Cell structure and transport', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Philippine geography', exact: true })).toHaveCount(0);
});

test('the Library menu drops over the search row with no row looking pressed', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await seedActionDecks(page, pilot.origin);
  const libraryActions = page.getByRole('button', { name: 'Library actions', exact: true });
  await libraryActions.click();
  await expect(libraryActions).toHaveAttribute('aria-expanded', 'true');
  const select = page.getByRole('button', { name: 'Select decks', exact: true });
  const recovery = page.getByRole('link', { name: 'Recently deleted', exact: true });
  await expect(select).toHaveAccessibleDescription('Pause or delete several');
  await page.mouse.move(0, 0);
  for (const row of [select, recovery]) {
    await expect(row).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const onTop = await row.evaluate((element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return [top + 4, (top + bottom) / 2, bottom - 4].every((y) =>
        element.contains(document.elementFromPoint((left + right) / 2, y)),
      );
    });
    expect(onTop).toBe(true);
  }
  await recovery.focus();
  await page.keyboard.press('Escape');
  await expect(recovery).toBeHidden();
  await expect(libraryActions).toBeFocused();

  await page.getByRole('button', { name: 'More actions for Philippine geography' }).click();
  const menu = page.getByRole('dialog', { name: 'Philippine geography', exact: true });
  await expect(menu.getByRole('group').getByRole('button')).toHaveText(['Rename', 'Pause', 'Delete']);
});

test('deck buttons go gray before a choice and fade in their own color while a delete runs', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await seedDeckCards(page, pilot.origin, 'Landforms', [{ question: 'What is a strait?', answer: 'A waterway.' }]);
  await page.goto('/library');
  const selection = await openDeckSelection(page);
  const remove = selection.getByRole('button', { name: 'Delete', exact: true });
  const colorOf = (button: Locator) => button.evaluate((element) => getComputedStyle(element).color);
  const gray = await colorOf(selection.getByRole('button', { name: 'Pause', exact: true }));
  await expect(remove).toBeDisabled();
  await expect(remove).toHaveCSS('color', gray);
  await expect(remove).toHaveCSS('opacity', '1');

  await selection.getByRole('checkbox', { name: /Landforms/ }).press('Space');
  await expect(remove).not.toHaveCSS('color', gray);
  const red = await colorOf(remove);
  await remove.click();
  let finishDelete = () => {};
  const deleteAnswered = new Promise<void>((resolve) => (finishDelete = resolve));
  await page.route('**/api/v1/**', async (route) => {
    if (route.request().method() !== 'GET') await deleteAnswered;
    await route.continue();
  });
  const confirmation = page.getByRole('dialog', { name: 'Delete deck?', exact: true });
  await confirmation.getByRole('button', { name: 'Delete', exact: true }).click();
  const deleting = confirmation.getByRole('button', { name: 'Deleting…', exact: true });
  await expect(deleting).toHaveCSS('color', red);
  await expect(deleting).toHaveCSS('opacity', '0.45');
  finishDelete();
  await expect(confirmation).toHaveCount(0);
});

test('a long deck confirmation list can be read with the keyboard', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await registerDeckLearner(page, pilot.origin);
  const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
  for (let index = 1; index <= 8; index++) {
    await expect(
      await page.request.post('/api/v1/decks', {
        headers: { [csrf.headerName]: csrf.token },
        data: { title: `Study deck ${index}` },
      }),
    ).toBeOK();
  }
  await page.goto('/library');
  const selection = await openDeckSelection(page);
  const selectAll = selection.getByRole('checkbox', { name: 'Select all 8 decks in this view' });
  await selectAll.press('Space');
  await expect(selection.getByText('8 of 8 selected', { exact: true })).toBeVisible();
  await waitForSheetToSettle(selection);
  const firstPosition = (await selectAll.boundingBox())!;
  const checkboxes = selection.getByRole('checkbox');
  for (const checkbox of (await checkboxes.all()).slice(1)) {
    await page.keyboard.press('Tab');
    await expect(checkbox).toBeFocused();
    const { visible, focus } = await checkbox.evaluate((input) => {
      const { x, y, width, height } = input.getBoundingClientRect();
      const mark = getComputedStyle(input.nextElementSibling!);
      return {
        visible: document.elementFromPoint(x + width / 2, y + height / 2) === input,
        focus: mark.outlineStyle,
      };
    });
    expect(visible).toBe(true);
    expect(focus).toBe('solid');
    expect((await checkbox.boundingBox())!.x).toBeCloseTo(firstPosition.x);
  }
  await expect
    .poll(() => selection.locator('.bulk-selection-group').evaluate((list) => list.scrollTop))
    .toBeGreaterThan(0);
  expect((await selectAll.boundingBox())!.y).toBeCloseTo(firstPosition.y);
  await page.keyboard.press('Shift+Tab');
  const previousCheckbox = checkboxes.nth(7);
  await expect(previousCheckbox).toBeFocused();
  await expect(previousCheckbox).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Tab');
  await page.emulateMedia({ forcedColors: 'active' });
  const focusedCheckbox = checkboxes.last();
  await expect(focusedCheckbox).toBeFocused();
  await expect(focusedCheckbox).not.toHaveCSS('outline-style', 'none');
  expect(await focusedCheckbox.evaluate((input) => getComputedStyle(input.closest('label')!, '::after').content)).toBe(
    'none',
  );
  await page.emulateMedia({ forcedColors: 'none' });
  await selection.getByRole('button', { name: 'Delete', exact: true }).click();

  const confirmation = page.getByRole('dialog', { name: 'Delete 8 decks?' });
  const keep = confirmation.getByRole('button', { name: 'Keep', exact: true });
  const list = confirmation.getByRole('list');
  await expect(keep).toBeFocused();
  await expect(list).toHaveAttribute('tabindex', '0');
  await keep.press('Shift+Tab');
  await expect(list).toBeFocused();
  await list.press('End');
  await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await list.press('Tab');
  await expect(keep).toBeFocused();

  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const corners = await list.evaluate((element) => {
      const frame = getComputedStyle(element.closest('dialog')!);
      const radius = parseFloat(getComputedStyle(element).borderTopLeftRadius);
      return {
        radius,
        expected:
          parseFloat(frame.borderTopLeftRadius) - parseFloat(frame.paddingLeft) - parseFloat(frame.borderLeftWidth),
      };
    });
    expect(corners.radius).toBeGreaterThan(0);
    expect(corners.radius).toBeCloseTo(corners.expected);
  }
});

test('My decks keeps writes blocked until a failed refresh can be retried', async ({ page, pilot }) => {
  await seedActionDecks(page, pilot.origin);
  await page.getByRole('button', { name: 'More actions for Philippine geography' }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.route('**/api/v1/decks/bulk', (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.route('**/api/v1/decks', (route) => route.fulfill({ status: 503 }), { times: 1 });
  const pause = page.getByRole('dialog', { name: 'Pause deck?' });
  const submit = pause.getByRole('button', { name: 'Pause deck', exact: true });
  await submit.click();
  await expect(submit).toBeDisabled();
  await pause.getByRole('button', { name: 'Check Library', exact: true }).press('Enter');
  await expect(submit).toBeEnabled();
  await expect(pause.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  await submit.click();
  await expect(page.getByText('Paused “Philippine geography”.', { exact: true })).toBeVisible();
});

test('My decks recognizes a saved rename after the deck leaves the current search', async ({ page, pilot }) => {
  await seedActionDecks(page, pilot.origin);
  const search = page.getByRole('searchbox', { name: 'Search decks' });
  await search.fill('Philippine geography');
  await page.getByRole('button', { name: 'More actions for Philippine geography' }).click();
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.route(
    '**/api/v1/decks/*/rename',
    async (route) => {
      await expect(await route.fetch()).toBeOK();
      await route.abort();
    },
    { times: 1 },
  );
  const rename = page.getByRole('dialog', { name: 'Rename deck' });
  await rename.getByRole('textbox', { name: 'Name' }).fill(' Philippine landmarks\u00a0 ');
  await rename.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(rename.locator('output')).toHaveJSProperty(
    'textContent',
    'This deck is now named “Philippine landmarks\u00a0”.',
  );
  await expect(rename.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  await rename.getByRole('button', { name: 'Close rename confirmation', exact: true }).click();
  await expect(search).toBeFocused();
  await expect(page.getByText(/^No decks match “/)).toBeVisible();
});

test('My decks reconciles a lost bulk delete response when the retry is refused', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await keepDeckUndo(page);
  pilot.addSaveableSet();
  await seedActionDecks(page, pilot.origin);
  await expect(page.getByRole('button', { name: 'More actions for Philippine geography' })).toBeVisible();
  await page.goto('/sets/published-test-set');
  await page.getByRole('button', { name: 'Save to Library', exact: true }).click();
  await expect(page.getByRole('link', { name: /Open Library/ })).toBeVisible();
  await page.goto('/library');
  const selection = await openDeckSelection(page);
  await selection.getByRole('checkbox', { name: /Philippine geography/ }).check();
  await selection.getByRole('checkbox', { name: /Statistics basics/ }).check();
  await selection.getByRole('checkbox', { name: /Cell structure and transport/ }).check();
  await selection.getByRole('button', { name: 'Delete', exact: true }).click();

  const keys: (string | null)[] = [];
  let releaseFirstDeletion!: () => void;
  const firstDeletionHeld = new Promise<void>((resolve) => {
    releaseFirstDeletion = resolve;
  });
  await page.route('**/api/v1/decks/deletions', async (route) => {
    keys.push(await route.request().headerValue('Idempotency-Key'));
    if (keys.length === 1) {
      await firstDeletionHeld;
      expect((await route.fetch()).status()).toBe(200);
      await route.abort();
    } else {
      await route.fulfill({ status: 503, json: { reason: 'DELETION_UNAVAILABLE' } });
    }
  });
  const confirmation = page.getByRole('dialog', { name: 'Delete 3 decks?' });
  await expect(confirmation).toHaveAccessibleDescription(/You can restore these from Recently deleted for 24 hours\./);
  const submit = confirmation.getByRole('button', { name: 'Delete', exact: true });
  await submit.click();
  try {
    await expect(confirmation.getByRole('button', { name: 'Deleting…', exact: true })).toBeDisabled();
    const keep = confirmation.getByRole('button', { name: 'Keep', exact: true });
    await expect(keep).toBeDisabled();
    await expect(keep).toHaveCSS('border-top-width', '1px');
    await expect(keep).toHaveCSS('border-top-style', 'solid');
  } finally {
    releaseFirstDeletion();
  }
  await expect(confirmation).toHaveCount(0);
  await expect(page.getByText('3 decks deleted.', { exact: true })).toBeVisible();
  expect(keys).toEqual([expect.any(String), keys[0]]);
  await expect(page.getByRole('button', { name: /^My decks/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Make private flashcards for a class or exam.', { exact: true })).toBeVisible();
  await page.reload();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeVisible();
  await page.route(
    '**/api/v1/decks/deletions/*/undo',
    async (route) => {
      expect((await route.fetch()).status()).toBe(200);
      await route.abort();
    },
    { times: 1 },
  );
  await page.route('**/api/v1/decks', (route) => route.fulfill({ status: 503, json: {} }), { times: 1 });
  await undo.click();
  await expect(page.getByText('3 decks restored.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'More actions for Philippine geography' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'More actions for Statistics basics' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'More actions for Cell structure and transport' })).toBeVisible();
});

test('bulk Undo reports the decks still restored when it retries a lost response', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedActionDecks(page, pilot.origin);
  const selection = await openDeckSelection(page);
  await selection.getByRole('checkbox', { name: /Philippine geography/ }).check();
  await selection.getByRole('checkbox', { name: /Statistics basics/ }).check();
  await selection.getByRole('button', { name: 'Delete', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Delete 2 decks?' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click();

  const { headerName, token, username } = await (await page.request.get('/api/v1/auth/csrf')).json();
  let waitForRestoreNotice = false;
  let releaseList!: () => void;
  const listMayRefresh = new Promise<void>((resolve) => {
    releaseList = resolve;
  });
  await page.route('**/api/v1/decks', async (route) => {
    if (waitForRestoreNotice) await listMayRefresh;
    await route.continue();
  });
  await page.route(
    '**/api/v1/decks/deletions/*/undo',
    async (route) => {
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      const { items } = await response.json();
      expect(items).toHaveLength(2);
      const removed = await page.request.post('/api/v1/decks/deletions', {
        headers: { [headerName]: token, 'X-Revue-Learner': username, 'Idempotency-Key': randomUUID() },
        data: {
          action: 'DELETE',
          decks: [items.find((deck: { title: string }) => deck.title === 'Statistics basics')],
        },
      });
      expect(removed.status()).toBe(200);
      waitForRestoreNotice = true;
      await route.abort();
    },
    { times: 1 },
  );
  const confirmation = page.getByText('Deck restored.', { exact: true });
  try {
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(confirmation).toBeVisible();
  } finally {
    releaseList();
  }
  const laterDelete = page.locator('.revue-toast').filter({ hasText: 'Statistics basics' });
  await expect(laterDelete.getByText('Deck deleted.', { exact: true })).toBeVisible();
  await expect(confirmation).toBeVisible();
  await expect(page.getByRole('button', { name: 'More actions for Philippine geography' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'More actions for Statistics basics' })).toHaveCount(0);
});

test('Recently deleted restores a deck after the eight-second Undo toast closes', async ({ page, pilot }, info) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Geology', 'What is a mineral?', 'A naturally occurring solid.');
  await page.goto('/library');
  const libraryActions = page.getByRole('button', { name: 'Library actions' });
  await expect(libraryActions).toBeVisible();
  await page.clock.install();
  await page.getByRole('button', { name: 'More actions for Geology' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  const deleteResponse = page.waitForResponse(
    (response) => response.url().endsWith('/api/v1/decks/deletions') && response.request().method() === 'POST',
  );
  await page.getByRole('dialog', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  const deadline = (await (await deleteResponse).json()).deletion.undoUntil;
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeVisible();
  const toast = page.locator('[data-toast-viewport]').filter({ hasText: 'Deck deleted.' });
  const dismiss = toast.getByRole('button', { name: 'Dismiss notification', exact: true });
  await expect
    .poll(async () => {
      const [actionBounds, dismissBounds] = await Promise.all([undo.boundingBox(), dismiss.boundingBox()]);
      if (!actionBounds || !dismissBounds) return Number.POSITIVE_INFINITY;
      const actionCenter = actionBounds.y + actionBounds.height / 2;
      const dismissCenter = dismissBounds.y + dismissBounds.height / 2;
      return Math.abs(actionCenter - dismissCenter);
    })
    .toBeLessThanOrEqual(1);
  for (const target of [undo, dismiss]) {
    await expect
      .poll(async () => {
        const bounds = await target.boundingBox();
        return bounds ? Math.min(bounds.width, bounds.height) : 0;
      })
      .toBeGreaterThanOrEqual(48);
  }
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 763 });
    await expect
      .poll(async () => {
        const [undoBounds, dismissBounds] = await Promise.all([undo.boundingBox(), dismiss.boundingBox()]);
        return undoBounds && dismissBounds ? dismissBounds.x - (undoBounds.x + undoBounds.width) : 0;
      })
      .toBeGreaterThanOrEqual(8);
  }
  await page.setViewportSize({ width: 390, height: 763 });
  const title = toast.getByText('Deck deleted.', { exact: true });
  const detail = toast.getByText('Geology', { exact: true });
  await expect
    .poll(async () => {
      const [titleBounds, detailBounds] = await Promise.all([title.boundingBox(), detail.boundingBox()]);
      return titleBounds && detailBounds ? detailBounds.y - (titleBounds.y + titleBounds.height) : Infinity;
    })
    .toBeLessThanOrEqual(4);
  await page.clock.fastForward(8_500);
  await expect(undo).toHaveCount(0);
  await libraryActions.focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Library', exact: true });
  await expect(sheet.getByRole('button', { name: 'Close Library actions' })).toBeFocused();
  await expect(sheet.getByRole('button', { name: 'Select decks' })).toHaveCount(0);
  await page.keyboard.press('Tab');
  const recovery = page.getByRole('link', { name: 'Recently deleted', exact: true });
  await expect(recovery).toBeFocused();
  await expect(recovery).toHaveAccessibleDescription('Restore within 24 hours');
  await page.keyboard.press('Escape');
  await expect(libraryActions).toBeFocused();
  await expect(recovery).toHaveCount(0);
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await libraryActions.press('Enter');
  await expect(recovery).toBeVisible();
  await recovery.press('Enter');

  await expect(page.getByRole('heading', { name: 'Recently deleted', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Geology', { exact: true })).toBeVisible();
  await expect(undo).toHaveCount(0);
  await expect(page.getByText('Deck · 1 card', { exact: true })).toBeVisible();
  const timer = page.locator('time');
  await expect(timer).toHaveAttribute('datetime', deadline);
  await expect(timer).toHaveText(/^(23|24) hours left$/);
  for (const [name, width, height] of [
    ['small-phone', 320, 568],
    ['compact-phone', 375, 667],
    ['phone', 390, 763],
    ['tablet', 768, 1024],
    ['desktop', 1440, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate((large) => {
      document.documentElement.style.fontSize = large ? '200%' : '';
    }, width === 320);
    const restore = page.getByRole('button', { name: 'Restore Geology', exact: true });
    await restore.scrollIntoViewIfNeeded();
    await expect(restore).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: info.outputPath(`recently-deleted-${name}.png`) });
  }
  await page.getByRole('button', { name: 'Restore Geology', exact: true }).click();
  await expect(page.getByText('Nothing to restore', { exact: true })).toBeVisible();
  await expect(page.getByText('Back in My decks.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open deck', exact: true }).click();
  await expect(page.getByText('What is a mineral?').first()).toBeVisible();
});

test('Recently deleted restores just the checked deck and card from their batches', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await registerDeckLearner(page, pilot.origin);
  const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
  const headers = { [csrf.headerName]: csrf.token };
  async function createDeck(title: string) {
    const response = await page.request.post('/api/v1/decks', { headers, data: { title } });
    expect(response.status()).toBe(201);
    return response.json() as Promise<{ id: string; title: string; archived: boolean }>;
  }
  const geology = await createDeck('Geology');
  const astronomy = await createDeck('Astronomy');
  const geography = await createDeck('Geography');
  const cardPath = `/api/v1/decks/${geography.id}/cards`;
  for (const question of ['What is a strait?', 'What is a peninsula?']) {
    const response = await page.request.post(cardPath, { headers, data: { question, answer: 'An example.' } });
    expect(response.status()).toBe(201);
  }
  const decksDeleted = await page.request.post('/api/v1/decks/deletions', {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: { decks: [geology, astronomy], action: 'DELETE' },
  });
  expect(decksDeleted.status()).toBe(200);
  const { items } = await (await page.request.get(cardPath)).json();
  const cardsDeleted = await page.request.post(`${cardPath}/deletions`, {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: { cards: items },
  });
  expect(cardsDeleted.status()).toBe(200);
  const deckDeadline = (await decksDeleted.json()).deletion.undoUntil;
  const cardDeadline = (await cardsDeleted.json()).deletion.undoUntil;

  await page.goto('/library/recently-deleted');
  await expect(page.locator('.workspace-chrome').getByRole('link', { name: 'Back to Library' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Back to Library' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Restore 2 decks', exact: true }).click();
  const deckChoice = page.getByRole('dialog', { name: 'Restore decks' });
  await expect(deckChoice.getByRole('button', { name: 'Restore selected', exact: true })).toBeDisabled();
  const geo = deckChoice.getByRole('checkbox', { name: 'Geology' });
  const astro = deckChoice.getByRole('checkbox', { name: 'Astronomy' });
  await expect(astro).not.toBeChecked();
  await geo.check();
  await deckChoice.getByRole('button', { name: 'Restore 1 deck' }).click();
  await expect(page.getByText('Deck restored.', { exact: true })).toBeVisible();
  await expect(deckChoice).toBeHidden();
  const remainingDeck = page.getByRole('listitem').filter({ hasText: 'Astronomy' });
  await expect(remainingDeck.locator('time')).toHaveAttribute('datetime', deckDeadline);
  let releaseRestore!: () => void;
  const restoreHeld = new Promise<void>((resolve) => {
    releaseRestore = resolve;
  });
  await page.route(
    '**/api/v1/decks/deletions/*/restore',
    async (route) => {
      await restoreHeld;
      await route.continue();
    },
    { times: 1 },
  );
  const restoreAstronomy = page.getByRole('button', { name: 'Restore Astronomy', exact: true });
  await restoreAstronomy.press('Enter');
  await expect(restoreAstronomy).toHaveText('Restoring…');
  await expect(restoreAstronomy).toBeFocused();
  await expect(restoreAstronomy).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('button', { name: 'Restore 2 cards from Geography', exact: true })).toHaveAttribute(
    'aria-busy',
    'false',
  );
  releaseRestore();
  const deckNotice = page.locator('[data-toast-viewport]').filter({ hasText: 'Deck restored.' });
  await expect(deckNotice.getByRole('button', { name: 'Open deck' })).toBeVisible();
  await expect(page.getByText('2 decks restored.', { exact: true })).toHaveCount(0);

  let lostCardReplies = 0;
  await page.route(
    '**/api/v1/decks/*/cards/deletions/*/restore',
    async (route) => {
      await expect(await route.fetch()).toBeOK();
      lostCardReplies += 1;
      await route.abort();
    },
    { times: 2 },
  );
  await page.getByRole('button', { name: 'Restore 2 cards from Geography', exact: true }).click();
  const cardChoice = page.getByRole('dialog', { name: 'Restore cards' });
  await expect(cardChoice).toContainText('2 cards from Geography · ');
  await cardChoice.getByRole('checkbox', { name: 'What is a strait?', exact: true }).check();
  await expect(
    await page.request.patch(`/api/v1/decks/${geography.id}`, { headers, data: { title: 'Philippine geography' } }),
  ).toBeOK();
  await cardChoice.getByRole('button', { name: 'Restore 1 card' }).click();
  await expect(page.getByText('Card restored.', { exact: true })).toBeVisible();
  await expect(page.getByText('Back in Geography.', { exact: true })).toHaveCount(0);
  expect(lostCardReplies).toBe(2);
  const remainingCard = page.getByRole('listitem').filter({ hasText: 'What is a peninsula?' });
  await expect(remainingCard.locator('time')).toHaveAttribute('datetime', cardDeadline);
  await expect(page.getByRole('button', { name: 'Restore What is a strait?', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Restore What is a peninsula?', exact: true }).click();
  await expect(page.getByText('Nothing to restore', { exact: true })).toBeVisible();
  await expect(page.getByText('Card restored.', { exact: true })).toBeVisible();
  await expect(page.getByText('2 cards restored.', { exact: true })).toHaveCount(0);
});

test('Recently deleted Select all affects the current page and counts selections across pages', async ({
  page,
  pilot,
}) => {
  await registerDeckLearner(page, pilot.origin);
  const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
  const headers = { [csrf.headerName]: csrf.token };
  const deck = await page.request.post('/api/v1/decks', { headers, data: { title: 'Paged recovery' } });
  expect(deck.status()).toBe(201);
  const { id } = await deck.json();
  const path = `/api/v1/decks/${id}`;
  const imported = await page.request.post(`${path}/import`, {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: {
      cards: Array.from({ length: 21 }, (_, index) => ({
        question: `Recovery card ${index + 1}?`,
        answer: 'Practice.',
      })),
    },
  });
  expect(imported.status()).toBe(201);
  const { items } = await (await page.request.get(`${path}/cards?limit=21`)).json();
  expect(items).toHaveLength(21);
  const deletion = await page.request.post(`${path}/cards/deletions`, {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: { cards: items },
  });
  expect(deletion.status()).toBe(200);
  const deadline = (await deletion.json()).deletion.undoUntil;

  await page.goto('/library/recently-deleted');
  await page.getByRole('button', { name: 'Restore 21 cards from Paged recovery', exact: true }).click();
  const firstPage = page.getByRole('checkbox', { name: 'Select all 20 cards on this page', exact: true });
  await firstPage.check();
  await expect(page.getByText('20 of 21 selected', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Batch items' }).getByRole('button', { name: 'Next' }).press('Enter');
  const lastPage = page.getByRole('checkbox', { name: 'Select all 1 card on this page', exact: true });
  await expect(lastPage).not.toBeChecked();
  await page.keyboard.press('Tab');
  await expect(lastPage).toBeFocused();
  await lastPage.check();
  await expect(page.getByText('21 of 21 selected', { exact: true })).toBeVisible();
  await lastPage.uncheck();
  await expect(page.getByText('20 of 21 selected', { exact: true })).toBeVisible();
  const remaining = await page
    .getByRole('group', { name: 'Cards to restore' })
    .getByRole('checkbox')
    .getAttribute('aria-label');
  let releaseRead!: () => void;
  const held = new Promise<void>((resolve) => {
    releaseRead = resolve;
  });
  await page.route('**/api/v1/decks/deletions', async (route) => {
    await held;
    await route.continue();
  });
  try {
    const refreshing = page.waitForRequest((request) => request.url().endsWith('/api/v1/decks/deletions'));
    await page.getByRole('button', { name: 'Restore 20 cards', exact: true }).press('Enter');
    await refreshing;
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
    await expect(lastPage).toBeDisabled();
    await expect(
      page.getByRole('navigation', { name: 'Batch items' }).getByRole('button', { name: 'Previous' }),
    ).toBeDisabled();
  } finally {
    releaseRead();
  }
  await expect(page.getByRole('button', { name: `Restore ${remaining}`, exact: true })).toBeVisible();
  await expect(page.locator('time')).toHaveAttribute('datetime', deadline);
  await expect(page.getByRole('heading', { name: 'Recently deleted', exact: true })).toBeFocused();
});

test('Recently deleted restores a batch from a phone dialog with one checkbox column', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  const deckId = await seedDeckCards(
    page,
    pilot.origin,
    'Spring and SQL',
    Array.from({ length: 12 }, (_, index) => ({
      question: `Card ${index + 1}: an order save and its inventory update must succeed or fail together. Where should the Spring transaction begin?`,
      answer: 'At the service method that owns both writes.',
    })),
  );
  const { headerName, token } = await (await page.request.get('/api/v1/auth/csrf')).json();
  const { items } = await (await page.request.get(`/api/v1/decks/${deckId}/cards?limit=12`)).json();
  const deletion = await page.request.post(`/api/v1/decks/${deckId}/cards/deletions`, {
    headers: { [headerName]: token, 'Idempotency-Key': randomUUID() },
    data: { cards: items },
  });
  expect(deletion.status()).toBe(200);

  await page.goto('/library/recently-deleted');
  const batch = page.getByRole('button', { name: 'Restore 12 cards from Spring and SQL', exact: true });
  const choice = page.getByRole('dialog', { name: 'Restore cards' });
  await batch.click();
  await page.keyboard.press('Escape');
  await expect(choice).toBeHidden();
  await expect(batch).toBeFocused();
  await batch.click();
  const selectAll = choice.getByRole('checkbox', { name: 'Select all 12 cards', exact: true });
  await selectAll.check();
  const checkboxColumn = (await selectAll.boundingBox())!.x;
  for (const checkbox of await choice.getByRole('group', { name: 'Cards to restore' }).getByRole('checkbox').all()) {
    expect((await checkbox.boundingBox())!.x).toBeCloseTo(checkboxColumn);
  }
  const restore = choice.getByRole('button', { name: 'Restore 12 cards', exact: true });
  await expect(restore).toBeInViewport({ ratio: 1 });
  const uncovered = await restore.evaluate((button) => {
    const { x, y, width, height } = button.getBoundingClientRect();
    return document.elementFromPoint(x + width / 2, y + height / 2) === button;
  });
  expect(uncovered).toBe(true);
  await restore.click();
  await expect(choice).toBeHidden();
  await expect(page.getByRole('button', { name: /12 cards from Spring and SQL$/ })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Recently deleted', exact: true })).toBeFocused();
});

test('Recently deleted partial deck restore updates the remaining Undo notice', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(new Date());
  await seedActionDecks(page, pilot.origin);
  const selection = await openDeckSelection(page);
  await selection.getByRole('checkbox', { name: /Philippine geography/ }).check();
  await selection.getByRole('checkbox', { name: /Statistics basics/ }).check();
  await selection.getByRole('button', { name: 'Delete', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Delete 2 decks?' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  const toast = page.locator('.revue-toast');
  await expect(toast.filter({ hasText: '2 decks deleted.' })).toContainText('Philippine geography and 1 more');

  await page.getByRole('button', { name: 'Library actions' }).click();
  await page.getByRole('link', { name: 'Recently deleted', exact: true }).click();
  await page.getByRole('button', { name: 'Restore 2 decks', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Philippine geography' }).check();
  let releaseRead!: () => void;
  const held = new Promise<void>((resolve) => {
    releaseRead = resolve;
  });
  await page.route('**/api/v1/decks', async (route) => {
    await held;
    await route.continue();
  });
  const remainingNotice = toast.filter({ hasText: /^Deck deleted\./ });
  try {
    await page.getByRole('button', { name: 'Restore 1 deck' }).click();
    await expect(page.getByRole('button', { name: 'Restore Statistics basics' })).toBeVisible();
    await page.getByRole('link', { name: 'Back to Library' }).click();
    await expect(remainingNotice).toBeVisible();
    await expect(remainingNotice).not.toContainText('Philippine geography');
    await remainingNotice.getByRole('button', { name: 'Undo', exact: true }).focus();
  } finally {
    releaseRead();
  }
  await expect(remainingNotice).toContainText('Statistics basics');
  const undo = remainingNotice.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeFocused();
  await undo.press('Enter');
  await expect(page.getByRole('link', { name: 'Open Statistics basics' }).filter({ visible: true })).toBeVisible();
  await expect(toast.getByText('Deck restored.', { exact: true })).toBeVisible();
  await expect(toast.getByText('2 decks restored.', { exact: true })).toHaveCount(0);
  const recovery = await page.request.get('/api/v1/decks/deletions');
  await expect(recovery).toBeOK();
  expect((await recovery.json()).decks).toEqual([]);
});

test('Recently deleted restores an individual card after the Undo toast is dismissed', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await registerDeckLearner(page, pilot.origin);
  const question = 'What is a mineral?';
  const answer = 'A naturally occurring solid.';
  await createDeckWithCard(page, 'Geology', question, answer);
  const deckUrl = page.url();
  const row = page.locator('[data-card-row]').filter({ hasText: question });
  await row.click();
  await page.getByRole('dialog', { name: question }).getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('region', { name: 'Delete card?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  const notice = page.locator('[data-toast-viewport]').filter({ hasText: 'Card deleted.' });
  await expect(notice.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  await notice.getByRole('button', { name: 'Dismiss notification', exact: true }).click();
  await expect(row).toHaveCount(0);

  await page.goto('/library');
  await page.getByRole('button', { name: 'Library actions' }).click();
  await page.getByRole('link', { name: 'Recently deleted', exact: true }).click();
  await expect(page.getByText('Card · Geology', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: `Restore ${question}`, exact: true }).click();
  await expect(page.getByText('Nothing to restore', { exact: true })).toBeVisible();

  await expect(page.getByText('Back in Geology.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open deck', exact: true }).click();
  await expect(page).toHaveURL(deckUrl);
  await row.click();
  await expect(page.getByRole('dialog', { name: question }).getByText(answer, { exact: true })).toBeVisible();
});

test('card Undo reports only the pending cards after a lost bulk delete response', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  const id = await seedDeckCards(page, pilot.origin, 'Geography', [
    { question: 'What is a strait?', answer: 'A narrow waterway.' },
    { question: 'What is a peninsula?', answer: 'Land surrounded by water on most sides.' },
  ]);
  await page.goto(`/library/decks/${id}`);
  await selectFromCardMenu(page);
  await page.getByRole('checkbox', { name: /Select all 2 cards/ }).check();
  const deleteCards = page.getByRole('button', { name: 'Delete 2 cards', exact: true });
  const [list, action] = await Promise.all([
    page.locator('.bulk-selection-group').boundingBox(),
    deleteCards.boundingBox(),
  ]);
  expect(action!.width, 'a lone button fills the phone sheet').toBeCloseTo(list!.width, 0);
  await deleteCards.click();
  await page.route(
    `**/api/v1/decks/${id}/cards/deletions`,
    async (route) => {
      await expect(await route.fetch()).toBeOK();
      const key = await route.request().headerValue('Idempotency-Key');
      const { cards } = route.request().postDataJSON();
      const restored = await page.request.post(`/api/v1/decks/${id}/cards/deletions/${key}/restore`, {
        headers: route.request().headers(),
        data: { ids: [cards[0].id] },
      });
      await expect(restored).toBeOK();
      await route.abort();
    },
    { times: 1 },
  );
  await page
    .getByRole('dialog', { name: 'Delete 2 cards?' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  await expect(page.getByText('Card deleted.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByText('Card restored.', { exact: true })).toBeVisible();
  await expect(page.locator('[data-card-row]')).toHaveCount(2);
});

test('a restored card returns to Deck cards when both Undo responses are lost', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await registerDeckLearner(page, pilot.origin);
  const question = 'What is a mineral?';
  await createDeckWithCard(page, 'Geology', question, 'A naturally occurring solid.');
  const row = page.locator('[data-card-row]').filter({ hasText: question });
  await row.click();
  await page.getByRole('dialog', { name: question }).getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('region', { name: 'Delete card?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(row).toHaveCount(0);

  let replies = 0;
  await page.route(
    '**/api/v1/decks/*/cards/deletions/*/undo',
    async (route) => {
      expect((await route.fetch()).status()).toBe(200);
      replies += 1;
      await route.abort();
    },
    { times: 2 },
  );
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByText('Card restored.', { exact: true })).toBeVisible();
  await expect(row).toBeVisible();
  expect(replies).toBe(2);
});

test('keyboard focus survives card and deck Undo', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await registerDeckLearner(page, pilot.origin);
  const question = 'What is a mineral?';
  await createDeckWithCard(page, 'Geology', question, 'A naturally occurring solid.');
  await page.locator('[data-card-row]').filter({ hasText: question }).click();
  await page.getByRole('dialog', { name: question }).getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('region', { name: 'Delete card?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await undo.press('Enter');
  const restored = page.locator('.revue-toast').filter({ hasText: 'Card restored.' });
  await expect(restored.getByRole('button', { name: 'Dismiss notification' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(restored).toHaveCount(0, BEFORE_MESSAGE_LEAVES);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();

  await page.goto('/library');
  await page.getByRole('button', { name: 'More actions for Geology' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('dialog', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await undo.press('Enter');
  await expect(page.getByText('Deck restored.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Geology' })).toBeFocused();
});

test('a failed card restore stays on screen until the learner opens Recently deleted', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await registerDeckLearner(page, pilot.origin);
  const question = 'What is a mineral?';
  await createDeckWithCard(page, 'Geology', question, 'A naturally occurring solid.');
  await page.clock.install();
  await page.locator('[data-card-row]').filter({ hasText: question }).click();
  await page.getByRole('dialog', { name: question }).getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('region', { name: 'Delete card?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await page.route('**/api/v1/decks/*/cards/deletions/*/undo', (route) => route.abort());
  await page.getByRole('button', { name: 'Undo', exact: true }).click();

  const failure = page.locator('.revue-toast').filter({ hasText: 'Couldn’t confirm the restore.' });
  await expect(failure).toBeVisible();
  await page.clock.runFor(60_000);
  await failure.getByRole('button', { name: 'Open', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Recently deleted', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: `Restore ${question}`, exact: true })).toBeVisible();
  await expect(failure).toHaveCount(0);
});

test('a failed deck restore stays on screen across pages until the learner opens Recently deleted', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Geology', 'What is a mineral?', 'A naturally occurring solid.');
  await page.goto('/library');
  await page.clock.install();
  await page.getByRole('button', { name: 'More actions for Geology' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('dialog', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await page.route('**/api/v1/decks/deletions/*/undo', (route) => route.fulfill({ status: 410 }));
  await page.getByRole('button', { name: 'Undo', exact: true }).click();

  const failure = page.locator('.revue-toast').filter({ hasText: 'The Undo window has ended.' });
  await expect(failure).toBeVisible();
  await page.clock.runFor(60_000);
  await page.getByRole('navigation', { name: 'Your workspace' }).getByRole('link', { name: 'Today' }).click();
  await expect(page).toHaveURL(/\/today$/);
  await failure.getByRole('button', { name: 'Open', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Recently deleted', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore Geology', exact: true })).toBeVisible();
  await expect(failure).toHaveCount(0);
});

test('Library refreshes when a partial restore reply is lost and its retry is expired', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await page.clock.setFixedTime(new Date());
  await registerDeckLearner(page, pilot.origin);
  const { headerName, token } = await (await page.request.get('/api/v1/auth/csrf')).json();
  const headers = { [headerName]: token };
  const decks = [];
  for (const title of ['Geology', 'Astronomy']) {
    const created = await page.request.post('/api/v1/decks', { headers, data: { title } });
    expect(created.status()).toBe(201);
    decks.push(await created.json());
  }
  const deleted = await page.request.post('/api/v1/decks/deletions', {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: { action: 'DELETE', decks },
  });
  await expect(deleted).toBeOK();
  await page.goto('/library');
  const geology = page.getByRole('link', { name: 'Open Geology' });
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  await expect(geology).toHaveCount(0);
  await page.getByRole('button', { name: 'Library actions' }).click();
  await page.getByRole('link', { name: 'Recently deleted', exact: true }).click();

  let replies = 0;
  await page.route(
    '**/api/v1/decks/deletions/*/restore',
    async (route) => {
      replies += 1;
      if (replies === 1) {
        expect((await route.fetch()).status()).toBe(200);
        await route.abort();
      } else {
        await route.fulfill({ status: 410 });
      }
    },
    { times: 2 },
  );
  await page.getByRole('button', { name: 'Restore 2 decks', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Geology' }).check();
  await page.getByRole('button', { name: 'Restore 1 deck' }).click();
  await expect(page.getByRole('dialog', { name: 'Restore decks' })).toBeHidden();
  await expect(page.getByText('Revue couldn’t confirm the restore. Check the list and try again.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore Astronomy', exact: true })).toBeVisible();
  expect(replies).toBe(2);
  await page.getByRole('link', { name: 'Back to Library', exact: true }).click();
  await expect(geology).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Astronomy' })).toHaveCount(0);
});

test('window focus refreshes Deck cards after a partial restore', async ({ page, pilot }) => {
  await page.clock.setFixedTime(new Date());
  const question = 'What is erosion?';
  const id = await seedDeckCards(page, pilot.origin, 'Geology', [{ question, answer: 'The movement of sediment.' }]);
  const { headerName, token } = await (await page.request.get('/api/v1/auth/csrf')).json();
  const headers = { [headerName]: token };
  const created = await page.request.post('/api/v1/decks', { headers, data: { title: 'Astronomy' } });
  expect(created.status()).toBe(201);
  const other = await created.json();
  const batch = randomUUID();
  await expect(
    await page.request.post('/api/v1/decks/deletions', {
      headers: { ...headers, 'Idempotency-Key': batch },
      data: { action: 'DELETE', decks: [{ id, title: 'Geology', archived: false }, other] },
    }),
  ).toBeOK();
  await page.goto('/library');
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  await page.evaluate((path) => {
    history.pushState(history.state, '', path);
    window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  }, `/library/decks/${id}`);
  await expect(page.getByRole('alert')).toHaveText('This deck isn’t in your Library.');

  await expect(
    await page.request.post(`/api/v1/decks/deletions/${batch}/restore`, { headers, data: { ids: [id] } }),
  ).toBeOK();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('[data-card-row]').filter({ hasText: question })).toBeVisible();
  const remaining = await page.request.get('/api/v1/decks/deletions');
  await expect(remaining).toBeOK();
  expect((await remaining.json()).decks).toMatchObject([{ requestId: batch, firstTitle: 'Astronomy', deckCount: 1 }]);
});

const nearExpiryDeck = {
  requestId: 'def959a4-7608-44c6-9a04-5a6f4a7c843e',
  firstTitle: 'Geology',
  deckCount: 1,
  cardCount: 1,
  undoUntil: '2026-12-03T00:00:10Z',
};

test('Recently deleted updates grouped restore deadlines using the server clock', async ({ page, pilot }) => {
  await registerDeckLearner(page, pilot.origin);
  let reads = 0;
  await page.route('**/api/v1/decks/deletions', (route) => {
    reads += 1;
    return route.fulfill({
      json: {
        serverTime: '2026-12-03T00:00:00Z',
        decks: [{ ...nearExpiryDeck, deckCount: 3, undoUntil: '2026-12-03T01:01:10Z' }],
        cards: [],
      },
    });
  });
  await page.clock.install({ time: new Date('2026-12-02T00:00:00Z') });
  await page.goto('/library/recently-deleted');
  const batch = page.getByRole('button', { name: 'Restore 3 decks', exact: true });
  await expect(batch).toHaveAttribute('aria-haspopup', 'dialog');
  await expect(page.getByText('1 hour left', { exact: true })).toBeVisible();
  await page.clock.fastForward(121_000);
  await expect(page.getByText('59 minutes left', { exact: true })).toBeVisible();
  await page.clock.fastForward(3_490_000);
  await expect(page.getByText('Less than a minute left', { exact: true })).toBeVisible();
  expect(reads).toBe(1);
  await page.route('**/api/v1/decks/deletions/*/items?page=0', (route) =>
    route.fulfill({ json: { items: [{ id: 'geology', name: 'Geology', cardCount: 1 }], hasNext: false } }),
  );
  await batch.click();
  const dialog = page.getByRole('dialog', { name: 'Restore decks' });
  await expect(dialog.getByRole('checkbox', { name: 'Geology', exact: true })).toBeVisible();
  await page.clock.fastForward(60_000);
  await expect(page.getByText('Nothing to restore', { exact: true })).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Recently deleted' })).toBeFocused();
});

test('Recently deleted rechecks a list response held past the recovery deadline', async ({ page, pilot }) => {
  await registerDeckLearner(page, pilot.origin);
  let start!: () => void;
  let release!: () => void;
  const firstRead = new Promise<void>((resolve) => {
    start = resolve;
  });
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let reads = 0;
  await page.route('**/api/v1/decks/deletions', async (route) => {
    reads += 1;
    if (reads > 1) {
      await route.fulfill({ json: { serverTime: '2026-12-03T00:00:11Z', decks: [], cards: [] } });
      return;
    }
    start();
    await held;
    await route.fulfill({
      json: {
        serverTime: '2026-12-03T00:00:00Z',
        decks: [nearExpiryDeck],
        cards: [],
      },
    });
  });
  await page.clock.install({ time: new Date('2026-12-02T00:00:00Z') });
  try {
    await page.goto('/library/recently-deleted', { waitUntil: 'commit' });
    await firstRead;
    await page.clock.fastForward(11_000);
    release();
    await expect(page.getByText('Nothing to restore', { exact: true })).toBeVisible();
    expect(reads).toBe(2);
  } finally {
    release();
  }
});

test('Recently deleted rechecks an uncertain deadline before hiding a valid restore', async ({ page, pilot }) => {
  await registerDeckLearner(page, pilot.origin);
  let start!: () => void;
  let release!: () => void;
  const firstRead = new Promise<void>((resolve) => {
    start = resolve;
  });
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let reads = 0;
  await page.route('**/api/v1/decks/deletions', async (route) => {
    reads += 1;
    const first = reads === 1;
    if (first) {
      start();
      await held;
    } else {
      await page.clock.fastForward(1_000);
    }
    await route.fulfill({
      json: {
        serverTime: first ? '2026-12-03T00:00:00Z' : '2026-12-03T00:00:06.500Z',
        decks: [nearExpiryDeck],
        cards: [],
      },
    });
  });
  await page.clock.install({ time: new Date('2026-12-02T00:00:00Z') });
  try {
    await page.goto('/library/recently-deleted', { waitUntil: 'commit' });
    await firstRead;
    await page.clock.fastForward(4_000);
    release();
    const restore = page.getByRole('button', { name: 'Restore Geology' });
    await expect(restore).toBeVisible();
    const rechecked = page.waitForResponse((response) => response.url().endsWith('/api/v1/decks/deletions'));
    await page.clock.fastForward(6_500);
    await rechecked;
    await expect.poll(() => reads).toBe(2);
    await page.clock.fastForward(3_000);
    await expect(restore).toBeVisible();
    await page.clock.fastForward(1_000);
    await expect(page.getByText('Nothing to restore', { exact: true })).toBeVisible();
    expect(reads).toBe(2);
  } finally {
    release();
  }
});

test('Recently deleted keeps valid rows in deadline order after two delayed reads', async ({ page, pilot }) => {
  await registerDeckLearner(page, pilot.origin);
  const responses = [
    { wait: 6_000, serverTime: '2026-12-03T00:00:06Z' },
    { wait: 3_000, serverTime: '2026-12-03T00:00:09Z' },
  ];
  const later = {
    ...nearExpiryDeck,
    requestId: randomUUID(),
    firstTitle: 'Chemistry',
    undoUntil: '2026-12-03T00:00:13Z',
  };
  let reads = 0;
  await page.route('**/api/v1/decks/deletions', async (route) => {
    const response = responses[reads++];
    if (!response) {
      await route.fulfill({ json: { serverTime: '2026-12-03T00:00:11Z', decks: [], cards: [] } });
      return;
    }
    await page.clock.fastForward(response.wait);
    await route.fulfill({ json: { serverTime: response.serverTime, decks: [nearExpiryDeck, later], cards: [] } });
  });
  await page.clock.install({ time: new Date('2026-12-02T00:00:00Z') });
  await page.goto('/library/recently-deleted');
  const buttons = page.getByRole('button', { name: /^Restore / });
  await expect(buttons.first()).toHaveAccessibleName('Restore Chemistry');
  await expect(buttons.last()).toHaveAccessibleName('Restore Geology');
  await page.clock.fastForward(1_500);
  await expect(page.getByRole('button', { name: 'Restore Geology' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Restore Chemistry' })).toBeVisible();
  await page.clock.fastForward(3_000);
  await expect(page.getByText('Nothing to restore', { exact: true })).toBeVisible();
  expect(reads).toBe(2);
});

for (const width of [390, 1440]) {
  test(`checking a lost card delete respects a restore from another tab at ${width}px`, async ({ page, pilot }) => {
    await page.setViewportSize({ width, height: width === 390 ? 763 : 900 });
    await registerDeckLearner(page, pilot.origin);
    const question = 'What is a mineral?';
    await createDeckWithCard(page, 'Geology', question, 'A naturally occurring solid.');
    const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
    let replies = 0;
    await page.route('**/api/v1/decks/*/cards/deletions', async (route) => {
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      if (replies === 0) {
        const { deletion } = await response.json();
        const restored = await page.request.post(`${route.request().url()}/${deletion.requestId}/undo`, {
          headers: { [csrf.headerName]: csrf.token },
        });
        expect(restored.status()).toBe(200);
      }
      replies += 1;
      await route.abort();
    });

    const row = page.locator('[data-card-row]').filter({ hasText: question });
    if (width === 390) {
      await row.click();
      await page.getByRole('dialog', { name: question }).getByRole('button', { name: 'Delete', exact: true }).click();
    } else {
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
    }
    const confirm = page.getByRole('region', { name: 'Delete card?' });
    await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect.poll(() => replies).toBe(2);
    await expect(confirm).toBeHidden();
    await expect(row).toHaveCount(1);
    expect(await page.getByText('Card deleted.', { exact: true }).count()).toBe(0);
  });
}

test('the wide Deck cards pane shows Undo after both delete responses are lost', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerDeckLearner(page, pilot.origin);
  const question = 'What is a mineral?';
  await createDeckWithCard(page, 'Geology', question, 'A naturally occurring solid.');
  let replies = 0;
  await page.route(
    '**/api/v1/decks/*/cards/deletions',
    async (route) => {
      expect((await route.fetch()).status()).toBe(200);
      replies += 1;
      await route.abort();
    },
    { times: 2 },
  );
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('region', { name: 'Delete card?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  const notice = page.locator('.revue-toast').filter({ hasText: 'Card deleted.' });
  await expect(notice.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  expect(replies).toBe(2);
});

test('reloading direct Deck Settings after a lost delete still offers Undo', async ({ page, pilot }, info) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await keepDeckUndo(page);
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Geology', 'What is a mineral?', 'A naturally occurring solid.');
  await page.reload();
  await deckNameButton(page).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  const deletion = page.getByRole('region', { name: 'Delete deck?' });
  await expect(deletion.getByRole('button', { name: 'Keep', exact: true })).toHaveAccessibleDescription(
    'You can restore this from Recently deleted for 24 hours.',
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

async function reloadAndReadRecoveryList(page: Page) {
  let committed = false;
  const onNavigation = (frame: Frame) => {
    if (frame === page.mainFrame()) committed = true;
  };
  page.on('framenavigated', onNavigation);
  try {
    const firstRead = page
      .waitForRequest(
        (request) => committed && new URL(request.url()).pathname === '/api/v1/decks' && request.method() === 'GET',
      )
      .then(async (request) => {
        const response = await request.response();
        if (!response) throw new Error('The first recovery list request did not receive a response');
        return response.json();
      });
    const [decks] = await Promise.all([firstRead, page.reload()]);
    return decks;
  } finally {
    page.off('framenavigated', onNavigation);
  }
}

test('a reload recovers Undo when the first read beats the delete commit', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await keepDeckUndo(page);
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Biology', 'What is a cell?', 'The basic unit of life.');
  await page.reload();
  await deckNameButton(page).click();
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
  try {
    const preCommitRead = await reloadAndReadRecoveryList(page);
    expect(preCommitRead.items).toMatchObject([{ title: 'Biology' }]);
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
  await expect(page.getByTitle('Deck settings')).toHaveCount(0);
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
  await deckNameButton(page).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();

  let submitted!: (request: { headers: Record<string, string>; body: unknown }) => void;
  const submission = new Promise<Parameters<typeof submitted>[0]>((resolve) => {
    submitted = resolve;
  });
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  // When the reload aborts a held first attempt, the old page's one retry can reach the server without passing this
  // route: 5 of 200 runs did on 2026-12-09. Failing the first attempt makes the held request the app's last.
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

  await page.getByRole('region', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  const { headers, body } = await submission;
  try {
    const initialRead = await reloadAndReadRecoveryList(page);
    expect(initialRead.undoableDeletions).toEqual([]);
    await expect(page.getByText('What is erosion?', { exact: true }).first()).toBeVisible();
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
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

test('a slow deck deletion shows Undo after the server confirms it', async ({ page, pilot }) => {
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Minerals', 'What is quartz?', 'A mineral.');
  await page.clock.install();
  await deckNameButton(page).click();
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
  await page.clock.fastForward(6_000);
  await expect(undo).toBeVisible();
  await undo.click();
  await expect(page.getByText('Deck restored.', { exact: true })).toBeVisible();
});

test('a failed lookup after reloading a review still recovers confirmed deck Undo', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await keepDeckUndo(page);
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Review rocks', 'What is granite?', 'An igneous rock.');
  await createDeckWithCard(page, 'Restore minerals', 'What is quartz?', 'A mineral.');
  await deckNameButton(page).click();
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

test('a failed deck Undo download keeps the current review answer and offers recovery', async ({
  page,
  browser,
  pilot,
}) => {
  const viewport = { width: 390, height: 763 };
  await page.setViewportSize(viewport);
  const now = Date.now();
  await keepDeckUndo(page, now);
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Review rocks', 'What is granite?', 'An igneous rock.');
  await createDeckWithCard(page, 'Restore minerals', 'What is quartz?', 'A mineral.');
  await deckNameButton(page).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  const confirmation = page.getByRole('region', { name: 'Delete deck?' });
  let markCommitted!: () => void;
  let releaseResponse!: () => void;
  const committed = new Promise<void>((resolve) => {
    markCommitted = resolve;
  });
  const responseReady = new Promise<void>((resolve) => {
    releaseResponse = resolve;
  });
  await page.route(
    '**/api/v1/decks',
    async (route) => {
      await committed;
      await route.fallback();
    },
    { times: 1 },
  );
  await page.route('**/api/v1/decks/deletions', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    markCommitted();
    await responseReady;
    await route.fulfill({ response });
  });
  try {
    const deckUrl = page.url();
    await confirmation.getByRole('button', { name: 'Delete', exact: true }).click();
    // Let Undo recovery see the committed deletion while the write response is still held.
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
    await expect(confirmation).toHaveCount(0);
    await expect(page).toHaveURL(deckUrl);
  } finally {
    markCommitted();
    releaseResponse();
  }
  await expect(page).toHaveURL(/\/library\?shelf=decks$/);
  await page.getByRole('link', { name: /Review rocks/ }).click();
  await page.getByRole('link', { name: 'Start review' }).click();
  await expect(page.getByRole('heading', { name: 'What is granite?' })).toBeVisible();

  const hintKey = 'revue.deck-undo-window';
  const hint = await page.evaluate((key) => sessionStorage.getItem(key), hintKey);
  if (hint === null) throw new Error('The deleted deck did not leave a recovery hint');
  const context = await browser.newContext({ viewport, storageState: await page.context().storageState() });
  try {
    const review = await context.newPage();
    await keepDeckUndo(review, now);
    await review.addInitScript(({ key, value }) => sessionStorage.setItem(key, value), { key: hintKey, value: hint });
    let failChunk!: () => void;
    const failure = new Promise<void>((resolve) => {
      failChunk = resolve;
    });
    const chunk = '**/assets/DeckUndoNotices-*.js';
    await review.route(chunk, async (route) => {
      await failure;
      await route.fulfill({ status: 404 });
    });
    const requested = review.waitForRequest(chunk);
    const draft = review.getByRole('textbox', { name: 'Your answer (optional)' });
    try {
      await review.goto(page.url(), { waitUntil: 'commit' });
      await requested;
      await review.getByText('Write an answer', { exact: false }).click();
      await draft.fill('An answer I want to keep.');
    } finally {
      failChunk();
    }
    const recovery = review
      .locator('.revue-toast')
      .filter({ hasText: 'Couldn’t load Undo.' })
      .getByRole('button', { name: 'Open', exact: true });
    await expect(recovery).toBeVisible();
    await expect(draft).toHaveValue('An answer I want to keep.');
    await recovery.click();
    await expect(review.getByRole('heading', { name: 'Recently deleted', exact: true })).toBeVisible();
    await expect(review.getByText('Restore minerals', { exact: true })).toBeVisible();
    await review.getByRole('button', { name: 'Restore Restore minerals', exact: true }).click();
    await expect(review.getByText('Deck restored.', { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('dismissing a checked expired deletion warning keeps it closed on another page', async ({ page, pilot }) => {
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Field notes', 'What is erosion?', 'The movement of sediment.');
  await page.clock.install();
  await deckNameButton(page).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  await page.route('**/api/v1/decks/deletions', (route) =>
    route.request().method() === 'POST' ? route.abort('failed') : route.continue(),
  );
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
  const recovery = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/v1/decks/deletions' && response.ok(),
  );
  await check.click();
  const list = await (await lookup).json();
  expect(list.items).toMatchObject([{ title: 'Field notes' }]);
  expect(list.undoableDeletions).toEqual([]);
  expect((await (await recovery).json()).decks).toEqual([]);
  await expect(check).toBeVisible();
  await dismiss.click();
  await page.getByRole('navigation', { name: 'Your workspace' }).getByRole('link', { name: 'Today' }).click();
  await expect(page.getByRole('heading', { name: 'Your review', exact: true })).toBeVisible();
  await expect(warning).toHaveCount(0);
});

test('Check again finds a committed deck deletion after the quick Undo window', async ({ page, pilot }) => {
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Field notes', 'What is erosion?', 'The movement of sediment.');
  await page.clock.install();
  await deckNameButton(page).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  let lostReplies = 0;
  let failRecoveryRead = true;
  await page.route('**/api/v1/decks/deletions', async (route) => {
    if (route.request().method() !== 'POST') {
      if (failRecoveryRead) return route.fulfill({ status: 503 });
      return route.continue();
    }
    expect((await route.fetch()).status()).toBe(200);
    lostReplies += 1;
    await route.abort();
  });
  await page.route('**/api/v1/decks', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), undoableDeletions: [] } });
  });
  await page.getByRole('region', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect.poll(() => lostReplies).toBe(2);
  await page.clock.fastForward(91_000);
  await page.goto('/today');
  const checkAgain = page.getByRole('button', { name: 'Check again', exact: true });
  const failedRead = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/v1/decks/deletions' && response.status() === 503,
  );
  await checkAgain.click();
  await failedRead;
  await expect(checkAgain).toBeVisible();
  await page
    .locator('.revue-toast')
    .filter({ hasText: 'Couldn’t confirm the deck deletion.' })
    .getByRole('button', { name: 'Dismiss notification' })
    .click();
  await page.goto('/library');
  failRecoveryRead = false;
  await checkAgain.click();
  await expect(page.getByText('Deck deletion confirmed.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0);
  await page.goto('/library/recently-deleted');
  await expect(page.getByRole('button', { name: 'Restore Field notes', exact: true })).toBeVisible();
});

test('a newer confirmed delete recovers after reload alongside an older expired warning', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await restartDeckUndoOnReload(page);
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Review notes', 'What is granite?', 'An igneous rock.');
  await createDeckWithCard(page, 'Restore notes', 'What is quartz?', 'A mineral.');
  await createDeckWithCard(page, 'Unconfirmed notes', 'What is sand?', 'Small grains.');
  await page.clock.install();

  await deckNameButton(page).click();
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
  await deckNameButton(page).click();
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

test('a live deck deletion can be undone from signed-in Help, including after a reload @student-journey', async ({
  page,
  pilot,
  context,
}) => {
  await page.setViewportSize({ width: 1366, height: 673 });
  await keepDeckUndo(page);
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Field notes', 'What is erosion?', 'The movement of sediment.');
  await deckNameButton(page).click();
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
  await keepDeckUndo(page);
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Pending notes', 'What is erosion?', 'The movement of sediment.');
  await deckNameButton(page).click();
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
  await keepDeckUndo(page);
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Retry notes', 'What is granite?', 'An igneous rock.');
  await deckNameButton(page).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('region', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Help', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
  await page.route('**/api/v1/me', (route) => route.fulfill({ status: 500 }), { times: 1 });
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
  await deckNameButton(page).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('region', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  const oldNotice = page.locator('.revue-toast').filter({ hasText: 'Older notes' });
  await oldNotice.getByRole('button', { name: 'Dismiss notification' }).click();
  await expect(oldNotice).toHaveCount(0, BEFORE_MESSAGE_LEAVES);
  await page.getByRole('navigation', { name: 'Your workspace' }).getByRole('link', { name: 'Today' }).click();
  await expect(page.getByRole('heading', { name: 'Your review' })).toBeVisible();
  await page.getByRole('link', { name: 'Help', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
  expect(await oldNotice.count()).toBe(0);

  await page.goto(newerDeck);
  await deckNameButton(page).click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('region', { name: 'Delete deck?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  const newNotice = page.locator('.revue-toast').filter({ hasText: 'Newer notes' });
  await expect(newNotice.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  expect(await oldNotice.count()).toBe(0);
});

test('deck Undo stays tappable after a long review question scrolls the header away in landscape', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await keepDeckUndo(page);
  await registerDeckLearner(page, pilot.origin);
  const question = Array<string>(75).fill('Earth').join('\n');
  await createDeckWithCard(page, 'Review notes', question, 'Earth science');
  await createDeckWithCard(page, 'Restore notes', 'What is sand?', 'Small grains.');
  await deckNameButton(page).click();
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
  await keepDeckUndo(page);
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Review this', 'What is granite?', 'An igneous rock.');
  await createDeckWithCard(page, 'Restore this', 'What is sand?', 'Small grains.');
  await deckNameButton(page).click();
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

    const selection = await openDeckSelection(page);
    await selection.getByRole('checkbox', { name: /Philippine geography/ }).check();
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
    // Deleting also makes the page read the deck list. If that read is refused first, the page fetches a new CSRF token,
    // sees that it belongs to the other learner and never sends the retry.
    await page.route('**/api/v1/decks', async (route) => {
      await denied;
      await route.continue();
    });
    await page
      .getByRole('dialog', { name: 'Delete 2 decks?' })
      .getByRole('button', { name: 'Delete', exact: true })
      .click();
    const refused = await denied;
    expect(originalRequestId).toBeTruthy();
    expect(await refused.request().headerValue('Idempotency-Key')).toBe(originalRequestId);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.getByText('2 decks deleted.').count()).toBe(0);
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

test.describe('My decks touch actions', () => {
  test.use({
    viewport: { width: 390, height: 763 },
    screen: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    hasTouch: true,
    isMobile: true,
  });

  for (const viewport of [
    { width: 320, height: 568 },
    { width: 390, height: 763 },
  ]) {
    test(`opens the menu without selecting text on a stationary long press at ${viewport.width}px and still follows a tap`, async ({
      page,
      context,
      pilot,
    }) => {
      await page.setViewportSize(viewport);
      await seedActionDecks(page, pilot.origin);
      const front = page.getByRole('link', { name: 'Open Philippine geography', exact: true });
      await expect(front).toBeVisible();
      const box = await front.getByRole('heading', { name: 'Philippine geography' }).boundingBox();
      if (!box) throw new Error('The front deck has no visible bounds.');
      const client = await context.newCDPSession(page);
      const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
      const menu = page.getByRole('dialog', { name: 'Philippine geography' });

      await page.clock.install();
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: point.x + 45, y: point.y }],
      });
      await page.clock.runFor(600);
      await client.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      await expect(menu).toBeHidden();
      await expect(front).toBeVisible();

      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
      await page.clock.runFor(600);
      const rename = menu.getByRole('button', { name: 'Rename', exact: true });
      await expect(rename).toBeVisible();
      await expect(menu).toHaveCSS('user-select', 'none');
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(rename).toBeVisible();
      await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('');
      await rename.tap();
      const renameDialog = page.getByRole('dialog', { name: 'Rename deck' });
      const name = renameDialog.getByRole('textbox', { name: 'Name' });
      await name.tap();
      await name.selectText();
      await expect
        .poll(() =>
          name.evaluate((input: HTMLInputElement) => input.value.slice(input.selectionStart!, input.selectionEnd!)),
        )
        .toBe('Philippine geography');
      await renameDialog.getByRole('button', { name: 'Cancel' }).tap();
      await menu.getByRole('button', { name: 'Close deck actions' }).tap();
      await front.tap();
      await expect(page).toHaveURL(/\/library\/decks\/\d+$/);
    });
  }
});

test('the Account daily allowance updates the deck pill and survives a reload', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await signup(page, pilot.signupUrl);
  const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
  const headers = { [csrf.headerName]: csrf.token };
  const created = await page.request.post('/api/v1/decks', { headers, data: { title: 'Daily practice' } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  const card = await page.request.post(`/api/v1/decks/${id}/cards`, {
    headers,
    data: { question: 'A new question', answer: 'A new answer' },
  });
  expect(card.status()).toBe(201);
  await page.goto(`/library/decks/${id}`);
  await expect(page.getByText('10 new cards left today', { exact: true })).toBeVisible();

  const ten = page.getByRole('radio', { name: '10 per day' });
  const twenty = page.getByRole('radio', { name: '20 per day' });
  await openAccount(page);
  await expect(ten).toBeChecked();
  await page.setViewportSize({ width: 375, height: 667 });
  let releaseSave!: () => void;
  const heldSave = new Promise<void>((resolve) => {
    releaseSave = resolve;
  });
  await page.route('**/api/v1/me/study-settings', async (route) => {
    await heldSave;
    await route.continue();
  });
  await ten.press('ArrowRight');
  await expect(twenty).toBeChecked();
  await expect(twenty).toBeFocused();
  expect(await page.getByText('Daily limit saved.').count()).toBe(0);
  releaseSave();
  await expect(page.getByText('Daily limit saved.')).toBeVisible();
  await expect(twenty).toBeFocused();
  await page.unroute('**/api/v1/me/study-settings');
  await page.getByRole('navigation', { name: 'Your workspace' }).getByRole('link', { name: 'Library' }).click();
  await page.getByRole('link', { name: 'Open Daily practice' }).click();
  await expect(page.getByText('20 new cards left today', { exact: true })).toBeVisible();

  await openAccount(page);
  await page.reload();
  await expect(twenty).toBeChecked();
  await page.getByText('10 per day').click();
  await expect(page.getByText('Daily limit saved.')).toBeVisible();
  await expect(ten).toBeChecked();

  await page.setViewportSize({ width: 320, height: 568 });
  await page.route('**/api/v1/me/study-settings', (route) => route.abort('failed'));
  await page.getByText('20 per day').click();
  const retry = page.getByRole('button', { name: 'Try again' });
  await expect(page.getByRole('alert')).toHaveText('Couldn’t confirm this change.');
  await expect(twenty).toBeChecked();
  const navigation = page.getByRole('navigation', { name: 'Your workspace' });
  const gapAboveNavigation = async () => {
    const [button, bar] = await Promise.all([retry.boundingBox(), navigation.boundingBox()]);
    return bar!.y - (button!.y + button!.height);
  };
  await expect.poll(gapAboveNavigation).toBeGreaterThanOrEqual(0);
  await page.unroute('**/api/v1/me/study-settings');
  await retry.press('Enter');
  await expect(retry).toHaveCount(0);
  await expect(twenty).toBeFocused();
});

test('a refreshed search preserves a draft after another tab changes the matching card', async ({
  page,
  pilot,
}, info) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await registerDeckLearner(page, pilot.origin);
  await page.goto('/library/decks/new');
  await page.getByLabel('Name', { exact: true }).fill('Draft protection');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await addCard(page, 'What is osmosis?', 'Water crossing a membrane');
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();
  const deckUrl = page.url();
  await page.goto(`${deckUrl}?q=osmosis`);
  await editCard(page, 'What is osmosis?');
  const answer = page.getByLabel('Answer', { exact: true });
  await answer.fill('Keep my unsaved correction');

  const otherTab = await page.context().newPage();
  try {
    await otherTab.goto(deckUrl);
    await editCard(otherTab, 'What is osmosis?');
    await otherTab.getByLabel('Question', { exact: true }).fill('A different question');
    await otherTab.getByRole('button', { name: 'Save card', exact: true }).click();
    await expect(otherTab.getByRole('dialog').getByText('Card saved.', { exact: true })).toBeVisible();

    const refreshed = page.waitForResponse((response) => response.url().endsWith('/cards?q=osmosis'));
    await page.bringToFront();
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    expect((await (await refreshed).json()).items).toEqual([]);
    await expect(answer).toHaveValue('Keep my unsaved correction');
    await expect(page.getByText(/^No cards match/)).toHaveCount(0);

    for (const viewport of [
      { width: 375, height: 667 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await expect(answer).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      await page.screenshot({ path: info.outputPath(`retained-draft-${viewport.width}.png`), fullPage: true });
    }
    const search = page.getByRole('searchbox', { name: 'Search cards' });
    await search.fill('Unmatched term');
    await expect(page.getByText('Finish editing to update results.', { exact: true })).toBeVisible();
    const discard = page.getByRole('dialog', { name: 'Discard your changes?' });
    await expect(discard).toBeHidden();
    await search.press('Enter');
    await expect(discard).toBeVisible();
    await expect(discard.getByRole('button', { name: 'Keep editing', exact: true })).toBeFocused();
    await page.getByRole('button', { name: 'Keep editing', exact: true }).click();
    await expect(answer).toHaveValue('Keep my unsaved correction');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
    await expect(answer).toHaveCount(0);
    await expect(page.getByText('No cards match “osmosis”.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Cards', exact: true })).toBeFocused();

    await otherTab.reload();
    await expect(otherTab.getByText('A different question', { exact: true })).toBeVisible();
    await otherTab.getByRole('button', { name: /^A different question/ }).click();
    await expect(otherTab.getByRole('dialog').getByText('Water crossing a membrane', { exact: true })).toBeVisible();
  } finally {
    await otherTab.close();
  }
});

test('a learner creates a private deck, starts its first review from the deck and keeps the progress @student-journey', async ({
  page,
  pilot,
  browser,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await signup(page, pilot.signupUrl);
  await page.getByRole('link', { name: 'Create a deck', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('Biology quiz');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'New card' });
  await expect(editor).toBeVisible();
  await expect(page.getByRole('heading', { name: 'New card', exact: true })).toBeFocused();
  const save = page.getByRole('button', { name: 'Save card', exact: true });
  const tabs = page.getByRole('navigation', { name: 'Your workspace' });
  await expect(save).toBeInViewport({ ratio: 1 });
  const saveBox = (await save.boundingBox())!;
  const closeBox = (await editor.getByRole('button', { name: 'Close new card editor', exact: true }).boundingBox())!;
  expect(closeBox.width).toBe(closeBox.height);
  expect(closeBox.height).toBeGreaterThanOrEqual(48);
  expect(saveBox.y).toBe(closeBox.y);
  await expect(page.getByLabel('Tip to remember', { exact: true })).toBeHidden();
  await page.getByText('Optional details', { exact: true }).click();
  await page.getByLabel('Tip to remember', { exact: true }).fill('Think of water crossing a membrane.');
  await page.getByText('Optional details', { exact: true }).click();
  await expect(page.getByLabel('Tip to remember', { exact: true })).toBeHidden();
  await expect(page.getByLabel('Source', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 360 });
  await expect(tabs).toHaveCSS('position', 'relative');
  await page.setViewportSize({ width: 375, height: 667 });

  await addCard(page, 'What is osmosis?', 'Water crossing a membrane');
  await expect(page.getByRole('status').filter({ hasText: 'Card added.' })).toBeInViewport();
  expect((await save.boundingBox())!.y + (await save.boundingBox())!.height).toBeLessThanOrEqual(
    (await tabs.boundingBox())!.y,
  );
  await addCard(page, 'What is diffusion?', 'Particles spreading out');
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Add cards', exact: true })).toBeFocused();
  await page.locator('[data-card-row]').filter({ hasText: 'What is osmosis?' }).click();
  const sheet = page.getByRole('dialog', { name: 'What is osmosis?' });
  await expect(sheet.getByText('Think of water crossing a membrane.', { exact: true })).toBeVisible();
  const sheetEdit = (await sheet.getByRole('button', { name: 'Edit card', exact: true }).boundingBox())!;
  expect(sheetEdit.y + sheetEdit.height).toBeLessThanOrEqual(667);
  await page.getByRole('button', { name: 'Edit card', exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByLabel('Tip to remember', { exact: true })).toHaveValue('Think of water crossing a membrane.');
  const editSave = (await save.boundingBox())!;
  expect(editSave.y + editSave.height).toBeLessThanOrEqual((await tabs.boundingBox())!.y);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Back to cards', exact: true }).click();
  const deckUrl = page.url();

  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'No cards due today', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Up next' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Open Library', exact: true }).click();
  await page.getByRole('link', { name: 'Open Biology quiz', exact: true }).click();
  await page.getByRole('link', { name: 'Start review', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'What is osmosis?', exact: true })).toBeFocused();
  await rateShownCard(page, 'Water crossing a membrane');
  await expect(page.getByRole('heading', { name: 'What is diffusion?', exact: true })).toBeFocused();
  await rateShownCard(page, 'Particles spreading out');
  await expect(page.getByRole('heading', { name: '2 cards reviewed', exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Back to Today', exact: true }).click();
  await page.reload();
  const celebration = page.getByRole('region', { name: 'Nice work today!' });
  await expect(celebration).toBeVisible();
  await expect(page.getByRole('list', { name: 'Recent study days' })).toContainText(', studied');
  await expect(celebration.locator('time')).toBeVisible();

  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await page.getByRole('heading', { name: 'Biology quiz', exact: true }).click();
  await expect(page).toHaveURL(deckUrl);
  await expect(page.getByText(/^Next review [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}$/)).toBeVisible();
  await openAddCard(page);
  await addCard(page, 'What is active transport?', 'Movement that requires energy');
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(celebration.getByText(/^Scheduled reviews complete/)).toBeVisible();
  await celebration.getByRole('link', { name: 'Open Library', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Library', exact: true })).toBeVisible();

  const otherLearner = await browser.newContext();
  const otherPage = await otherLearner.newPage();
  await signup(otherPage, pilot.signupUrl);
  await expect(otherPage.getByRole('heading', { name: 'No cards to review yet' })).toBeVisible();
  await otherPage.goto(deckUrl);
  await expect(otherPage.getByRole('alert')).toHaveText('This deck isn’t in your Library.');
  await expect(otherPage.getByText('What is osmosis?')).toHaveCount(0);
  await otherPage.getByRole('link', { name: 'Back to Library', exact: true }).click();
  await expect(otherPage).toHaveURL(/\/library$/);
  await expect(otherPage.getByRole('link', { name: 'Open Biology quiz', exact: true })).toHaveCount(0);
  await otherLearner.close();
});

test('the wide first-card step is centered and keeps the way back in view', async ({ page, pilot }, info) => {
  await page.setViewportSize({ width: 952, height: 1024 });
  await signup(page, pilot.signupUrl);
  await page.getByRole('link', { name: 'Create a deck', exact: true }).click();
  const name = page.getByLabel('Name', { exact: true });
  await name.fill('Desktop deck');
  const namingForm = page.locator('form').filter({ has: name });
  const [workspace, pageColumn, namingPanel, namingHeading] = await Promise.all([
    page.getByRole('main').boundingBox(),
    page.locator('.workspace-page').boundingBox(),
    namingForm.boundingBox(),
    page.getByRole('heading', { name: 'Create a deck', level: 1 }).boundingBox(),
  ]);
  expect(namingPanel!.x + namingPanel!.width / 2).toBeCloseTo(workspace!.x + workspace!.width / 2, 0);
  expect(namingHeading!.x).toBeCloseTo(pageColumn!.x, 0);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'New card', exact: true })).toBeFocused();
  await expect(page.getByRole('dialog', { name: 'New card' })).toHaveCount(0);
  const steps = page.getByRole('list', { name: 'Steps' });
  await expect(steps).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('main').getByRole('link', { name: 'Back to Library', exact: true })).toBeInViewport({
    ratio: 1,
  });
  const title = page.getByRole('heading', { name: 'Desktop deck', level: 1 });
  await expect(title).toBeInViewport({ ratio: 1 });
  const form = page.locator('form').filter({ has: page.getByRole('heading', { name: 'New card', exact: true }) });
  for (const width of [768, 952, 1440]) {
    await page.setViewportSize({ width, height: 1024 });
    const [main, gutter, editor, progress, heading] = await Promise.all([
      page.getByRole('main').boundingBox(),
      page.locator('.workspace-page').boundingBox(),
      form.boundingBox(),
      steps.boundingBox(),
      title.boundingBox(),
    ]);
    const editorCenter = editor!.x + editor!.width / 2;
    expect(editorCenter).toBeCloseTo(main!.x + main!.width / 2, 0);
    expect(progress!.x + progress!.width / 2).toBeCloseTo(editorCenter, 0);
    expect(heading!.x).toBeCloseTo(gutter!.x, 0);
    await page.screenshot({ path: info.outputPath(`first-card-${width}.png`), scale: 'css' });
  }
});

test('cards can be corrected and deleted by keyboard, and deleting a deck empties Today', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await registerDeckLearner(page, pilot.origin);
  await page.goto('/library/decks/new');
  await page.getByLabel('Name', { exact: true }).fill('Wrong handout');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'New card', exact: true })).toBeFocused();
  await addCard(page, 'First question', 'First answer');
  await addCard(page, 'Second question', 'Second answer');
  await addCard(page, 'Third question', 'Third answer');
  await addCard(page, 'Fourth question', 'Fourth answer');
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();

  await editCard(page, 'First question');
  await page.getByLabel('Answer', { exact: true }).fill('A corrected answer');
  await page.getByRole('button', { name: 'Save card', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('Card saved.', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /^First question/ }).click();
  await expect(page.getByRole('dialog').getByText('A corrected answer', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back to cards' }).click();

  const rows = page.locator('[data-card-row]');
  await expect(rows).toHaveText([/^First question/, /^Second question/, /^Third question/, /^Fourth question/]);
  const secondRow = rows.filter({ hasText: 'Second question' });
  await secondRow.focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Second question' });
  await expect(sheet.getByRole('heading', { name: 'Second question' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(secondRow).toBeFocused();
  await page.keyboard.press('Enter');
  await sheet.getByRole('button', { name: 'Back to cards', exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(secondRow).toBeFocused();
  await page.keyboard.press('Enter');
  const remove = sheet.getByRole('button', { name: 'Delete', exact: true });
  const confirm = page.getByRole('region', { name: 'Delete card?' });
  await remove.press('Enter');
  await expect(confirm.getByText('This removes the card and its study progress.')).toBeVisible();
  await expect(confirm.getByText('You can restore this from Recently deleted for 24 hours.')).toBeVisible();
  const keep = confirm.getByRole('button', { name: 'Keep', exact: true });
  const deleteCard = confirm.getByRole('button', { name: 'Delete', exact: true });
  const deleteFontSize = await deleteCard.evaluate((button) => getComputedStyle(button).fontSize);
  await expect(keep).toHaveCSS('font-size', deleteFontSize);
  const [keepBox, deleteBox] = await Promise.all([keep.boundingBox(), deleteCard.boundingBox()]);
  expect(keepBox!.width).toBeCloseTo(deleteBox!.width, 0);
  expect(keepBox!.height).toBeCloseTo(deleteBox!.height, 0);
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  await expect(remove).toBeFocused();
  await remove.press('Enter');
  await expect(keep).toBeFocused();
  await page.clock.install();
  await pauseClock(page);
  try {
    await page.keyboard.press('Escape');
    await expect(confirm).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(secondRow).toBeFocused();
    await page.clock.runFor(32);
    await expect(secondRow).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(sheet.getByRole('heading', { name: 'Second question' })).toBeFocused();

    await remove.press('Enter');
    await expect(confirm).toBeVisible();
    await keep.press('Enter');
    await expect(confirm).toBeHidden();
    await expect(secondRow).toHaveCount(1);
    await remove.press('Enter');
    await expect(confirm).toBeVisible();
    await page.clock.runFor(32);
    await expect(keep).toBeFocused();
  } finally {
    await page.clock.resume();
  }
  await page.keyboard.press('Tab');
  await expect(deleteCard).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Card deleted.', { exact: true })).toBeVisible();
  await expect(sheet).toBeHidden();
  const thirdRow = rows.filter({ hasText: 'Third question' });
  await expect(thirdRow).toBeFocused();
  await expect(secondRow).toHaveCount(0);
  await page.keyboard.press('Enter');
  const thirdCard = page.getByRole('dialog', { name: 'Third question' });
  await expect(thirdCard).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(thirdCard).toBeHidden();

  const fourthRow = rows.filter({ hasText: 'Fourth question' });
  await fourthRow.press('Enter');
  await page
    .getByRole('dialog', { name: 'Fourth question' })
    .getByRole('button', { name: 'Delete', exact: true })
    .press('Enter');
  await expect(keep).toBeFocused();
  await confirm.getByRole('button', { name: 'Delete', exact: true }).press('Enter');
  await expect(fourthRow).toHaveCount(0);
  await expect(thirdRow).toBeFocused();

  const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
  const otherDeck = await page.request.post('/api/v1/decks', {
    data: { title: 'Another deck' },
    headers: { [csrf.headerName]: csrf.token },
  });
  expect(otherDeck.status()).toBe(201);
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search decks' });
  await search.fill('Wrong handout');
  await page.getByRole('link', { name: 'Open Wrong handout', exact: true }).click();
  await deckNameButton(page).click();
  const deleteDeck = page.getByRole('button', { name: 'Delete deck', exact: true });
  await deleteDeck.click();
  const confirmation = page.getByRole('region', { name: 'Delete deck?' });
  const keepDeck = confirmation.getByRole('button', { name: 'Keep', exact: true });
  const confirmDelete = confirmation.getByRole('button', { name: 'Delete', exact: true });
  await expect(keepDeck).toBeFocused();
  await expect(confirmDelete).toHaveCSS(
    'font-size',
    await keepDeck.evaluate((button) => getComputedStyle(button).fontSize),
  );
  await keepDeck.press('Escape');
  await expect(confirmation).toHaveCount(0);
  await expect(deleteDeck).toBeFocused();
  await deleteDeck.click();
  await confirmDelete.click();
  await expect(page).toHaveURL(/\/library\?shelf=decks$/);
  await expect(page.getByText('Deck deleted.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  await expect(search).toHaveValue('Wrong handout');
  await expect(page.getByText('No decks match “Wrong handout”.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Create a deck', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clear deck search' }).click();
  const remainingDeck = page.getByRole('link', { name: 'Open Another deck', exact: true });
  await remainingDeck.click();
  await expect(page.getByRole('heading', { name: 'Another deck', level: 1 })).toBeVisible();
  await page.goBack();
  await expect(remainingDeck).toBeFocused();
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your deck is empty' })).toBeVisible();
  await expect(page.getByText('Another deck', { exact: true })).toBeVisible();
});

for (const change of ['removes the next card', 'appends a new card'] as const) {
  test(`phone Delete uses the refreshed card order after another tab ${change}`, async ({ page, pilot }) => {
    await page.setViewportSize({ width: 390, height: 763 });
    await registerDeckLearner(page, pilot.origin);
    const headers = await registrationHeaders(page.request);
    const deck = await page.request.post('/api/v1/decks', { headers, data: { title: 'Card order' } });
    expect(deck.status()).toBe(201);
    const { id } = await deck.json();
    const path = `/library/decks/${id}`;
    const cardsPath = `/api/v1/decks/${id}/cards`;
    for (const question of ['First question', 'Second question', 'Third question', 'Fourth question']) {
      const created = await page.request.post(cardsPath, { headers, data: { question, answer: 'An answer' } });
      expect(created.status()).toBe(201);
    }

    const removesNext = change === 'removes the next card';
    const target = removesNext ? 'Second question' : 'Fourth question';
    const next = removesNext ? 'Fourth question' : 'Fifth question';
    await page.clock.install();
    await page.goto(path);
    const rows = page.locator('[data-card-row]');
    await expect(rows).toHaveText([/^First question/, /^Second question/, /^Third question/, /^Fourth question/]);
    const targetRow = rows.filter({ hasText: target });
    await targetRow.press('Enter');
    await page
      .getByRole('dialog', { name: target })
      .getByRole('button', { name: 'Delete', exact: true })
      .press('Enter');
    const confirmation = page.getByRole('region', { name: 'Delete card?' });
    await expect(confirmation.getByRole('button', { name: 'Keep', exact: true })).toBeFocused();

    const other = await page.context().newPage();
    try {
      await other.goto(path);
      if (removesNext) {
        const { items } = await (await other.request.get(cardsPath)).json();
        const { id: cardId, contentVersion } = items[2];
        const deletion = await other.request.post(`${cardsPath}/bulk-delete`, {
          headers,
          data: { cards: [{ id: cardId, contentVersion }] },
        });
        await expect(deletion).toBeOK();
      } else {
        const created = await other.request.post(cardsPath, { headers, data: { question: next, answer: 'An answer' } });
        expect(created.status()).toBe(201);
      }
    } finally {
      await other.close();
    }
    await page.bringToFront();
    await page.clock.fastForward(31_000);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      Reflect.deleteProperty(document, 'visibilityState');
    });
    await expect(rows).toHaveText(
      removesNext
        ? [/^First question/, /^Second question/, /^Fourth question/]
        : [/^First question/, /^Second question/, /^Third question/, /^Fourth question/, /^Fifth question/],
    );

    await confirmation.getByRole('button', { name: 'Delete', exact: true }).press('Enter');
    await expect(targetRow).toHaveCount(0);
    await expect(rows.filter({ hasText: next })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: next }).getByRole('heading', { name: next })).toBeFocused();
  });
}

test('a failed card deletion keeps its confirmation, and Escape returns focus', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await registerDeckLearner(page, pilot.origin);
  await page.goto('/library/decks/new');
  await page.getByLabel('Name', { exact: true }).fill('Delete checks');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await addCard(page, 'Why does a plant bend toward a window?', 'It grows toward the light.');
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await page.locator('[data-card-row]').filter({ hasText: 'Why does a plant bend' }).click();
  const card = page.getByRole('dialog', { name: 'Why does a plant bend toward a window?' });
  const remove = card.getByRole('button', { name: 'Delete', exact: true });
  const confirmation = card.getByRole('region', { name: 'Delete card?' });
  let rejectDelete = () => {};
  const allowReply = new Promise<void>((resolve) => {
    rejectDelete = resolve;
  });
  let deleteRequests = 0;
  await page.route('**/cards/deletions', async (route) => {
    deleteRequests += 1;
    await allowReply;
    await route.fulfill({ status: 503, json: {} });
  });

  try {
    await remove.click();
    const keep = confirmation.getByRole('button', { name: 'Keep', exact: true });
    await expect(keep).toBeFocused();
    await expect(card.getByRole('button', { name: 'Edit card', exact: true })).toBeHidden();
    expect(deleteRequests).toBe(0);
    await confirmation.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(confirmation.getByRole('button', { name: 'Deleting…' })).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Escape');
    await expect(confirmation).toBeVisible();
    rejectDelete();
    await expect(confirmation.getByRole('alert')).toContainText('We couldn’t confirm the change.');
    await expect(keep).not.toHaveAttribute('aria-disabled', 'true');
    expect(await confirmation.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(
      await confirmation.evaluate((element) => element.clientWidth),
    );
    expect(deleteRequests).toBe(2);
    await keep.press('Escape');
    await expect(confirmation).toBeHidden();
    await expect(remove).toBeFocused();
    await expect(card.getByRole('button', { name: 'Edit card', exact: true })).toBeVisible();
    await expect(card.getByText('It grows toward the light.')).toBeVisible();
  } finally {
    rejectDelete();
  }
});

for (const status of [401, 405]) {
  test(`an unknown deletion with a ${status} check gives the selected-cards dialog a recovery action`, async ({
    page,
    pilot,
    context,
  }) => {
    await page.setViewportSize({ width: 390, height: 763 });
    await registerDeckLearner(page, pilot.origin);
    const id = await seedDeckCards(page, pilot.origin, 'Recovery', [
      { question: 'What does a root grow toward?', answer: 'Water' },
      { question: 'What does a leaf turn toward?', answer: 'The light' },
    ]);
    await page.goto(`/library/decks/${id}`);
    await selectFromCardMenu(page);
    await page.getByRole('checkbox', { name: /Select all 2 cards/ }).check();
    await page.getByRole('button', { name: 'Delete 2 cards', exact: true }).click();
    const confirmation = page.getByRole('dialog', { name: 'Delete 2 cards?' });
    await page.route('**/cards/deletions', (route) => route.fulfill({ status: 503 }));
    await page.route('**/cards/bulk-delete/check', async (route) => {
      if (status === 401) await context.clearCookies();
      await route.fulfill({ status });
    });
    await confirmation.getByRole('button', { name: 'Delete', exact: true }).click();
    if (status === 401) {
      await expect(page).toHaveURL(/\/sign-in\?/);
    } else {
      await expect(confirmation.getByRole('button', { name: 'Go to Today' })).toBeVisible();
      await expect(confirmation.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();
      await expect(confirmation.getByRole('button', { name: 'Check again' })).toHaveCount(0);
    }
  });
}

async function holdSessionChecks(page: Page) {
  let held: Promise<void> | null = null;
  let release = () => {};
  await page.route('**/api/v1/me', async (route) => {
    if (held) await held;
    await route.continue();
  });
  return {
    async start() {
      held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await moveClockPastSessionReuse(page);
      const check = page.waitForRequest('**/api/v1/me');
      await page.evaluate(() => {
        window.dispatchEvent(new Event('blur'));
        window.dispatchEvent(new Event('focus'));
      });
      await check;
    },
    finish() {
      held = null;
      release();
    },
  };
}

async function createDeckWithCard(page: Page, title: string, question: string, answer: string) {
  await page.goto('/library/decks/new');
  await page.getByLabel('Name', { exact: true }).fill(title);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await addCard(page, question, answer);
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();
}

test('a session check on a phone hides the delete confirmation, then brings back the card and the choice', async ({
  page,
  pilot,
}) => {
  // Use the same clock for the initial confirmation and the simulated return 30 seconds later.
  await page.clock.setFixedTime(new Date());
  await page.setViewportSize({ width: 375, height: 667 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Session checks', 'What does a leaf turn toward?', 'The light');
  const sessionChecks = await holdSessionChecks(page);
  const cardScreen = page.getByRole('dialog', { name: 'What does a leaf turn toward?' });
  const confirmation = page.getByRole('region', { name: 'Delete card?' });
  try {
    await page.locator('[data-card-row]').filter({ hasText: 'What does a leaf' }).click();
    const remove = cardScreen.getByRole('button', { name: 'Delete', exact: true });
    await remove.click();
    await expect(confirmation.getByRole('button', { name: 'Keep', exact: true })).toBeFocused();
    await sessionChecks.start();
    await expect(confirmation).toBeHidden();
    await expect(cardScreen).toBeHidden();
    sessionChecks.finish();
    await expect(confirmation.getByRole('button', { name: 'Keep', exact: true })).toBeFocused();
    await confirmation.getByRole('button', { name: 'Keep', exact: true }).click();
    await expect(remove).toBeFocused();
    await expect(cardScreen.getByText('The light', { exact: true })).toBeVisible();
    await cardScreen.getByRole('button', { name: 'Back to cards' }).click();
    await expect(page.locator('[data-card-row]').filter({ hasText: 'What does a leaf' })).toBeVisible();
  } finally {
    sessionChecks.finish();
  }
});

test('a session check beside the side pane hides the delete confirmation and the discard prompt until it ends', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Session checks', 'What does a root grow toward?', 'Water');
  const sessionChecks = await holdSessionChecks(page);
  const pane = page.getByRole('region', { name: 'Selected card' });
  const confirmation = page.getByRole('region', { name: 'Delete card?' });
  const prompt = page.getByRole('dialog', { name: 'Discard your changes?' });
  try {
    await page.locator('[data-card-row]').filter({ hasText: 'What does a root' }).click();
    const remove = pane.getByRole('button', { name: 'Delete', exact: true });
    await remove.click();
    await expect(confirmation.getByRole('button', { name: 'Keep', exact: true })).toBeFocused();
    await sessionChecks.start();
    await expect(confirmation).toBeHidden();
    sessionChecks.finish();
    await expect(confirmation.getByRole('button', { name: 'Keep', exact: true })).toBeFocused();
    await confirmation.getByRole('button', { name: 'Keep', exact: true }).click();
    await expect(remove).toBeFocused();

    await pane.getByRole('button', { name: 'Edit card', exact: true }).click();
    await page.getByLabel('Answer', { exact: true }).fill('Moist soil');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(prompt.getByRole('button', { name: 'Keep editing' })).toBeFocused();
    await sessionChecks.start();
    await expect(prompt).toBeHidden();
    sessionChecks.finish();
    await expect(prompt.getByRole('button', { name: 'Keep editing' })).toBeFocused();
    await prompt.getByRole('button', { name: 'Keep editing' }).click();
    await expect(page.getByLabel('Answer', { exact: true })).toHaveValue('Moist soil');
  } finally {
    sessionChecks.finish();
  }
});

test('the discard prompt stays on top of phone Deck settings after a session check and a turned phone', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Session checks', 'What does a root grow toward?', 'Water');
  await page.getByRole('link', { name: 'Back to Library', exact: true }).click();
  await page.getByRole('link', { name: 'Open Session checks', exact: true }).click();
  const sessionChecks = await holdSessionChecks(page);
  const settings = page.getByRole('dialog', { name: 'Deck settings' });
  const prompt = page.getByRole('dialog', { name: 'Discard your changes?' });
  const keepEditing = prompt.getByRole('button', { name: 'Keep editing' });
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  try {
    await deckNameButton(page).click();
    await name.fill('Botany finals');
    await settings.getByRole('button', { name: 'Close deck settings' }).click();
    await expect(keepEditing).toBeFocused();
    await sessionChecks.start();
    await expect(prompt).toBeHidden();
    sessionChecks.finish();
    await expect(keepEditing).toBeFocused();
    await page.goBack();
    await expect(keepEditing).toBeFocused();
    await keepEditing.click();
    await expect(prompt).toBeHidden();
    await expect(settings).toBeVisible();
    await expect(name).toHaveValue('Botany finals');
  } finally {
    sessionChecks.finish();
  }

  await page.setViewportSize({ width: 844, height: 390 });
  await expect(settings).toHaveCount(0);
  await page.getByRole('button', { name: 'Close deck settings' }).click();
  await expect(keepEditing).toBeFocused();
  await page.setViewportSize({ width: 390, height: 763 });
  await keepEditing.click();
  await expect(prompt).toBeHidden();
  await expect(settings).toBeVisible();
  await expect(name).toHaveValue('Botany finals');
});

for (const [width, height] of [
  [390, 763],
  [1133, 744],
]) {
  test(`keyboard focus stays on the pressed button through a failed deck save at ${width}px`, async ({
    page,
    pilot,
  }) => {
    await page.setViewportSize({ width, height });
    await seedActionDecks(page, pilot.origin);
    async function failsWithFocusKept(pressed: Locator, saving: string, whileSaving = async () => {}) {
      let sent = 0;
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route('**/api/v1/decks/**', async (route) => {
        if (route.request().method() === 'GET') return route.continue();
        sent++;
        await held;
        await route.fulfill({ status: 503, json: { reason: 'DELETION_UNAVAILABLE' } });
      });
      const button = (await pressed.elementHandle())!;
      await pressed.press('Enter');
      await expect(page.getByRole('button', { name: saving, exact: true })).toBeFocused();
      await page.keyboard.press('Enter');
      await whileSaving();
      release();
      await expect(page.getByRole('alert').filter({ visible: true })).toBeVisible();
      expect(await button.evaluate((element) => element === document.activeElement)).toBe(true);
      await expect(page.locator(':focus')).toBeInViewport({ ratio: 1 });
      expect(sent).toBe(1);
      await page.unroute('**/api/v1/decks/**');
    }

    await page.getByRole('button', { name: 'More actions for Philippine geography' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    const confirmation = page.getByRole('dialog', { name: 'Delete deck?' });
    await failsWithFocusKept(confirmation.getByRole('button', { name: 'Delete', exact: true }), 'Deleting…');
    await confirmation.getByRole('button', { name: 'Keep', exact: true }).press('Enter');
    await page.getByRole('button', { name: 'Close deck actions', exact: true }).press('Enter');

    await page.getByRole('link', { name: 'Open Philippine geography', exact: true }).click();
    await deckNameButton(page).click();
    await page.getByRole('button', { name: 'Delete deck', exact: true }).click();
    await failsWithFocusKept(page.getByRole('button', { name: 'Delete', exact: true }), 'Deleting…');
    await page.getByRole('button', { name: 'Keep', exact: true }).press('Enter');
    await expect(page.getByRole('button', { name: 'Delete deck', exact: true })).toBeFocused();

    const name = page.getByRole('textbox', { name: 'Name', exact: true });
    await name.fill('Philippine landmarks');
    await failsWithFocusKept(page.getByRole('button', { name: 'Save', exact: true }), 'Saving…', () =>
      expect(name).not.toBeEditable(),
    );
    await expect(name).toHaveValue('Philippine landmarks');
  });
}

test('keyboard focus stays in the side pane through a failed card save and delete', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 1133, height: 744 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Botany', 'What does a root grow toward?', 'Water');
  const save = page.getByRole('button', { name: 'Save card', exact: true });
  await page.getByRole('button', { name: 'Add card', exact: true }).click();
  await save.press('Enter');
  await expect(save).toBeFocused();
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();

  async function holdRefusal(url: string) {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(url, async (route) => {
      if (route.request().method() === 'GET') return route.continue();
      await held;
      await route.fulfill({ status: 503, json: { reason: 'DELETION_UNAVAILABLE' } });
    });
    return release;
  }
  await page.getByRole('button', { name: 'Edit card', exact: true }).click();
  await page.getByText('Optional details', { exact: true }).click();
  const tip = page.getByRole('textbox', { name: 'Tip to remember' });
  await tip.fill('Roots drink');
  let release = await holdRefusal('**/api/v1/cards/*');
  await tip.press('Enter');
  await expect(page.getByRole('button', { name: 'Saving…', exact: true })).toBeVisible();
  await expect(tip).toBeFocused();
  await expect(tip).not.toBeEditable();
  release();
  await expect(page.getByRole('alert').filter({ visible: true })).toBeFocused();
  await expect(tip).toHaveValue('Roots drink');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();

  const pane = page.getByRole('region', { name: 'Selected card' });
  await pane.getByRole('button', { name: 'Delete', exact: true }).click();
  const confirm = page
    .getByRole('region', { name: 'Delete card?' })
    .getByRole('button', { name: 'Delete', exact: true });
  release = await holdRefusal('**/cards/deletions');
  await confirm.press('Enter');
  await expect(page.getByRole('button', { name: 'Deleting…', exact: true })).toBeFocused();
  release();
  await expect(page.getByRole('alert').filter({ visible: true })).toBeVisible();
  await expect(confirm).toBeFocused();
  await expect(confirm).toBeInViewport({ ratio: 1 });
});

test('keyboard focus stays in Deck settings when a turned phone moves them to the side pane', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Philippine geography', 'What does a root grow toward?', 'Water');
  await deckNameButton(page).click();
  const close = page.getByRole('button', { name: 'Close deck settings', exact: true });
  await expect(page.getByRole('switch', { name: 'Reviews' })).toBeVisible();
  await close.focus();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByRole('heading', { name: 'Deck settings', exact: true })).toBeFocused();
  await page.setViewportSize({ width: 390, height: 763 });
  await expect(close).toBeFocused();
});

test('a desktop delete confirmation cannot delete a newer card revision', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Botany', 'What does a root grow toward?', 'Water');
  const path = `/api/v1/decks/${new URL(page.url()).pathname.split('/').pop()}/cards`;
  const { items } = await (await page.request.get(path)).json();
  const originalCard = items[0];
  const pane = page.getByRole('region', { name: 'Selected card' });
  await pane.getByRole('button', { name: 'Delete', exact: true }).click();
  const confirmation = page.getByRole('region', { name: 'Delete card?' });
  await expect(confirmation.getByRole('button', { name: 'Keep', exact: true })).toBeFocused();

  const { headerName, token } = await (await page.request.get('/api/v1/auth/csrf')).json();
  const edited = await page.request.patch(`/api/v1/cards/${originalCard.id}`, {
    headers: { [headerName]: token, 'X-Content-Version': String(originalCard.contentVersion) },
    data: { question: originalCard.question, answer: 'Moist soil' },
  });
  await expect(edited).toBeOK();
  await confirmation.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(confirmation.getByRole('alert')).toContainText('This card changed in another tab.');
  expect((await (await page.request.get(path)).json()).items).toMatchObject([
    { id: originalCard.id, answer: 'Moist soil', contentVersion: originalCard.contentVersion + 1 },
  ]);
  await confirmation.getByRole('button', { name: 'Keep', exact: true }).click();
  await expect(pane.getByText('Moist soil', { exact: true })).toBeVisible();
});

test('deck settings protect a name and a delete confirmation from a newer rename', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Botany', 'What does a root grow toward?', 'Water');
  const id = new URL(page.url()).pathname.split('/').pop();
  const settings = deckNameButton(page);
  const { headerName, token } = await (await page.request.get('/api/v1/auth/csrf')).json();
  async function rename(title: string) {
    await expect(
      await page.request.patch(`/api/v1/decks/${id}`, { headers: { [headerName]: token }, data: { title } }),
    ).toBeOK();
  }

  await settings.click();
  const name = page.getByRole('textbox', { name: 'Name' });
  await name.fill('My draft name');
  await rename('Biology');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert')).toContainText('The deck changed in another tab.');
  await expect(name).toHaveValue('My draft name');

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Biology', level: 1 })).toBeVisible();
  await settings.click();
  await page.getByRole('region', { name: 'Delete deck', exact: true }).getByRole('button', { name: 'Delete' }).click();
  const confirmation = page.getByRole('region', { name: 'Delete deck?' });
  await expect(confirmation.getByText('This removes the deck, its cards, and study progress.')).toBeVisible();
  await rename('Life science');
  await confirmation.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(confirmation.getByRole('alert')).toContainText('The deck changed in another tab.');
  const { items: decks } = await (await page.request.get('/api/v1/decks')).json();
  expect(decks).toMatchObject([{ id, title: 'Life science', cardCount: 1 }]);
});

test('wide empty deck settings sit beside the first-card actions', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 952, height: 1024 });
  await registerDeckLearner(page, pilot.origin);
  const response = await page.request.post('/api/v1/decks', {
    data: { title: 'Empty geography' },
    headers: await registrationHeaders(page.request, pilot.origin),
  });
  await expect(response).toBeOK();
  const { id } = await response.json();
  await page.goto(`/library/decks/${id}`);

  const add = page.getByRole('button', { name: 'Add card', exact: true });
  const helper = page.getByRole('link', { name: 'Make cards with your AI chat', exact: true });
  const settings = deckNameButton(page);
  await expect(add).toBeVisible();
  await expect(helper).toBeVisible();
  await settings.click();

  const pane = page.getByRole('region', { name: 'Deck settings', exact: true });
  await expect(pane.getByRole('textbox', { name: 'Name', exact: true })).toBeFocused();
  const [addBounds, helperBounds, paneBounds, deleteBounds] = await Promise.all([
    add.boundingBox(),
    helper.boundingBox(),
    pane.boundingBox(),
    pane.getByRole('button', { name: 'Delete deck', exact: true }).boundingBox(),
  ]);
  expect(addBounds!.x + addBounds!.width).toBeLessThan(paneBounds!.x);
  expect(helperBounds!.x + helperBounds!.width).toBeLessThan(paneBounds!.x);
  expect(deleteBounds!.x).toBeGreaterThan(paneBounds!.x);
  expect(deleteBounds!.x + deleteBounds!.width).toBeLessThan(paneBounds!.x + paneBounds!.width);
  expect(deleteBounds!.width).toBeGreaterThan(paneBounds!.width / 2);

  await pane.getByRole('button', { name: 'Close deck settings' }).click();
  await expect(settings).toBeFocused();
  await expect(pane).toHaveCount(0);
  const [closedAdd, closedHelper, main, gutter, title] = await Promise.all([
    add.boundingBox(),
    helper.boundingBox(),
    page.getByRole('main').boundingBox(),
    page.locator('.workspace-page').boundingBox(),
    page.getByRole('heading', { name: 'Empty geography', level: 1 }).boundingBox(),
  ]);
  expect(closedAdd!.y).toBeGreaterThan(closedHelper!.y + closedHelper!.height);
  expect(closedAdd!.width).toBeCloseTo(closedHelper!.width, 0);
  expect(closedAdd!.x).toBeCloseTo(closedHelper!.x, 0);
  expect(closedHelper!.x + closedHelper!.width / 2).toBeCloseTo(main!.x + main!.width / 2, 0);
  expect(title!.x).toBeCloseTo(gutter!.x, 0);
});

test('a long name on an empty deck keeps its pencil on screen and its first action in view on the smallest phone', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await registerDeckLearner(page, pilot.origin);
  const title = 'Pathophysiology and Clinical Correlation, 2nd sem';
  const response = await page.request.post('/api/v1/decks', {
    data: { title },
    headers: await registrationHeaders(page.request, pilot.origin),
  });
  await expect(response).toBeOK();
  const { id } = await response.json();
  await page.goto(`/library/decks/${id}`);

  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Make cards with your AI chat', exact: true })).toBeInViewport({
    ratio: 1,
  });
  await expect(deckNameButton(page).locator('svg')).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('a phone opens deck settings from the name with the cursor at its end, and Close returns to it', async ({
  page,
  pilot,
}) => {
  const title = 'Philippine geography and history exam reviewer set';
  const id = await seedDeckCards(page, pilot.origin, title, [
    { question: 'What is a strait?', answer: 'A narrow waterway.' },
  ]);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`/library/decks/${id}`);
  for (const name of ['Add cards', 'Search cards', 'Focus practice']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
  }
  await expect(page.getByRole('button', { name: 'More actions', exact: true })).toHaveCount(0);

  await deckNameButton(page).click();
  const settings = page.getByRole('dialog', { name: 'Deck settings' });
  const name = settings.getByRole('textbox', { name: 'Name', exact: true });
  await expect(name).toBeFocused();
  expect(await name.evaluate((field: HTMLInputElement) => field.selectionStart)).toBe(title.length);
  const hiddenEnd = () =>
    name.evaluate((field) => Math.round(field.scrollWidth - field.clientWidth - field.scrollLeft));
  await expect.poll(hiddenEnd, 'the end of a long name shows').toBeLessThanOrEqual(1);
  await settings.getByRole('button', { name: 'Close deck settings' }).click();
  await expect(deckNameButton(page)).toBeFocused();

  // The second opening has nothing left to load.
  await deckNameButton(page).click();
  await expect(name).toBeFocused();
});

test('fast typing in a loaded deck narrows the cards without asking the server, and Back shows every card', async ({
  page,
  pilot,
}) => {
  const id = await seedDeckCards(page, pilot.origin, 'Landforms', [
    { question: 'What is a strait?', answer: 'A narrow waterway.' },
    { question: 'What is a peninsula?', answer: 'Land surrounded by water on most sides.' },
    { question: 'What is a delta?', answer: 'Land at a river mouth.' },
  ]);
  await page.setViewportSize({ width: 390, height: 763 });
  await page.goto(`/library/decks/${id}`);
  const rows = page.locator('[data-card-row]');
  await expect(rows).toHaveCount(3);
  const searches: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === `/api/v1/decks/${id}/cards` && url.searchParams.has('q')) searches.push(request.url());
  });

  await page.getByRole('button', { name: 'Search cards', exact: true }).click();
  const field = page.getByRole('searchbox', { name: 'Search cards' });
  await field.pressSequentially('PENINSULA');
  await expect(field).toHaveValue('PENINSULA');
  await expect(page).toHaveURL((url) => url.searchParams.get('q') === 'PENINSULA');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('What is a peninsula?');

  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === `/library/decks/${id}` && !url.searchParams.has('q'));
  await expect(rows).toHaveCount(3);
  expect(searches).toEqual([]);
});

test('a card menu opened from a phone search selects the matching cards', async ({ page, pilot }) => {
  const id = await seedDeckCards(page, pilot.origin, 'Coastlines', [
    { question: 'What is a strait?', answer: 'A narrow waterway.' },
    { question: 'What is a peninsula?', answer: 'Land surrounded by water on most sides.' },
    { question: 'What is a delta?', answer: 'Land at a river mouth.' },
  ]);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`/library/decks/${id}`);
  const searchButton = page.getByRole('button', { name: 'Search cards', exact: true });
  await searchButton.click();
  const field = page.getByRole('searchbox', { name: 'Search cards' });
  await expect(field).toBeFocused();
  await field.fill('strait');
  const rows = page.locator('[data-card-row]');
  await expect(rows).toHaveCount(1);
  await selectFromCardMenu(page);
  const selection = page.getByRole('dialog', { name: 'Select cards', exact: true });
  await expect(selection.getByRole('checkbox', { name: /Select all 1 matching card/ })).toBeChecked();
  await expect(selection.getByRole('searchbox', { name: 'Search cards' })).toHaveValue('strait');
  await selection.getByRole('button', { name: 'Close selection', exact: true }).click();
  await expect(rows.first()).toBeFocused();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(searchButton).toBeFocused();
  await expect(rows).toHaveCount(3);
});

test('a held card lifts into its menu, returns to its row, and its checklist keeps one height while searching', async ({
  page,
  pilot,
}) => {
  const id = await seedTwentyCardDeck(page, pilot.origin, 'Philippine geography');
  await page.setViewportSize({ width: 390, height: 763 });
  await page.goto(`/library/decks/${id}`);
  const tip = page.locator('.card-hold-tip');
  await expect(tip).toBeVisible();
  const row = page.locator('[data-card-row]').nth(1);
  const question = (await row.textContent())!.trim();
  const finger = { pointerType: 'touch', isPrimary: true, button: 0, pointerId: 19 };
  await row.dispatchEvent('pointerdown', finger);
  const menu = page.getByRole('dialog', { name: 'Card actions' });
  const title = menu.getByText(question, { exact: true });
  await expect(title).toBeVisible();
  await row.dispatchEvent('pointerup', finger);
  await expect(page.locator('.card-in-flight')).toHaveCount(0);
  await expect(row, 'the card left its place').toHaveCSS('opacity', '0');

  await menu.getByRole('button', { name: 'Close card actions' }).click();
  await expect(row).toHaveCSS('opacity', '1');
  await expect(row).toBeFocused();
  await expect(page.locator('.card-in-flight')).toHaveCount(0);
  await expect(tip).toBeHidden();
  await expect.poll(async () => Math.round((await tip.boundingBox())?.height ?? 0)).toBe(0);

  await selectFromCardMenu(page, row);
  const sheet = page.getByRole('dialog', { name: 'Select cards' });
  const search = sheet.getByRole('searchbox', { name: 'Search cards' });
  await expect(search).toBeVisible();
  const height = async () => Math.round((await sheet.boundingBox())!.height);
  let before = 0;
  await expect
    .poll(async () => {
      const last = before;
      before = await height();
      return before === last;
    })
    .toBe(true);
  await search.fill('zzz');
  await expect(sheet.getByText('No cards match “zzz”.')).toBeVisible();
  await expect(sheet.getByText('1 more selected card is hidden by your search.')).toBeVisible();
  expect(await height()).toBe(before);
  const deleteCard = sheet.getByRole('button', { name: 'Delete 1 card', exact: true });
  await expect(deleteCard).toBeInViewport({ ratio: 1 });

  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.querySelector('.card-in-flight')) document.documentElement.dataset.sawFlight = '';
    }).observe(document.body, { childList: true });
  });
  await sheet.getByRole('button', { name: 'Close selection' }).click();
  await expect(row).toBeFocused();
  await expect(page.locator('html'), 'no title is left to fly back').not.toHaveAttribute('data-saw-flight');
});

test.describe('typing in Select cards on a phone', () => {
  test.use({ viewport: { width: 390, height: 763 }, hasTouch: true });

  test('the list takes the room of Delete until a choice closes the keyboard', async ({ page, pilot }) => {
    const id = await seedTwentyCardDeck(page, pilot.origin, 'Philippine geography');
    await page.goto(`/library/decks/${id}`);
    await selectFromCardMenu(page);
    const sheet = page.getByRole('dialog', { name: 'Select cards' });
    const deleteCards = sheet.getByRole('button', { name: /^Delete \d+ cards?$/ });
    const search = sheet.getByRole('searchbox', { name: 'Search cards' });
    await waitForSheetToSettle(sheet);
    await search.tap();
    await page.setViewportSize({ width: 390, height: 430 });
    await expect(sheet).toHaveAttribute('data-keyboard-open', '');
    await expect(deleteCards).toBeHidden();
    const second = sheet.getByRole('checkbox').nth(2);
    await second.click();
    await expect(second).toBeChecked();
    await expect(search).not.toBeFocused();
    await page.setViewportSize({ width: 390, height: 763 });
    await expect(deleteCards).toBeInViewport({ ratio: 1 });
  });
});

test('a deck toolbar that does not pin stays above the cards on short screens', async ({ page, pilot }) => {
  const id = await seedDeckCards(page, pilot.origin, 'Short screens', [
    { question: 'What is a fjord?', answer: 'A narrow inlet between cliffs.' },
  ]);
  await page.route(
    (url) => url.pathname === `/api/v1/decks/${id}/cards`,
    async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      await route.fulfill({
        response,
        json: { ...data, progress: { ...data.progress, dueCards: 1 }, dueCardIds: [data.items[0].id] },
      });
    },
  );
  for (const [width, height] of [
    [640, 360],
    [667, 375],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(`/library/decks/${id}`);
    const dueGroup = page.getByRole('heading', { name: 'Due now · 1', exact: true });
    await expect(dueGroup).toBeVisible();
    const [toolbar, list] = await Promise.all([
      page.getByRole('link', { name: 'Review 1 due', exact: true }).boundingBox(),
      dueGroup.boundingBox(),
    ]);
    expect(toolbar!.y + toolbar!.height, `toolbar at ${width}x${height}`).toBeLessThanOrEqual(list!.y);
  }
});

for (const [label, width, height, scale] of [
  ['phone', 360, 800, 100],
  ['tablet', 768, 1024, 100],
  ['desktop', 1440, 900, 100],
  ['enlarged', 320, 568, 200],
] as const) {
  test(`deck screens fit at ${width}x${height} with ${scale}% text`, async ({ page, pilot }) => {
    const deckTitle = 'Araling Panlipunan: Kasaysayan ng Pilipinas';
    const deckId = await seedDeckCards(page, pilot.origin, deckTitle, [
      {
        question:
          'Ipaliwanag kung bakit mahalaga ang Kongreso ng Malolos sa kasaysayan ng Pilipinas at kung ano ang nagawa nito.',
        answer:
          'Binuo nito ang unang konstitusyon ng republika.\nItinatag nito ang Unang Republika ng Pilipinas noong 1899.',
      },
    ]);
    const wide = label === 'tablet' || label === 'desktop';
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: scale === 200 ? 'reduce' : 'no-preference' });
    for (const [screen, url] of [
      ['deck', `/library/decks/${deckId}`],
      ['library', '/library'],
      ['new-deck', '/library/decks/new'],
    ] as const) {
      await page.goto(url);
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size}%`;
      }, scale);
      await page.evaluate(() => document.fonts.ready);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      if (screen === 'deck') {
        if (wide) await page.getByRole('button', { name: 'Select cards', exact: true }).click();
        else await selectFromCardMenu(page);
        const selection = page.getByRole('dialog', { name: 'Select cards', exact: true });
        const close = selection.getByRole('button', { name: 'Close selection', exact: true });
        const [target, title] = await Promise.all([close.boundingBox(), selection.getByRole('heading').boundingBox()]);
        expect(target!.width).toBeCloseTo(48, 1);
        expect(target!.height).toBeCloseTo(48, 1);
        expect(target!.x).toBeGreaterThanOrEqual(title!.x + title!.width);
        await expect(close).toBeInViewport({ ratio: 1 });
        await close.click({ position: { x: 24, y: 3 } });
        await expect(selection).toBeHidden();
        if (!wide) await expect(page.locator('[data-card-row]').first()).toBeFocused();
        if (label === 'phone') {
          const help = (await page.getByRole('link', { name: 'Help', exact: true }).boundingBox())!;
          const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
          expect(title.y - help.y - help.height).toBeCloseTo(16);
          await page.getByRole('button', { name: 'Add cards', exact: true }).press('Enter');
          const menu = page.getByRole('dialog', { name: 'Add cards', exact: true });
          await expect(menu.getByRole('button', { name: 'Close add cards', exact: true })).toBeFocused();
          await page.keyboard.press('Tab');
          await expect(menu.getByRole('button', { name: 'Add card', exact: true })).toBeFocused();
          await page.keyboard.press('Tab');
          await expect(menu.getByRole('link', { name: 'Make cards with your AI chat', exact: true })).toBeFocused();
          await page.keyboard.press('Tab');
          await expect(menu.getByRole('link', { name: 'Paste cards', exact: true })).toBeFocused();
          await page.keyboard.press('Enter');
          await expect(page.getByRole('heading', { name: 'Paste cards', level: 1 })).toBeFocused();
          await page.getByRole('link', { name: deckTitle, exact: true }).press('Enter');
          await expect(page.getByRole('heading', { name: deckTitle, level: 1 })).toBeVisible();
        }
        if (wide) {
          const [search, list, add, selected] = await Promise.all([
            page.getByRole('searchbox', { name: 'Search cards' }).boundingBox(),
            page.getByRole('list', { name: 'Cards' }).boundingBox(),
            page.getByRole('button', { name: 'Add card', exact: true }).boundingBox(),
            page.getByRole('region', { name: 'Selected card' }).boundingBox(),
          ]);
          expect(search!.x + search!.width).toBeLessThanOrEqual(list!.x + list!.width + 1);
          expect(add!.x).toBeGreaterThan(list!.x + list!.width);
          expect(add!.y + add!.height).toBeLessThan(selected!.y);
          const [searchForm, select] = await Promise.all([
            page.getByRole('search', { name: 'Search this deck' }).boundingBox(),
            page.getByRole('button', { name: 'Select cards', exact: true }).boundingBox(),
          ]);
          expect(select!.y + select!.height / 2).toBeCloseTo(searchForm!.y + searchForm!.height / 2, 0);
          expect(select!.x).toBeGreaterThan(searchForm!.x + searchForm!.width);
          await page.getByRole('link', { name: 'Paste cards', exact: true }).press('Enter');
          await expect(page.getByRole('heading', { name: 'Paste cards', level: 1 })).toBeFocused();
          await page.getByRole('link', { name: deckTitle, exact: true }).press('Enter');
          await expect(page.getByRole('heading', { name: deckTitle, level: 1 })).toBeVisible();
        }
        await openAddCard(page);
        for (const name of ['Save card', 'Close new card editor']) {
          const action = page.getByRole('button', { name, exact: true });
          await expect(action).toBeInViewport({ ratio: 1 });
          const box = await action.boundingBox();
          expect(box!.height, `${name} height at ${label}`).toBeGreaterThanOrEqual(48);
        }
        if (wide) {
          const editorHeader = page.locator('[data-card-form-bar]');
          await expect(editorHeader).toHaveCSS('border-top-right-radius', '0px');
          await expect(editorHeader.locator('..')).toHaveCSS('overflow', 'clip');
          await page.getByText('Optional details', { exact: true }).click();
          const explanation = page.getByRole('textbox', { name: 'Explanation', exact: true });
          await explanation.fill('Example.\n'.repeat(35));
          await page.getByRole('textbox', { name: 'Tip to remember', exact: true }).scrollIntoViewIfNeeded();
          await expect(page.getByRole('button', { name: 'Save card', exact: true })).toBeInViewport({ ratio: 1 });
          await explanation.fill('');
        }
        await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();
        const row = page.locator('[data-card-row]').first();
        await row.click();
        const phone = width < 640;
        for (const name of ['Edit card', 'Delete']) {
          const box = await page.getByRole('button', { name, exact: true }).boundingBox();
          expect(box!.height, `${name} height at ${label}`).toBeGreaterThanOrEqual(48);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        if (phone) {
          const remove = page.getByRole('button', { name: 'Delete', exact: true });
          const edit = page.getByRole('button', { name: 'Edit card', exact: true });
          const [editBox, deleteBox] = await Promise.all([edit.boundingBox(), remove.boundingBox()]);
          if (label === 'phone') {
            expect(deleteBox!.y).toBe(editBox!.y);
            expect(editBox!.x - deleteBox!.x - deleteBox!.width).toBeGreaterThanOrEqual(12);
          }
          await remove.press('Enter');
          await expect(
            page.getByRole('region', { name: 'Delete card?' }).getByRole('button', { name: 'Keep', exact: true }),
          ).toBeFocused();
          await page.keyboard.press('Escape');
          await expect(remove).toBeFocused();
        } else {
          const answer = page.getByText(/Binuo nito ang unang konstitusyon/);
          const remove = page.getByRole('button', { name: 'Delete', exact: true });
          const answerBox = (await answer.boundingBox())!;
          expect((await remove.boundingBox())!.y).toBeGreaterThanOrEqual(answerBox.y + answerBox.height);
          await remove.focus();
          await remove.press('Enter');
          const confirmation = page.getByRole('region', { name: 'Delete card?' });
          await expect(confirmation.getByRole('button', { name: 'Keep', exact: true })).toBeFocused();
          await expect(page.getByRole('button', { name: 'Edit card', exact: true })).toBeHidden();
          const visibleAnswer = (await answer.boundingBox())!;
          expect((await confirmation.boundingBox())!.y).toBeGreaterThanOrEqual(visibleAnswer.y + visibleAnswer.height);
          await page.keyboard.press('Escape');
          await expect(remove).toBeFocused();
        }
        if (await page.getByRole('dialog').count()) await page.keyboard.press('Escape');
        await deckNameButton(page).click();
        await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toBeFocused();
        await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
        for (const name of ['Delete deck', 'Reviews']) {
          const row = await page
            .getByRole(name === 'Reviews' ? 'switch' : 'button', { name, exact: true })
            .boundingBox();
          expect(row!.height, `${name} height at ${label}`).toBeGreaterThanOrEqual(48);
        }
        await page
          .getByRole(wide ? 'region' : 'dialog', { name: 'Deck settings' })
          .getByRole('button', { name: 'Close deck settings', exact: true })
          .click();
        await expect(deckNameButton(page)).toBeFocused();
      }
      if (screen === 'library' && width < 640) {
        const title = page.locator('[data-slot="front"] h3');
        await expect(title).toBeVisible();
        expect(await title.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
        const titleRunsUnderMore = await title.evaluate((element) => {
          const more = element.closest('article')!.querySelector('.deck-more-actions')!.getBoundingClientRect();
          const text = document.createRange();
          text.selectNodeContents(element);
          return [...text.getClientRects()].some(
            (line) =>
              line.right > more.left &&
              line.left < more.right &&
              line.bottom > more.top + 2 &&
              line.top < more.bottom - 2,
          );
        });
        expect(titleRunsUnderMore, `title under More at ${label}`).toBe(false);
        if (label === 'enlarged') {
          const more = page.getByRole('button', { name: `More actions for ${deckTitle}`, exact: true });
          await more.press('Enter');
          const closeMenu = page.getByRole('button', { name: 'Close deck actions', exact: true });
          await expect(closeMenu).toBeFocused();
          await expect(closeMenu).toHaveCSS('width', '48px');
          await page.keyboard.press('Escape');
          await expect(more).toBeFocused();
          const selection = await openDeckSelection(page);
          await expect(selection.getByRole('button', { name: 'Close deck selection' })).toHaveCSS('width', '48px');
          const count = selection.getByText('0 of 1 selected', { exact: true });
          expect(
            await count.evaluate((element) => {
              const text = document.createRange();
              text.selectNodeContents(element);
              return text.getClientRects().length;
            }),
          ).toBe(1);
          await page.keyboard.press('Escape');
          await expect(page.getByRole('button', { name: 'Library actions', exact: true })).toBeFocused();
        }
      }
      if (screen === 'new-deck') {
        const library = page.getByRole('link', { name: 'Back to Library', exact: true });
        const logo = page.getByRole('link', { name: 'Revue', exact: true });
        const help = page.getByRole('link', { name: 'Help', exact: true });
        await expect(help).toHaveAttribute('href', '/help');
        if (label === 'phone') {
          await expect(page.locator('.deck-title-form-actions')).toHaveCSS('backdrop-filter', /^blur\(/);
        }
        if (width < 640) {
          await expect(logo).toHaveCount(0);
          await expect(help.locator('svg')).toBeVisible();
          await expect(help.getByText('Help', { exact: true })).toBeHidden();
          expect((await help.boundingBox())!.y).toBeCloseTo((await library.boundingBox())!.y);
        } else {
          await expect(logo.locator('svg')).toBeVisible();
          await expect(help.getByText('Help', { exact: true })).toBeVisible();
          const [helpBox, logoBox] = [(await help.boundingBox())!, (await logo.boundingBox())!];
          expect(helpBox.y + helpBox.height / 2).toBeCloseTo(logoBox.y + logoBox.height / 2, 0);
        }
        if (label === 'tablet') {
          const name = (await page.getByLabel('Name', { exact: true }).boundingBox())!;
          const cards = (await page.getByLabel('Questions and answers', { exact: true }).boundingBox())!;
          expect(cards.x).toBeGreaterThan(name.x + name.width);
          const create = (await page.getByRole('button', { name: 'Create', exact: true }).boundingBox())!;
          expect(create.x + create.width).toBeCloseTo(cards.x + cards.width, 0);
          const current = page.getByRole('list', { name: 'Steps' }).locator('[aria-current="step"]');
          await page.getByLabel('Questions and answers', { exact: true }).focus();
          await expect(current).toHaveText('2Add cards');
          await page.getByLabel('Name', { exact: true }).focus();
          await expect(current).toHaveText('1Name it');
        }
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
  });
}

test('phone card fields fit the draft while writing and when reopening a card', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerDeckLearner(page, pilot.origin);
  await page.goto('/library/decks/new');
  await page.getByLabel('Name', { exact: true }).fill('Java memory');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  const question = 'Why does a generational collector collect young objects more often?';
  const answer = page.getByRole('textbox', { name: 'Answer', exact: true });
  const explanation = page.getByRole('textbox', { name: 'Explanation', exact: true });
  const longAnswer =
    'Most allocations become unreachable quickly, so the collector can reclaim young objects often. Objects that survive several collections are promoted to an older generation.';
  await page.getByLabel('Question', { exact: true }).fill(question);
  const emptyHeight = await answer.evaluate((field) => field.clientHeight);
  await answer.fill(longAnswer);
  expect(await answer.evaluate((field) => field.clientHeight)).toBeGreaterThan(emptyHeight);
  await page.getByText('Optional details', { exact: true }).click();
  await explanation.fill('One collection cycle.\n'.repeat(12));
  for (const field of [answer, explanation]) {
    expect(await field.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
  }
  await page.getByRole('button', { name: 'Save card', exact: true }).click();
  await expect(answer).toHaveValue('');
  await expect.poll(() => answer.evaluate((field) => field.clientHeight)).toBe(emptyHeight);
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();
  await editCard(page, question);
  await expect(answer).toHaveValue(longAnswer);
  await page.setViewportSize({ width: 320, height: 568 });
  await expect.poll(() => answer.evaluate((field) => field.scrollHeight - field.clientHeight)).toBeLessThanOrEqual(1);
});

test('a failed phone save shows the error below Save and preserves the long draft for retry', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerDeckLearner(page, pilot.origin);
  await page.goto('/library/decks/new');
  await page.getByLabel('Name', { exact: true }).fill('Save recovery');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await addCard(page, 'What is a heap?', 'Memory for allocated objects.');
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();
  await openAddCard(page);
  const question = page.getByLabel('Question', { exact: true });
  const answer = page.getByLabel('Answer', { exact: true });
  const save = page.getByRole('button', { name: 'Save card', exact: true });
  const alert = page.getByRole('alert').filter({ hasText: 'confirm the change' });
  const longAnswer = 'Young objects become unreachable before the next collection.\n\n'.repeat(3);
  await answer.fill(longAnswer);
  await save.click();
  await expect(question).toBeFocused();
  const questionLabel = page.locator('label').filter({ hasText: /^Question$/ });
  await expect(questionLabel).toBeInViewport({ ratio: 1 });
  await question.fill('Why collect young objects?');
  await page.route('**/api/v1/decks/*/cards', (route) =>
    route.request().method() === 'POST' ? route.fulfill({ status: 503, json: {} }) : route.continue(),
  );
  await save.click();
  await expect(alert).toBeInViewport({ ratio: 1 });
  await expect(alert).toBeFocused();
  await expect(answer).toHaveValue(longAnswer);
  await page.unroute('**/api/v1/decks/*/cards');
  await save.click();
  await expect(answer).toHaveValue('');
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();
  await editCard(page, 'Why collect young objects?');
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await question.fill('Why collect young objects more often?');
  await page.route('**/api/v1/cards/*', (route) => route.fulfill({ status: 503, json: {} }));
  await save.click();
  await expect(alert).toBeInViewport({ ratio: 1 });
  await expect(alert).toBeFocused();
  await expect(question).toHaveValue('Why collect young objects more often?');
  await expect(answer).toHaveValue(longAnswer.trim());
});

test('unsaved card text survives cancelled navigation, Back, reload and closing the form', async ({
  page,
  pilot,
}, info) => {
  await registerDeckLearner(page, pilot.origin);
  await page.goto('/library');
  await page.getByRole('link', { name: 'Create a deck', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('Draft checks');
  const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
  await cancel.click();
  const dialog = page.getByRole('dialog', { name: 'Discard your changes?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Keep editing' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(cancel).toBeFocused();
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Draft checks');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'New card' })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  const deckUrl = page.url();
  await page.getByLabel('Question', { exact: true }).fill('Keep this draft');
  await page.getByLabel('Answer', { exact: true }).fill('Until I save it');
  await page.screenshot({ path: info.outputPath('unsaved-phone.png'), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole('dialog', { name: 'New card' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByRole('link', { name: 'Today', exact: true })).toBeFocused();
  await expect(page).toHaveURL(deckUrl);
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('Keep this draft');
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(page.getByRole('dialog', { name: 'New card' })).toBeVisible();
  await page.goBack();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page).toHaveURL(deckUrl);
  const unload = page.waitForEvent('dialog');
  const reload = page.reload({ timeout: 1500 }).catch(() => undefined);
  const warning = await unload;
  expect(warning.type()).toBe('beforeunload');
  await warning.dismiss();
  await reload;
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('Keep this draft');
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Discard changes' }).click();
  await openAddCard(page);
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('');
  await addCard(page, 'Saved question', 'Saved answer');
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(dialog).toHaveCount(0);
});

test('unsaved edits remain protected after a failed save and before Deck settings replaces them', async ({
  page,
  pilot,
}, info) => {
  // The side pane keeps the card form and the deck's name on screen together.
  await page.setViewportSize({ width: 1280, height: 800 });
  await registerDeckLearner(page, pilot.origin);
  await page.goto('/library/decks/new');
  await page.getByLabel('Name', { exact: true }).fill('Edit checks');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await addCard(page, 'Saved question', 'Saved answer');
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();
  await editCard(page, 'Saved question');
  await page.getByLabel('Answer', { exact: true }).fill('Corrected answer');
  await page.route('**/api/v1/cards/*', (route) => route.fulfill({ status: 503, json: {} }));
  await page.route('**/api/v1/decks/*/cards', (route) => route.fulfill({ status: 503, json: {} }));
  await page.getByRole('button', { name: 'Save card', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'confirm the change' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Discard your changes?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  await expect(page.getByLabel('Answer', { exact: true })).toHaveValue('Corrected answer');
  await deckNameButton(page).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByLabel('Answer', { exact: true })).toHaveValue('Corrected answer');
  await expect(page.getByRole('region', { name: 'Deck settings' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(dialog).toHaveCount(1);
  for (const [width, height, scale] of [
    [375, 667, 100],
    [768, 1024, 100],
    [1440, 900, 100],
    [320, 568, 200],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = `${size}%`;
    }, scale);
    for (const name of ['Keep editing', 'Discard changes']) {
      const action = dialog.getByRole('button', { name });
      await action.scrollIntoViewIfNeeded();
      await expect(action).toBeInViewport({ ratio: 0.99 });
    }
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`unsaved-${width}-${scale}.png`) });
  }
  await dialog.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page).toHaveURL(/\/today$/);
});

test('an unsaved deck name stays when Deck settings moves from the side pane to a phone screen', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Exam prep', 'First question', 'Answer');
  const settings = deckNameButton(page);
  await expect(settings).toHaveAttribute('aria-expanded', 'false');
  await settings.click();
  await expect(settings).toHaveAttribute('aria-expanded', 'true');
  await page.getByLabel('Name', { exact: true }).fill('Biology finals');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Biology finals');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Biology finals', level: 1 })).toBeVisible();
});

test('sign-in returns to the requested private deck or new-deck form', async ({ page, pilot }) => {
  const username = await registerDeckLearner(page, pilot.origin);
  await page.goto('/library/decks/new');
  await page.getByLabel('Name', { exact: true }).fill('Return to my deck');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'New card', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();
  const deckPath = new URL(page.url()).pathname;
  for (const path of [deckPath, '/library/decks/new']) {
    await openAccount(page);
    await signOut(page);
    await expect(page).toHaveURL(/\/sign-in$/);
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`/sign-in\\?returnTo=${encodeURIComponent(path)}$`));
    await page.getByLabel('Username or email').fill(username);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(
      page.getByRole('heading', { name: path === deckPath ? 'Return to my deck' : 'Create a deck', exact: true }),
    ).toBeVisible();
  }
});

test('Library decks follow the finger on phones and tablets and filter the same collection at any width', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route('**/*.woff2', (route) => route.abort());
  await registerDeckLearner(page, pilot.origin);
  const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
  for (const title of ['Biology quiz', 'History review', 'Biology final']) {
    const response = await page.request.post('/api/v1/decks', {
      data: { title },
      headers: { [csrf.headerName]: csrf.token },
    });
    expect(response.status()).toBe(201);
  }
  const reads: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/v1/decks') || pathname === '/api/v1/me/saved-sets') reads.push(pathname);
  });
  const savedSets = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/v1/me/saved-sets');
  await page.goto('/library');
  expect((await savedSets).ok()).toBe(true);
  const decks = page.getByRole('region', { name: 'My decks' });
  const search = decks.getByRole('searchbox', { name: 'Search decks' });
  const carousel = decks.getByRole('region', { name: 'Decks', exact: true });
  const scroller = carousel.locator('.deck-carousel-scroller');
  const activeDeck = carousel.getByRole('link');
  const next = carousel.getByRole('button', { name: /^Next deck:/ });
  const previous = carousel.getByRole('button', { name: /^Previous deck:/ });
  const thirdDeckStrip = carousel.locator('button[aria-label$=": Biology final"]');
  const desktopTiles = decks.locator('ul > li');
  await expect(desktopTiles).toHaveCount(0);
  await expect(activeDeck).toHaveAccessibleName('Open Biology quiz');
  await expect(page.getByRole('link', { name: 'Create a deck', exact: true })).toHaveCount(1);
  const nav = (await page.getByRole('navigation', { name: 'Your workspace' }).boundingBox())!;
  const nextBox = (await next.boundingBox())!;
  const card = (await activeDeck.boundingBox())!;
  const searchBox = (await search.boundingBox())!;
  expect(card.y - (searchBox.y + searchBox.height)).toBeLessThanOrEqual(40);
  expect(nextBox.y + nextBox.height).toBeLessThanOrEqual(nav.y);
  expect(nextBox.y + nextBox.height - (card.y + card.height)).toBeGreaterThanOrEqual(48);
  await expect(previous).toHaveCount(0);
  await expect(thirdDeckStrip).toBeEnabled();
  await page.setViewportSize({ width: 320, height: 532 });
  await expect(thirdDeckStrip).toBeDisabled();
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(thirdDeckStrip).toBeEnabled();
  const setAndroidGutters = (on: boolean) =>
    page.evaluate((value) => document.documentElement.toggleAttribute('data-android-phone', value), on);
  await setAndroidGutters(true);
  await expect(scroller).toHaveCSS('overflow-y', 'auto');
  await expect(thirdDeckStrip).toBeEnabled();
  await setAndroidGutters(false);

  const touch = await page.context().newCDPSession(page);
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const x = Math.round(card.x + card.width / 2);
  const y = Math.round(card.y + card.height - 14);
  const scrollBefore = await page.evaluate(() => scrollY);
  const stripBottom = async () => {
    const box = (await thirdDeckStrip.boundingBox())!;
    return box.y + box.height;
  };
  const immediateMovement = await thirdDeckStrip.evaluate((strip) => {
    const stack = strip.closest<HTMLElement>('.deck-carousel-scroller')!;
    const initialBottom = strip.getBoundingClientRect().bottom;
    stack.scrollTo({ top: 56, behavior: 'instant' });
    const distance = initialBottom - strip.getBoundingClientRect().bottom;
    stack.scrollTo({ top: 0, behavior: 'instant' });
    return distance;
  });
  expect(immediateMovement).toBeCloseTo(56, 0);
  const stripBottomAtRest = await stripBottom();
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 30 }] });
  await expect.poll(stripBottom).toBeLessThan(stripBottomAtRest);
  const stage = scroller.locator('.deck-carousel-stage');
  expect(await stage.evaluate((element) => element.style.getPropertyValue('--deck-progress'))).toBe('');
  const frontCardScaleBetweenSnaps = () =>
    activeDeck.evaluate((link) => new DOMMatrixReadOnly(getComputedStyle(link.closest('article')!).transform).a);
  await expect.poll(frontCardScaleBetweenSnaps).toBeLessThan(1);
  const badgeClearance = await activeDeck.evaluate((link) => {
    const badge = link.querySelector('.deck-carousel-position')!.getBoundingClientRect();
    const summary = link.querySelector('.deck-carousel-summary')!.getBoundingClientRect();
    return badge.top - summary.bottom;
  });
  expect(badgeClearance).toBeGreaterThanOrEqual(0);
  const earlyInDrag = await stripBottom();
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 16 }] });
  await expect.poll(stripBottom).toBeGreaterThan(earlyInDrag);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 30 }] });
  await expect.poll(stripBottom).toBeCloseTo(earlyInDrag, 0);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 60 }] });
  await expect.poll(async () => earlyInDrag - (await stripBottom())).toBeCloseTo(30, 0);
  await expect(activeDeck).toHaveAccessibleName('Open History review');
  const titleOpacity = await carousel
    .locator('.deck-carousel-summary, .deck-carousel-preview-art')
    .evaluateAll((summaries) => summaries.map((summary) => getComputedStyle(summary).opacity));
  expect(titleOpacity).toEqual(['1', '1', '1']);
  const settled = scroller.evaluate(
    (element) => new Promise<void>((resolve) => element.addEventListener('scrollend', () => resolve(), { once: true })),
  );
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await settled;
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await expect.poll(() => scroller.evaluate((element) => Math.abs(element.scrollTop % 56))).toBeLessThan(1);
  await expect(page).toHaveURL(/\/library$/);
  expect(await page.evaluate(() => scrollY)).toBe(scrollBefore);
  await activeDeck.hover();
  await page.mouse.wheel(0, 120);
  // The stack's scroll starts after a main-thread hit test. When that test finishes after the
  // frame deadline, Chrome before 161 holds the wheel's scroll until something draws a frame,
  // and this page draws none (fixed in chromium/chromium@3f7e3b49d6, crbug.com/582542028).
  await expect
    .poll(async () => {
      await page.evaluate(() => new Promise(requestAnimationFrame));
      return activeDeck.getAttribute('aria-label');
    })
    .toBe('Open Biology final');
  await expect(next).toHaveCount(0);
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  // The compact Library can fit the whole page. Give the document room to scroll so
  // this gesture still tests scroll chaining at the end of the native carousel.
  await page.evaluate(() => {
    document.body.style.paddingBottom = '8rem';
  });
  const lastCard = (await activeDeck.boundingBox())!;
  const swipeY = Math.round(lastCard.y + lastCard.height - 14);
  const pageOffset = await page.evaluate(() => scrollY);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: swipeY }] });
  for (const distance of [35, 70, 105]) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: swipeY - distance }] });
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(pageOffset);
  await touch.detach();
  await page.evaluate(() => {
    document.body.style.removeProperty('padding-bottom');
  });
  await previous.click();
  await expect(activeDeck).toHaveAccessibleName('Open History review');
  await expect(activeDeck).toBeFocused();
  await previous.click();
  await expect(activeDeck).toHaveAccessibleName('Open Biology quiz');
  await expect(previous).toHaveCount(0);
  await expect(activeDeck).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(activeDeck).toHaveAccessibleName('Open History review');
  await expect(activeDeck).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(activeDeck).toHaveAccessibleName('Open Biology quiz');

  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
    window.scrollTo(0, 0);
  });
  await expect(search).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await search.fill('  BIOLOGY ');
  await expect(carousel.getByRole('status')).toContainText('1 of 2');
  await expect(activeDeck).toHaveAccessibleName('Open Biology quiz');
  await next.click();
  await expect(activeDeck).toHaveAccessibleName('Open Biology final');
  await search.fill('biology finals');
  await expect(decks.getByText('No decks match “biology finals”.')).toBeVisible();
  await decks.getByRole('button', { name: 'Clear deck search' }).click();
  await expect(search).toBeFocused();
  await expect(carousel.getByRole('status')).toContainText('1 of 3');
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '100%';
  });
  await expect(carousel).toBeHidden();
  const deckTiles = decks.getByRole('listitem');
  await expect(deckTiles).toHaveCount(3);
  expect((await deckTiles.nth(1).boundingBox())!.y).toBeCloseTo((await deckTiles.first().boundingBox())!.y, 0);
  expect((await deckTiles.nth(2).boundingBox())!.y).toBeGreaterThan((await deckTiles.first().boundingBox())!.y);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(carousel.locator('.deck-carousel-stage')).toHaveCount(0);
  await expect(deckTiles).toHaveCount(3);
  await search.fill('biology');
  await expect(deckTiles).toHaveCount(2);
  expect(reads.sort()).toEqual(['/api/v1/decks', '/api/v1/me/saved-sets']);
  await expect(page.getByRole('group', { name: 'Collection layout' })).toHaveCount(0);

  const finalTile = decks.getByRole('link', { name: 'Open Biology final', exact: true });
  await finalTile.click();
  await expect(page.getByRole('heading', { name: 'Biology final', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await expect(finalTile).toBeFocused();
  await search.fill('bio');
  await search.fill('biology');
  await page.setViewportSize({ width: 375, height: 667 });
  await expect(desktopTiles).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(activeDeck).toHaveAccessibleName('Open Biology quiz');
  await activeDeck.focus();
  await page.keyboard.press('ArrowDown');
  await expect(activeDeck).toHaveAccessibleName('Open Biology final');
  await activeDeck.click();
  await expect(page.getByRole('heading', { name: 'Biology final', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  await expect(page).toHaveURL(/\/library$/);
  await expect(search).toHaveValue('biology');
  await expect(activeDeck).toHaveAccessibleName('Open Biology final');
  await expect(activeDeck).toBeFocused();
});

test('a deck read after session expiry returns to the same deck after sign-in', async ({ page, pilot }) => {
  const username = await registerDeckLearner(page, pilot.origin);
  const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
  const response = await page.request.post('/api/v1/decks', {
    data: { title: 'Biology notes' },
    headers: { [csrf.headerName]: csrf.token },
  });
  expect(response.status()).toBe(201);
  await page.goto('/library');
  const deck = page.getByRole('link', { name: 'Open Biology notes' });
  const path = (await deck.getAttribute('href'))!;
  await page.route(
    '**/api/v1/decks/*/cards*',
    async (route) => {
      await page.context().clearCookies();
      await route.fulfill({ status: 401, json: {} });
    },
    { times: 1 },
  );
  await deck.click();
  await expect(page).toHaveURL((url) => url.pathname === '/sign-in' && url.searchParams.get('returnTo') === path);
  await page.getByLabel('Username or email').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === path);
  await expect(page.getByRole('heading', { name: 'Biology notes', level: 1 })).toBeVisible();
});

test('an expired deck creation keeps the editable name before sign-in', async ({ page, pilot }) => {
  const username = await registerDeckLearner(page, pilot.origin);
  await page.goto('/library/decks/new');
  const name = page.getByLabel('Name', { exact: true });
  await name.fill('Work in progress');
  await page.route(
    '**/api/v1/decks',
    async (route) => {
      await page.context().clearCookies();
      await route.fulfill({ status: 401, json: {} });
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(name).toHaveValue('Work in progress');
  const signIn = page.getByRole('button', { name: 'Sign in again' });
  await signIn.click();
  const discard = page.getByRole('dialog', { name: 'Discard your changes?' });
  await discard.getByRole('button', { name: 'Keep editing' }).click();
  await expect(name).toHaveValue('Work in progress');
  await signIn.click();
  await discard.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get('returnTo') === '/library/decks/new');
  await page.getByLabel('Username or email').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/library\/decks\/new$/);
  await expect(name).toHaveValue('');
  const decks = await (await page.request.get('/api/v1/decks')).json();
  expect(decks.items).toEqual([]);
});

test('the phone stack follows replacement decks after reconnecting with the same deck count', async ({
  page,
  pilot,
}) => {
  await signup(page, pilot.signupUrl);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let titles = ['Biology', 'History', 'Physics', 'Math'];
  await page.route('**/api/v1/decks', (route) =>
    route.fulfill({ json: { items: titles.map((title) => ({ id: title, title, cardCount: 1, archived: false })) } }),
  );
  await page.goto('/library');
  const stack = page.getByRole('region', { name: 'Decks', exact: true });
  await expect(stack.getByRole('button', { name: 'Next deck: History' })).toBeVisible();

  titles = ['Biology', 'Chemistry', 'Music', 'Math'];
  await page.evaluate(() => {
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
  });
  await stack.getByRole('button', { name: 'Next deck: Chemistry' }).click();
  await expect(stack.getByRole('link')).toHaveAccessibleName('Open Chemistry');
  await stack.getByRole('button', { name: 'Next deck: Music' }).click();
  await expect(stack.getByRole('status')).toContainText('3 of 4');
  await expect(stack.getByRole('link')).toHaveAccessibleName('Open Music');
});

test('adjacent deck strips remain tappable when the phone text size changes', async ({ page, pilot }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerDeckLearner(page, pilot.origin);
  const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
  for (const title of ['First deck', 'Middle deck', 'Last deck']) {
    const response = await page.request.post('/api/v1/decks', {
      data: { title },
      headers: { [csrf.headerName]: csrf.token },
    });
    expect(response.status()).toBe(201);
  }
  await page.goto('/library');
  const carousel = page.getByRole('region', { name: 'Decks', exact: true });
  const activeDeck = carousel.getByRole('link');
  const previous = carousel.getByRole('button', { name: /^Previous deck:/ });
  const next = carousel.getByRole('button', { name: /^Next deck:/ });

  for (const size of [80, 90, 105, 115, 120]) {
    await page.evaluate((percent) => {
      document.documentElement.style.fontSize = `${percent}%`;
    }, size);
    await next.click();
    await expect(activeDeck).toHaveAccessibleName('Open Middle deck');
    await expect(previous).toHaveAccessibleName('Previous deck: First deck');
    await expect(next).toHaveAccessibleName('Next deck: Last deck');
    const tappableHeight = await previous.evaluate((button) => {
      const box = button.getBoundingClientRect();
      const x = box.x + box.width / 2;
      let height = 0;
      for (let y = Math.ceil(box.top); y < box.bottom; y += 1) {
        if (button.contains(document.elementFromPoint(x, y))) height += 1;
      }
      return height;
    });
    expect(tappableHeight, `Previous deck at ${size}% text`).toBeGreaterThanOrEqual(48);
    await previous.click();
    await expect(activeDeck).toHaveAccessibleName('Open First deck');
    await expect(activeDeck).toBeFocused();
  }
});

/** The page scrolls smoothly unless reduced motion is on, so positions are read once it has been still for a while. */
async function scrollingStopped(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = window.scrollY;
        let stillFrames = 0;
        const check = () => {
          stillFrames = window.scrollY === last ? stillFrames + 1 : 0;
          last = window.scrollY;
          if (stillFrames >= 10) resolve();
          else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }),
  );
}

test('the Cards header keeps Search, the page arrows and Select apart', async ({ page, pilot }) => {
  const cards = Array.from({ length: 21 }, (_, index) => ({
    question: `Question ${index + 1}`,
    answer: `Answer ${index + 1}`,
  }));
  const id = await seedDeckCards(page, pilot.origin, 'Header spacing', cards);
  await page.setViewportSize({ width: 744, height: 1089 });
  await page.goto(`/library/decks/${id}`);
  const header = page.getByRole('group', { name: 'Cards header' });
  const controls = [
    header.getByRole('searchbox', { name: 'Search cards' }),
    header.getByRole('navigation', { name: 'Deck pages' }),
    header.getByRole('button', { name: 'Select cards', exact: true }),
  ];
  for (const [width, textSize] of [
    [704, 100],
    [744, 100],
    [768, 100],
    [1032, 100],
    [1376, 100],
    [1376, 200],
  ] as const) {
    await page.setViewportSize({ width, height: 1000 });
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = `${size}%`;
    }, textSize);
    const label = `${width}px at ${textSize}% text`;
    await expect(controls[2], label).toBeVisible();
    const [search, pages, select] = await Promise.all(controls.map(async (control) => (await control.boundingBox())!));
    for (const [before, after] of [
      [search, pages],
      [pages, select],
      [search, select],
    ]) {
      const gap = Math.max(after.x - before.x - before.width, after.y - before.y - before.height);
      expect(gap, label).toBeGreaterThanOrEqual(7.5);
    }
    for (const control of [...(await controls[1].getByRole('button').all()), controls[2]]) {
      const { width: targetWidth, height: targetHeight } = (await control.boundingBox())!;
      expect(Math.min(targetWidth, targetHeight), label).toBeGreaterThanOrEqual(48);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth), label).toBe(width);
  }
});

test('deck lists append cards on phones and page by keyboard on wide screens', async ({ page, pilot }) => {
  const input = Array.from({ length: 44 }, (_, offset) => {
    const number = offset + 1;
    return {
      question:
        number === 2 || number === 42
          ? 'What changes when a question takes several lines in the card list?'
          : `Question ${number}`,
      answer: `Answer ${number}`,
      explanation: number === 3 || number === 42 ? 'An optional detail.' : undefined,
    };
  });
  const id = await seedDeckCards(page, pilot.origin, 'Pagination checks', input);
  await page.goto(`/library/decks/${id}`);
  const cards = page.getByRole('list', { name: 'Cards' });
  const pager = page.getByRole('navigation', { name: 'Deck pages' });
  const previous = pager.getByRole('button', { name: 'Previous', exact: true });
  const next = pager.getByRole('button', { name: 'Next', exact: true });
  const settings = deckNameButton(page);
  const addCards = page.getByRole('button', { name: 'Add cards', exact: true });
  await expect(cards.locator('[data-card-row]')).toHaveCount(20);
  const more = page.getByRole('button', { name: 'Show more cards' });
  const backInHeader = page.getByRole('banner').getByRole('link', { name: 'Back to Library', exact: true });
  const backInPage = page.getByRole('main').getByRole('link', { name: 'Back to Library', exact: true });
  const title = page.getByRole('heading', { name: 'Pagination checks', level: 1 });
  const navigation = page.getByRole('navigation', { name: 'Your workspace' });
  for (const [width, height] of [
    [375, 667],
    [768, 1024],
    [1024, 768],
    [1440, 900],
  ] as const) {
    const phone = width < 640;
    const statusArea = phone ? await page.addStyleTag({ content: ':root { --status-area-top: 58px; }' }) : null;
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(phone ? backInHeader : backInPage).toBeInViewport({ ratio: 1 });
    await expect(phone ? backInPage : backInHeader).toHaveCount(0);
    const pinningBar = page.locator(phone ? '.deck-toolbar' : '.deck-heading');
    const pinnedFill = pinningBar.locator('> .pinned-fill');
    await expect(pinnedFill, `bar at rest at ${width}px`).toBeHidden();
    const navAtTop = (await navigation.boundingBox())!;
    await page.evaluate(() => window.scrollTo(0, 900));
    const backAboveToolbar = backInPage.last();
    await expect(backAboveToolbar).toBeInViewport({ ratio: 1 });
    await expect(pinnedFill, `pinned bar at ${width}px`).toBeVisible();
    const backTop = (await backAboveToolbar.boundingBox())!.y;
    expect(backTop).toBeLessThan((await (phone ? addCards : settings).boundingBox())!.y);
    if (phone) {
      await expect(title).not.toBeInViewport();
      const compactTitle = backAboveToolbar.locator('..').getByText('Pagination checks', { exact: true });
      await expect(compactTitle).toBeInViewport({ ratio: 1 });
      expect(backTop).toBeGreaterThanOrEqual(58);
      expect((await navigation.boundingBox())!.y).toBeCloseTo(navAtTop.y);
      await statusArea?.evaluate((style) => style.parentNode?.removeChild(style));
      await page.evaluate(() => document.documentElement.setAttribute('data-android-phone', ''));
      expect((await backAboveToolbar.boundingBox())!.y).toBeCloseTo(24, 0);
      await page.evaluate(() => document.documentElement.removeAttribute('data-android-phone'));
    } else {
      await expect(title).toBeInViewport({ ratio: 1 });
      await expect(settings).toBeInViewport({ ratio: 1 });
      await settings.click();
      const settingsPane = page.getByRole('region', { name: 'Deck settings', exact: true });
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await scrollingStopped(page);
      const settingsButton = (await settings.boundingBox())!;
      expect(settingsButton.y + settingsButton.height).toBeLessThanOrEqual((await settingsPane.boundingBox())!.y);
      await expect(settingsPane.getByRole('button', { name: 'Close deck settings' })).toBeInViewport({ ratio: 1 });
      await settingsPane.getByRole('button', { name: 'Close deck settings' }).click();
      await expect(settingsPane).toHaveCount(0);
    }
  }
  for (const [width, height] of [
    [1440, 900],
    [704, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    const rows = cards.locator('[data-card-row]');
    await rows.first().focus();
    await page.keyboard.press('End');
    await expect(rows.last()).toBeFocused();
    await scrollingStopped(page);
    const header = page.locator('.deck-heading');
    await expect(header).toHaveCSS('position', 'sticky');
    const heldToolbar = (await header.boundingBox())!;
    const pane = (await page.getByRole('region', { name: 'Selected card' }).boundingBox())!;
    expect(pane.y, `selected card pane at ${width}px`).toBeGreaterThanOrEqual(heldToolbar.y + heldToolbar.height);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (let index = 18; index >= 0; index -= 1) {
      const firstRow = index === 0;
      if (firstRow) await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.keyboard.press('ArrowUp');
      const row = rows.nth(index);
      await expect(row).toBeFocused();
      if (firstRow) await scrollingStopped(page);
      const focusedTop = (await row.boundingBox())!.y;
      const { y, height: headerHeight } = (await header.boundingBox())!;
      expect(focusedTop, `card ${index + 1} at ${width}px`).toBeGreaterThanOrEqual(y + headerHeight);
    }
  }
  await page.evaluate(() => window.scrollTo(0, 0));

  for (const [width, height, scale] of [
    [1440, 900, 100],
    [1024, 768, 100],
    [768, 1024, 100],
    [375, 667, 100],
    [320, 568, 100],
    [320, 568, 200],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = `${size}%`;
    }, scale);
    await page.evaluate(() => document.fonts.ready);
    if (width >= 768) {
      await expect(previous).toBeDisabled();
      await expect(more).toHaveCount(0);
      const bar = (await pager.boundingBox())!;
      const list = (await cards.boundingBox())!;
      expect(bar.y + bar.height).toBeLessThan(list.y);
      const header = page.getByRole('group', { name: 'Cards header' });
      await expect(header.getByRole('navigation', { name: 'Deck pages' })).toBeVisible();
      const headerBox = (await header.boundingBox())!;
      const search = (await header.getByRole('searchbox', { name: 'Search cards' }).boundingBox())!;
      expect(bar.x).toBeGreaterThan(search.x + search.width);
      expect(bar.y + bar.height / 2).toBeCloseTo(search.y + search.height / 2, 0);
      expect(bar.x + bar.width).toBeLessThanOrEqual(headerBox.x + headerBox.width);
    } else {
      await expect(more).toBeVisible();
      await expect(pager).toHaveCount(0);
      const button = (await more.boundingBox())!;
      const list = (await cards.boundingBox())!;
      expect(button.y).toBeGreaterThanOrEqual(list.y + list.height);
      expect(button.height).toBeGreaterThanOrEqual(48);
      await expect(cards.getByText('Answer 1', { exact: true })).toHaveCount(0);
    }
    const heights = await cards
      .locator('[data-card-row]')
      .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
    const [short, wrapped, withDetail] = heights;
    expect(short).toBeGreaterThanOrEqual(48);
    expect(wrapped).toBeGreaterThan(short);
    expect(withDetail).toBeGreaterThan(short);
    const detailsRow = cards.getByRole('button', { name: 'Question 3 Explanation' });
    const question = (await detailsRow.getByText('Question 3', { exact: true }).boundingBox())!;
    const icon = (await detailsRow.locator('span[aria-hidden=true] svg').boundingBox())!;
    expect(icon.y - (question.y + question.height)).toBeLessThanOrEqual((8 * scale) / 100);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }

  await page.route('**/cards?after=*', (route) => route.fulfill({ status: 503, json: {} }), { times: 1 });
  await more.click();
  await expect(page.getByRole('alert')).toContainText('Couldn’t load more cards');
  await expect(cards.locator('[data-card-row]')).toHaveCount(20);
  const retry = page.getByRole('button', { name: 'Try again' });
  await retry.focus();
  await retry.press('Enter');
  const row21 = cards.getByRole('button', { name: 'Question 21', exact: true });
  await expect(row21).toBeFocused();
  await expect(cards.locator('[data-card-row]')).toHaveCount(40);
  await more.scrollIntoViewIfNeeded();
  const lastRow = cards.getByRole('button', { name: 'Question 40', exact: true });
  const before = (await lastRow.boundingBox())!;
  await more.click();
  await expect(cards.locator('[data-card-row]')).toHaveCount(44);
  expect(Math.abs((await lastRow.boundingBox())!.y - before.y)).toBeLessThan(3);
  await expect(more).toHaveCount(0);
  await row21.click();
  await expect(page.getByRole('dialog').getByText('Answer 21')).toBeVisible();
  await page.getByRole('button', { name: 'Edit card', exact: true }).click();
  await page.getByLabel('Question', { exact: true }).fill('Updated question 21');
  await page.getByRole('button', { name: 'Save card' }).click();
  await page.getByRole('button', { name: 'Back to cards' }).click();
  await expect(cards.getByRole('button', { name: /^Updated question 21/ })).toBeFocused();
  await page.goto(`/library/decks/${id}?q=Answer`);
  await more.click();
  const filtered = cards.getByRole('button', { name: /^Updated question 21/ });
  await filtered.click();
  await page.getByRole('button', { name: 'Edit card', exact: true }).click();
  await page.getByLabel('Answer', { exact: true }).fill('New explanation');
  await page.getByRole('button', { name: 'Save card' }).click();
  await expect(page.getByText('Card saved. It no longer matches your search.')).toBeVisible();
  await expect(filtered).toHaveCount(0);
  await expect(cards.getByRole('button', { name: /^Question 22/ })).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/library/decks/${id}`);
  await next.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\?after=/);
  await expect(cards.locator('[data-card-row]')).toHaveCount(20);
  await expect(cards.getByText('Updated question 21', { exact: true })).toBeVisible();
  await expect(next).toBeEnabled();
  await previous.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/library/decks/${id}$`));
  await expect(cards.locator('[data-card-row]')).toHaveCount(20);
  await expect(cards.getByText('Question 1', { exact: true })).toBeVisible();

  await page.setViewportSize({ width: 704, height: 320 });
  await page.getByRole('button', { name: 'Edit card', exact: true }).click();
  await page.getByLabel('Answer', { exact: true }).fill('Answer saved from a short window');
  await page.setViewportSize({ width: 704, height: 180 });
  await page.getByRole('button', { name: 'Save card', exact: true }).click();
  await expect(
    page.getByRole('region', { name: 'Selected card' }).getByText('Answer saved from a short window'),
  ).toBeVisible();
});

test('search finds cards beyond the current page and keeps result pages scoped to the term @student-journey', async ({
  page,
  pilot,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const input = Array.from({ length: 24 }, (_, offset) => {
    const number = offset + 1;
    return { question: `Question ${number}`, answer: number < 3 ? 'First topic' : `Practice match ${number}` };
  });
  const id = await seedDeckCards(page, pilot.origin, 'Search checks', input);
  await page.goto(`/library/decks/${id}`);
  const cards = page.getByRole('list', { name: 'Cards' });
  const search = page.getByRole('searchbox', { name: 'Search cards' });
  const addCardButton = page.getByRole('button', { name: 'Add card', exact: true });
  const question24 = cards.getByText('Question 24', { exact: true });
  await expect(cards.locator('[data-card-row]')).toHaveCount(20);
  await expect(question24).toHaveCount(0);
  await expect(search).toBeVisible();

  await search.fill('Practice match');
  const pager = page.getByRole('navigation', { name: 'Deck pages' });
  await expect(cards.locator('[data-card-row]').first().getByText('Question 3', { exact: true })).toBeVisible();
  await expect(cards.locator('[data-card-row]')).toHaveCount(20);
  await pager.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(cards.locator('[data-card-row]')).toHaveCount(2);
  await expect(question24).toBeVisible();
  await pager.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(cards.locator('[data-card-row]')).toHaveCount(20);
  await expect(search).toHaveValue('Practice match');
  await expect(cards.getByText('Question 1', { exact: true })).toHaveCount(0);

  await search.fill('No such answer');
  await expect(page.getByText('No cards match “No such answer”.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Clear card search', exact: true }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(addCardButton).toBeVisible();
  await expect(cards.getByText('Question 1', { exact: true })).toBeVisible();
  await expect(cards.locator('[data-card-row]')).toHaveCount(20);
  expect(new URL(page.url()).search).toBe('');
});

test('retrying a confirmed create after losing its response keeps one deck and one card @student-journey', async ({
  page,
  pilot,
}) => {
  await signup(page, pilot.signupUrl);
  await page.getByRole('link', { name: 'Create a deck' }).click();
  async function dropResponse(path: string) {
    await page.route(
      path,
      async (route) => {
        const committed = await route.fetch();
        expect(committed.status()).toBe(201);
        await route.abort('failed');
      },
      { times: 1 },
    );
  }
  await page.getByLabel('Name', { exact: true }).fill('Finals');
  await dropResponse('**/api/v1/decks');
  const create = page.getByRole('button', { name: 'Create', exact: true });
  await create.click();
  await expect(page.getByRole('alert')).toContainText('couldn’t confirm');
  await create.click();
  await expect(page.getByRole('heading', { name: 'New card' })).toBeVisible();
  await page.getByLabel('Question', { exact: true }).fill('Which city?');
  await page.getByLabel('Answer', { exact: true }).fill('Manila');
  await dropResponse('**/api/v1/decks/*/cards');
  const save = page.getByRole('button', { name: 'Save card', exact: true });
  await save.click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('couldn’t confirm');
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('Which city?');
  const other = await page.context().newPage();
  await other.goto(page.url());
  await editCard(other, 'Which city?');
  await other.getByLabel('Answer', { exact: true }).fill('Quezon City');
  await other.getByRole('button', { name: 'Save card', exact: true }).click();
  await expect(other.getByText('Card saved.', { exact: true }).first()).toBeVisible();
  await other.close();
  await save.click();
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('');
  const { items } = await (await page.request.get('/api/v1/decks')).json();
  expect(items).toHaveLength(1);
  expect(items[0].cardCount).toBe(1);
  const cards = await (await page.request.get('/api/v1/decks/' + items[0].id + '/cards')).json();
  expect(cards.items).toMatchObject([{ answer: 'Quezon City', contentVersion: 2 }]);
});

test('a stale editor keeps the draft and the other tab’s correction survives', async ({ page, pilot, context }) => {
  await registerDeckLearner(page, pilot.origin);
  await page.goto('/library/decks/new');
  await page.getByLabel('Name', { exact: true }).fill('Geography');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await addCard(page, 'Direction?', 'West');
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();
  const other = await context.newPage();
  await other.goto(page.url());
  await editCard(page, 'Direction?');
  await editCard(other, 'Direction?');
  await page.getByLabel('Question', { exact: true }).fill('Compass direction?');
  await other.getByLabel('Answer', { exact: true }).fill('East');
  await other.getByRole('button', { name: 'Save card', exact: true }).click();
  await expect(other.getByRole('dialog').getByText('Card saved.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save card', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('changed in another tab');
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('Compass direction?');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await page.getByRole('button', { name: 'Edit card', exact: true }).click();
  await expect(page.getByLabel('Answer', { exact: true })).toHaveValue('East');
});

test('a card edited in another tab during its review comes back with the new question before any rating is saved', async ({
  page,
  pilot,
  context,
}) => {
  await registerDeckLearner(page, pilot.origin);
  await createDeckWithCard(page, 'Botany', 'What do leaves need?', 'Light');
  const deckId = new URL(page.url()).pathname.split('/').pop();
  await page.getByRole('link', { name: 'Start review' }).click();
  await page.getByRole('button', { name: 'Show answer' }).click();
  const other = await context.newPage();
  await other.goto(`/library/decks/${deckId}`);
  await editCard(other, 'What do leaves need?');
  await other.getByLabel('Question', { exact: true }).fill('What do leaves need most?');
  await other.getByRole('button', { name: 'Save card', exact: true }).click();
  await expect(other.getByRole('dialog').getByText('Card saved.', { exact: true })).toBeVisible();
  await other.close();

  await page.getByRole('button', { name: /^Good:/ }).click();

  await expect(page.getByRole('status').filter({ hasText: 'This card was edited.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What do leaves need most?', exact: true })).toBeFocused();
  const untouched = await (await page.request.get(`/api/v1/decks/${deckId}/cards`)).json();
  expect(untouched.progress).toMatchObject({ dueCards: 0, newCards: 1 });
  await rateShownCard(page, 'Light');
  await expect(page.getByRole('heading', { name: '1 card reviewed' })).toBeVisible();
  const reviewed = await (await page.request.get(`/api/v1/decks/${deckId}/cards`)).json();
  expect(reviewed.progress.newCards).toBe(0);
  expect(reviewed.progress.nextReviewDate).not.toBeNull();
});

test('a deck with paused reviews stays in Library and its reviews come back after resuming @student-journey', async ({
  page,
  pilot,
}, info) => {
  await registerDeckLearner(page, pilot.origin);
  await page.goto('/library/decks/new');
  await page.getByLabel('Name', { exact: true }).fill('Finished exam');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await addCard(page, 'First question', 'First answer');
  await addCard(page, 'Second question', 'Second answer');
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();
  const url = page.url();
  await page.getByRole('link', { name: 'Start review' }).click();
  await rateShownCard(page, 'First answer');
  await expect(page.getByRole('heading', { name: 'Second question' })).toBeVisible();
  await page.getByRole('link', { name: 'Finish for now' }).click();
  await expect(page.getByRole('link', { name: 'Continue', exact: true })).toBeVisible();
  await page.goto(url);
  await deckNameButton(page).click();
  const reviews = page.getByRole('switch', { name: 'Reviews' });
  await reviews.click();
  await expect(reviews).toHaveAttribute('aria-checked', 'false');
  await expect(reviews).toHaveAccessibleDescription('Paused. Your cards and study progress are kept.');
  await expect(page.getByRole('link', { name: 'Start review' })).toHaveCount(0);
  await page.goto('/today');
  await expect(page.getByRole('heading', { name: 'Your cards are paused' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Continue', exact: true })).toHaveCount(0);
  await page.goto('/library');
  await expect(page.getByText('Your deck is paused. Resume it to review it again.')).toBeVisible();
  await page.getByRole('button', { name: 'Show paused decks', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeFocused();
  await expect(page.getByRole('link', { name: 'Open Finished exam' })).toHaveAccessibleDescription(/paused/);
  await page.getByRole('link', { name: 'Open Finished exam' }).click();
  for (const [width, scale] of [
    [1280, 100],
    [320, 200],
  ]) {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate((value) => {
      document.documentElement.style.fontSize = value + '%';
    }, scale);
    await deckNameButton(page).click();
    const restore = page.getByRole('group', { name: 'Deck settings' }).getByRole('switch', { name: 'Reviews' });
    await restore.focus();
    await expect(restore).toBeFocused();
    await restore.scrollIntoViewIfNeeded();
    await expect(restore).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: info.outputPath('archive-settings-' + width + '.png') });
    if (width < 640) {
      await page.keyboard.press('Enter');
      await expect(restore).toHaveAttribute('aria-checked', 'true');
    }
    await page.getByRole('button', { name: 'Close deck settings' }).click();
  }
  await page.getByRole('link', { name: 'Start review' }).click();
  await expect(page.getByRole('heading', { name: 'Second question' })).toBeVisible();
});

test('pausing and resuming reviews protect settings while pending and survive a failed refresh', async ({
  page,
  pilot,
}) => {
  await registerDeckLearner(page, pilot.origin);
  await page.goto('/library/decks/new');
  await page.getByLabel('Name', { exact: true }).fill('Exam prep');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await addCard(page, 'First question', 'Answer');
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();
  const review = page.getByRole('link', { name: 'Start review', exact: true });
  await deckNameButton(page).click();
  for (const archived of [true, false]) {
    const action = page.getByRole('group', { name: 'Deck settings' }).getByRole('switch', { name: 'Reviews' });
    let release!: () => void;
    const confirmation = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reportStatus!: (status: number) => void;
    const committed = new Promise<number>((resolve) => {
      reportStatus = resolve;
    });
    await page.route(
      '**/api/v1/decks/*/archive',
      async (route) => {
        const response = await route.fetch();
        reportStatus(response.status());
        await confirmation;
        await route.fulfill({ response });
      },
      { times: 1 },
    );
    await page.route('**/api/v1/decks/*/cards*', (route) => route.fulfill({ status: 503, json: {} }));
    try {
      await action.click();
      expect(await committed).toBe(204);
      await expect(page.getByLabel('Name', { exact: true })).toBeDisabled();
      await expect(action).toHaveAttribute('aria-checked', String(!archived));
      await expect(page.getByRole('button', { name: 'Delete deck', exact: true })).toBeDisabled();
    } finally {
      release();
    }
    await expect(page.getByRole('alert')).toContainText('Couldn’t refresh');
    await expect(review).toHaveCount(archived ? 0 : 1);
    await expect(action).toHaveAttribute('aria-checked', String(!archived));
    await expect(action).toBeEnabled();
    await page.unroute('**/api/v1/decks/*/cards*');
  }
});

test('Library keeps paused decks under Paused at every width and returns a resumed deck to Active', async ({
  page,
  pilot,
}, info) => {
  await registerDeckLearner(page, pilot.origin);
  const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
  const headers = { [csrf.headerName]: csrf.token };
  const pastBiology = 'Biology past exam with a long semester title';
  const pastPhysics = 'Physics past exam';
  const history = 'History midterm';
  const biology = 'Biology final';
  for (const title of [pastBiology, history, pastPhysics, biology]) {
    const created = await page.request.post('/api/v1/decks', { headers, data: { title } });
    expect(created.status()).toBe(201);
    if (title === pastBiology || title === pastPhysics) {
      const { id } = await created.json();
      expect((await page.request.put('/api/v1/decks/' + id + '/archive', { headers })).status()).toBe(204);
    }
  }
  for (const [width, height, scale] of [
    [320, 568, 100],
    [375, 667, 100],
    [768, 1024, 100],
    [320, 568, 200],
    [1440, 900, 100],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto('/library');
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = size + '%';
    }, scale);
    const decks = page.getByRole('region', { name: 'My decks' });
    const active = decks.getByRole('button', { name: 'Active 2' });
    const paused = decks.getByRole('button', { name: 'Paused 2' });
    const filter = decks.getByRole('button', { name: 'Review status: Active' });
    if (width >= 640) {
      await expect(filter).toBeHidden();
      await expect(decks.getByRole('group', { name: 'Review status' })).toBeInViewport();
      await expect(active).toHaveAttribute('aria-pressed', 'true');
      await expect(paused).toBeInViewport();
      await expect(decks.getByRole('heading', { level: 3 })).toHaveText([history, biology]);
      await paused.click();
      await expect(decks.getByRole('heading', { level: 3 })).toHaveText([pastBiology, pastPhysics]);
      await page.screenshot({ path: info.outputPath('paused-grid-' + width + '.png') });
      await decks.getByRole('searchbox').fill('biology');
      await expect(decks.getByRole('heading', { level: 3 })).toHaveText([pastBiology]);
    } else {
      await expect(filter).toBeInViewport();
      await expect(filter).toHaveCSS('color', 'rgb(47, 42, 138)');
      await filter.press('Enter');
      await expect(active).toHaveAttribute('aria-pressed', 'true');
      await expect(paused).toBeInViewport();
      await filter.press('Escape');
      await expect(filter).toBeFocused();
      const carousel = decks.getByRole('region', { name: 'Decks', exact: true });
      const front = carousel.getByRole('link');
      await expect(front).toHaveAccessibleName('Open ' + history);
      await decks.getByRole('searchbox').fill('physics');
      await expect(decks.getByText('No active decks match. 1 paused deck matches.')).toBeVisible();
      await decks.getByRole('button', { name: 'Show paused decks' }).click();
      await expect(decks.getByRole('button', { name: 'Review status: Paused' })).toBeVisible();
      await expect(front).toHaveAccessibleName('Open ' + pastPhysics);
      await expect(front).toHaveAccessibleDescription(/paused/);
      await decks.getByRole('searchbox').fill('');
      await expect(front).toHaveAccessibleName('Open ' + pastBiology);
      await expect(carousel.getByRole('button', { name: 'Next deck: ' + pastPhysics + ', paused' })).toBeVisible();
      await page.screenshot({ path: info.outputPath('paused-carousel-' + width + '-' + scale + '.png') });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.getByRole('link', { name: 'Open ' + pastBiology }).click();
  await deckNameButton(page).click();
  const reviews = page.getByRole('group', { name: 'Deck settings' }).getByRole('switch', { name: 'Reviews' });
  await reviews.click();
  await expect(reviews).toHaveAttribute('aria-checked', 'true');
  await expect(reviews).toBeEnabled();
  await page.getByRole('link', { name: 'Library', exact: true }).click();
  const decks = page.getByRole('region', { name: 'My decks' });
  await expect(decks.getByRole('button', { name: 'Active 3' })).toHaveAttribute('aria-pressed', 'true');
  await expect(decks.getByRole('heading', { level: 3 })).toHaveText([pastBiology, biology]);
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
  await confirmation.getByRole('button', { name: 'Delete', exact: true }).click();
  const notice = page.locator('.revue-toast').filter({ hasText: 'Deck deleted.' });
  await notice.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByText('Deck restored.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Previous deck: Philippine geography' }).click();
  await expect(more).toBeVisible();
});
