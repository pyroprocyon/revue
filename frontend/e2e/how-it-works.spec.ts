import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const TO_THE_FIRST_ACE = ['Try one', 'Show answer', 'I knew it', 'I still know it', 'I still know it', 'Turn it over'];
const TO_THE_END = ['Collect more', 'See them all', 'Who’s next?', 'Meet three more'];
const TO_THE_FIRST_ACE_AFTER_A_MISS = [
  'Try one',
  'Show answer',
  'Not yet',
  'I know it now',
  'I still know it',
  'I still know it',
  'Turn it over',
];

function title(page: Page) {
  return page.getByRole('heading', { level: 1 });
}

function backgroundsOfPageAndVeil(page: Page) {
  return page.evaluate(() =>
    ['.page-framing', '.story-veil'].map((layer) => {
      const { backgroundColor, backgroundImage } = getComputedStyle(document.querySelector(layer)!);
      return `${backgroundColor} ${backgroundImage}`;
    }),
  );
}

async function dragAcross(page: Page, target: ReturnType<Page['locator']>, distance: number) {
  const { x, y, width, height } = (await target.boundingBox())!;
  const start = { x: x + width / 2 - distance / 2, y: y + height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + distance, start.y, { steps: 6 });
  await page.mouse.up();
}

/** Runs inside the page, because separate steps are too slow to press the button while the flick still deals cards. */
async function flickTheHandAndPress(page: Page, name: string) {
  const button = await page.getByRole('button', { name }).elementHandle();
  await page.locator('.story-hand').evaluate(async (hand, pressed) => {
    const send = (type: string, clientX: number) =>
      hand.dispatchEvent(
        new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1, button: 0, clientX, clientY: 200 }),
      );
    send('pointerdown', 240);
    await new Promise((resolve) => setTimeout(resolve, 20));
    send('pointermove', 190);
    send('pointerup', 190);
    await new Promise(requestAnimationFrame);
    (pressed as HTMLElement).click();
  }, button);
}

async function pressBack(page: Page, thenPress?: string) {
  await page.evaluate(async (name) => {
    const press = (text: string) =>
      [...document.querySelectorAll('button')].find((button) => button.textContent === text)!.click();
    const wentBack = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
    press('Back');
    await wentBack;
    if (name) press(name);
  }, thenPress);
}

const EVERY_PATH = [
  { path: 'the whole story', buttons: [...TO_THE_FIRST_ACE, ...TO_THE_END], lastTitle: 'Your turn.' },
  { path: 'a missed question', buttons: [...TO_THE_FIRST_ACE_AFTER_A_MISS, 'Skip'], lastTitle: 'Your turn.' },
];
for (const { path, buttons, lastTitle } of EVERY_PATH) {
  test(`every screen of How it works fits without scrolling, through ${path}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const pageSize = () =>
      page.evaluate(() => {
        const { scrollWidth, scrollHeight } = document.documentElement;
        return { width: scrollWidth, height: scrollHeight };
      });
    for (const [width, height] of [
      [320, 568],
      [375, 553],
      [375, 667],
      [390, 664],
      [393, 659],
      [390, 763],
      [744, 1089],
      [1024, 568],
      [1133, 744],
      [1280, 600],
      [1366, 650],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await page.goto('/how-it-works');
      await page.evaluate(() => document.fonts.ready);
      for (const button of buttons) {
        const context = `${button} at ${width} x ${height}`;
        expect(await pageSize(), context).toEqual({ width, height });
        await page.getByRole('button', { name: button, exact: true }).click();
      }
      await expect(title(page)).toHaveText(lastTitle);
      expect(await pageSize(), `${lastTitle} at ${width} x ${height}`).toEqual({ width, height });
    }
  });
}

const PHONES_WITH_WIDER_EDGES = [
  { phone: 'an iPhone 12 Home Screen app', height: 797, topClearance: '11px', bottomInset: '34px' },
  { phone: 'an Android phone', height: 740, topClearance: '0px', bottomInset: '20px', isAndroid: true },
];
for (const { phone, height, topClearance, bottomInset, isAndroid = false } of PHONES_WITH_WIDER_EDGES) {
  test(`every screen of How it works fits without scrolling on ${phone}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height });
    await page.goto('/how-it-works');
    await page.evaluate(
      async ([clearance, inset, android]) => {
        const root = document.documentElement;
        root.toggleAttribute('data-android-phone', android);
        root.style.setProperty('--standalone-top-clearance', clearance);
        root.style.setProperty('--phone-bottom-inset', inset);
        await document.fonts.ready;
      },
      [topClearance, bottomInset, isAndroid] as const,
    );
    const pageHeight = () => page.evaluate(() => document.documentElement.scrollHeight);
    for (const button of [...TO_THE_FIRST_ACE, ...TO_THE_END]) {
      expect(await pageHeight(), button).toBe(height);
      await page.getByRole('button', { name: button, exact: true }).click();
    }
    await expect(title(page)).toHaveText('Your turn.');
    expect(await pageHeight(), 'Your turn.').toBe(height);
  });
}

test('a visitor earns the first Ace, deals the hand, and goes back with the browser', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 390, height: 763 });
  await page.goto('/how-it-works');
  for (const button of TO_THE_FIRST_ACE) await page.getByRole('button', { name: button, exact: true }).click();
  await expect(title(page)).toHaveText('It’s an Ace.');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const [darkPage, darkVeil] = await backgroundsOfPageAndVeil(page);
  expect(darkVeil).toBe(darkPage);
  await page.getByRole('button', { name: 'Collect more' }).click();
  await expect(title(page)).toHaveText('Collect more Aces.');

  const slider = page.getByRole('slider', { name: 'Number of Aces' });
  await expect(slider).toBeVisible();
  await dragAcross(page, page.locator('.story-hand'), -110);
  await expect(slider).not.toHaveAttribute('aria-valuetext', '1 Ace');
  await slider.press('End');
  await expect(slider).toHaveAttribute('aria-valuetext', '2,500 Aces');

  await page.getByRole('button', { name: 'Who’s next?' }).click();
  await expect(title(page)).toHaveText('Think you can get both?');
  await page.getByRole('button', { name: 'Meet three more' }).click();
  await expect(title(page)).toHaveText('Your turn.');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const [lightPage, lightVeil] = await backgroundsOfPageAndVeil(page);
  expect(lightVeil).toBe(lightPage);
  await page.goBack();
  await expect(title(page)).toHaveText('Think you can get both?');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('link', { name: 'Revue', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Start studying' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('a drag turns the first Ace over, and one tap deals every card until a touch or Back stops it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await page.clock.install();
  await page.goto('/how-it-works');
  for (const button of TO_THE_FIRST_ACE.slice(0, -1))
    await page.getByRole('button', { name: button, exact: true }).click();
  await expect(title(page)).toHaveText('You earned a card.');
  const card = page.locator('.story-turning-ace');
  await expect(page.getByRole('button', { name: 'Turn it over' })).toBeEnabled();
  await dragAcross(page, card, 30);
  await expect(title(page)).toHaveText('You earned a card.');
  await dragAcross(page, card, 180);
  await expect(title(page)).toHaveText('It’s an Ace.');

  const seeThemAll = page.getByRole('button', { name: 'See them all' });
  const slider = page.getByRole('slider', { name: 'Number of Aces' });
  const place = async () => Number(await slider.inputValue());
  const letMoreCardsCome = () => page.clock.runFor(1500);
  const untilJustBeforeTheSecondCard = 440;
  await page.getByRole('button', { name: 'Collect more' }).click();
  await expect(seeThemAll).toBeEnabled();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 60_000));
  await seeThemAll.click();
  await page.clock.runFor(untilJustBeforeTheSecondCard);
  expect(await place()).toBe(1);
  await page.locator('.story-hand').hover();
  await page.mouse.down();
  await letMoreCardsCome();
  expect(await place()).toBe(1);
  await page.mouse.up();

  await slider.press('Home');
  await seeThemAll.click();
  await page.clock.runFor(untilJustBeforeTheSecondCard);
  expect(await place()).toBe(1);
  await pressBack(page);
  await letMoreCardsCome();
  await expect(title(page)).toHaveText('It’s an Ace.');
  await page.clock.resume();
  await page.getByRole('button', { name: 'Collect more' }).click();
  await expect(seeThemAll).toBeEnabled();
  expect(await place(), 'Back stops the cards at once').toBe(1);
  await pressBack(page, 'See them all');
  await expect(title(page)).toHaveText('It’s an Ace.');
  await letMoreCardsCome();
  await page.getByRole('button', { name: 'Collect more' }).click();
  await expect(seeThemAll).toBeEnabled();
  expect(await place(), 'no cards come while the hand leaves').toBe(1);
  await slider.press('Home');
  await flickTheHandAndPress(page, 'See them all');
  await expect(slider).toHaveAttribute('aria-valuetext', '2,500 Aces');
  await expect(title(page)).toHaveText('Two more to go.');
  await expect(page.getByRole('button', { name: 'Who’s next?' })).toBeVisible();
});

test('Skip still works in the moment between the burst and the new words', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  for (const framesAfterBurst of [1, 2, 3]) {
    // Opening the same address again would reload the screen the story was left on.
    await page.goto('about:blank');
    await page.goto('/how-it-works');
    for (const button of TO_THE_FIRST_ACE.slice(0, -1))
      await page.getByRole('button', { name: button, exact: true }).click();
    await expect(title(page)).toHaveText('You earned a card.');
    await expect(page.getByRole('button', { name: 'Turn it over' })).toBeEnabled();
    await page.evaluate(async (frames) => {
      const press = (name: string) =>
        [...document.querySelectorAll('button')].find((button) => button.textContent === name)?.click();
      const nextFrame = () => new Promise(requestAnimationFrame);
      press('Turn it over');
      while (document.querySelector('.story-burst[data-waiting]')) await nextFrame();
      for (let frame = 0; frame < frames; frame += 1) await nextFrame();
      press('Skip');
      const longerThanTheBurstWaits = 12;
      for (let frame = 0; frame < longerThanTheBurstWaits; frame += 1) await nextFrame();
    }, framesAfterBurst);
    await expect(title(page), `${framesAfterBurst} frames after the burst`).toHaveText('Your turn.');
  }
});

test('How it works survives a quick Back and Forward, a new device theme, and a return to the first card', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 390, height: 763 });
  await page.goto('/how-it-works');
  for (const button of TO_THE_FIRST_ACE) await page.getByRole('button', { name: button, exact: true }).click();
  await expect(title(page)).toHaveText('It’s an Ace.');
  const veilMoves = () => page.locator('.story-veil').evaluate((veil) => veil.getAnimations().length);
  await expect.poll(veilMoves).toBe(0);

  await page.evaluate(async () => {
    const nextPop = () => new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
    const back = nextPop();
    history.back();
    await back;
    const forward = nextPop();
    history.forward();
    await forward;
  });
  await expect(title(page)).toHaveText('It’s an Ace.');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(veilMoves).toBe(0);

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.getByRole('button', { name: 'Collect more' }).click();
  const slider = page.getByRole('slider', { name: 'Number of Aces' });
  await expect(slider).toBeVisible();
  const firstCard = page.locator('.story-hand > .story-card').first();
  const flights = () =>
    firstCard.evaluate(
      (card) =>
        card
          .getAnimations()
          .filter(({ effect }) => (effect as KeyframeEffect).getKeyframes().some((frame) => 'translate' in frame))
          .length,
    );
  await expect.poll(flights).toBe(0);
  await slider.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', '25 Aces');
  await slider.press('ArrowLeft');
  await expect(slider).toHaveAttribute('aria-valuetext', '1 Ace');
  expect(await flights()).toBe(0);
});

test('How it works keeps words whole at 320 pixels with 200% text', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/how-it-works');
  await page.evaluate(async () => {
    document.documentElement.style.fontSize = '200%';
    await document.fonts.ready;
  });
  for (const button of [...TO_THE_FIRST_ACE, ...TO_THE_END]) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth), button).toBe(320);
    await page.getByRole('button', { name: button, exact: true }).click();
  }
  await expect(title(page)).toHaveText('Your turn.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

for (const [width, height] of [
  [390, 763],
  [1440, 900],
])
  test(`the buttons stay in one place on every screen of How it works at ${width} x ${height}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height });
    await page.goto('/how-it-works');
    const left = async (name: string) => (await page.getByRole('button', { name, exact: true }).boundingBox())?.x;
    const skip = await left('Skip');
    const rightEdge = async (name: string) => {
      const { x, width } = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
      return Math.round(x + width);
    };
    const skipRightEdge = await rightEdge('Skip');
    await page.getByRole('button', { name: 'Try one' }).click();
    const back = await left('Back');
    const mainButton = page.locator('.story-actions').getByRole('button').last();
    const places = async () => [
      await left('Back'),
      await left('Skip'),
      Math.round((await mainButton.boundingBox())?.y ?? 0),
    ];
    const mainButtonTop = (await places())[2];
    for (const button of [...TO_THE_FIRST_ACE.slice(1), ...TO_THE_END]) {
      await expect.poll(places, button).toEqual([back, skip, mainButtonTop]);
      await page.getByRole('button', { name: button, exact: true }).click();
    }
    await expect(title(page)).toHaveText('Your turn.');
    expect(await rightEdge('Back')).toBe(skipRightEdge);
  });

test('a double tap on Skip or Back on the last screen of How it works moves one screen only', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 763 });
  await page.goto('/how-it-works');
  await page.getByRole('button', { name: 'Try one' }).click();
  const titlesAfterDoubleTap = async (name: string, nextTitle: string) => {
    const { x, y, width, height } = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
    await page.evaluate(() => {
      const heading = () => document.querySelector('h1')?.textContent ?? '';
      const titles = [heading()];
      new MutationObserver(() => {
        if (heading() !== titles.at(-1)) titles.push(heading());
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
      Object.assign(window, { titles });
    });
    const asQuickAsAFinger = 100;
    await page.mouse.dblclick(x + width / 2, y + height / 2, { delay: asQuickAsAFinger });
    await expect(title(page)).toHaveText(nextTitle);
    const longerThanAStepBackTakes = 300;
    await page.evaluate((wait) => new Promise((resolve) => setTimeout(resolve, wait)), longerThanAStepBackTakes);
    return page.evaluate(() => (window as unknown as { titles: string[] }).titles);
  };
  expect(await titlesAfterDoubleTap('Skip', 'Your turn.')).toEqual(['Try this one.', 'Your turn.']);
  expect(await titlesAfterDoubleTap('Back', 'Try this one.')).toEqual(['Your turn.', 'Try this one.']);
});

test('the last screen of How it works has already loaded the reviewers that its button opens', async ({
  page,
  context,
}) => {
  await page.goto('/how-it-works');
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(title(page)).toHaveText('Your turn.');
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await page.getByRole('link', { name: 'Browse reviewers' }).click();
  await expect(title(page)).toHaveText('Reviewers');
  await expect(page.locator('.reviewer-groups').getByRole('link').first()).toBeVisible();
});

test('one light rests on the front card of the fan, not on every card', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/how-it-works');
  await expect(page.locator('.story-fan')).toBeVisible();
  const awayFromItsCard = await page.locator('.story-fan .ace-card-light').evaluateAll((lights) =>
    lights.map((light) => {
      const translate = parseFloat(getComputedStyle(light).translate);
      return Number.isNaN(translate) ? 0 : translate;
    }),
  );
  expect(awayFromItsCard.at(-1)).toBe(0);
  expect(new Set(awayFromItsCard).size).toBe(awayFromItsCard.length);
});

test('the card under the pointer lifts with the light on it, and the light returns to the front card', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/how-it-works');
  const cards = page.locator('.story-fan .story-card');
  /** How far the farthest of the five lights is from this place, or from the middle of the front card. */
  const lightsAwayFrom = (x?: number) =>
    page.locator('.story-fan').evaluate((fan, place) => {
      const center = (element: Element) => {
        const { left, width } = element.getBoundingClientRect();
        return left + width / 2;
      };
      const wanted = place ?? center(fan.lastElementChild!);
      const lights = [...fan.querySelectorAll('.ace-card-light')];
      return Math.max(...lights.map((light) => Math.abs(center(light) - wanted)));
    }, x);
  await cards
    .last()
    .evaluate((card) => Promise.all(card.getAnimations({ subtree: true }).map(({ finished }) => finished)));
  await expect.poll(() => lightsAwayFrom(), 'at rest').toBeLessThan(12);

  const first = (await cards.first().boundingBox())!;
  const strip = first.x + 50;
  await page.mouse.move(strip, first.y + first.height / 2);
  await expect.poll(() => lightsAwayFrom(strip), 'under the pointer').toBeLessThan(40);
  const lifts = await cards.evaluateAll((all) =>
    all.map((card) => parseFloat((card as HTMLElement).style.translate.split(' ')[1] ?? '0')),
  );
  expect(Math.min(...lifts), 'the first card is the highest').toBe(lifts[0]);
  expect(lifts[0]).toBeLessThan(0);

  await page.mouse.move(5, 5);
  await expect.poll(() => lightsAwayFrom(), 'after the pointer leaves').toBeLessThan(12);
});

for (const [width, height, textSize] of [
  [320, 568, '100%'],
  [320, 568, '125%'],
  [390, 763, '200%'],
  [744, 1133, '200%'],
  [640, 800, '175%'],
  [960, 600, '100%'],
  [1366, 650, '125%'],
] as const)
  test(`the Keeper fits and leaves the question uncovered at ${width} x ${height} with ${textSize} text`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height });
    await page.goto('/how-it-works');
    await page.evaluate((size) => (document.documentElement.style.fontSize = size), textSize);
    for (const button of ['Try one', 'Show answer', 'I knew it', 'I still know it'])
      await page.getByRole('button', { name: button, exact: true }).click();
    for (const part of ['.story-question', '.story-calendar', '.story-keeper']) {
      const box = (await page.locator(part).boundingBox())!;
      expect(box.x, part).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, part).toBeLessThanOrEqual(width);
    }
    const covered = await page.locator('.story-question-face > p').evaluate((question) => {
      const words = document.createRange();
      words.selectNodeContents(question);
      return [...words.getClientRects()].flatMap(({ left, right, top, bottom, height }) => {
        const points: string[] = [];
        for (let x = left + 1; x < right; x += 3)
          for (let y = top + height / 4; y < bottom - height / 4; y += 3)
            if (document.elementsFromPoint(x, y).some((element) => element.matches('.story-keeper')))
              points.push(`${x},${y}`);
        return points;
      });
    });
    expect(covered).toEqual([]);
  });

/** Presses inside the page, because a button waits for less time than a separate step can take. */
function goOnAndPressTooEarly(page: Page, name: string) {
  return page.evaluate(async (pressed) => {
    const story = document.querySelector<HTMLElement>('.story')!;
    const nextFrame = () => new Promise(requestAnimationFrame);
    const button = () => document.querySelector<HTMLElement>('.story-actions > :last-child')!;
    const before = story.dataset.screen;
    [...document.querySelectorAll('button')].find(({ textContent }) => textContent === pressed)!.click();
    while (story.dataset.screen === before) await nextFrame();
    const arrivedAt = story.dataset.screen;
    const isWaiting = button().getAttribute('aria-disabled') === 'true';
    button().click();
    document.querySelector<HTMLElement>('.story-question-tap')?.click();
    for (let frame = 0; frame < 3; frame += 1) await nextFrame();
    return { arrivedAt, isWaiting, staysOn: story.dataset.screen };
  }, name);
}

test('a button waits until the cards and the words have almost landed, but Back and Skip do not', async ({ page }) => {
  await page.goto('/how-it-works');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  for (const [name, next] of [
    ['Try one', 'question'],
    ['Show answer', 'answer'],
    ['I knew it', 'dayFour'],
    ['I still know it', 'daySeventeen'],
  ]) {
    await expect(button(name)).toBeEnabled();
    expect(await goOnAndPressTooEarly(page, name)).toEqual({ arrivedAt: next, isWaiting: true, staysOn: next });
  }
  await button('Back').click();
  const shownStory = page.locator('.story:not(.drawn-ahead)');
  await expect(shownStory).toHaveAttribute('data-screen', 'dayFour');
  await button('Skip').click();
  await expect(shownStory).toHaveAttribute('data-screen', 'ending');
});

test('a button does not wait for the longest time allowed when its screen lands sooner', async ({ page }) => {
  await page.goto('/how-it-works');
  await page.getByRole('button', { name: 'Try one', exact: true }).click();
  const waitedFor = await page.evaluate(async () => {
    const story = document.querySelector<HTMLElement>('.story')!;
    while (story.dataset.screen !== 'question') await new Promise(requestAnimationFrame);
    const arrivedAt = performance.now();
    while (document.querySelector('.story-actions > [aria-disabled]')) await new Promise(requestAnimationFrame);
    return performance.now() - arrivedAt;
  });
  expect(waitedFor).toBeLessThan(1000);
});

test('touching the hand stops the dealing, and the button is ready again', async ({ page }) => {
  await page.goto('/how-it-works');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  for (const step of [...TO_THE_FIRST_ACE, 'Collect more']) await button(step).click();
  await button('See them all').click();
  await expect(button('See them all')).toBeDisabled();
  const waitedFor = await page.evaluate(async () => {
    const touchedAt = performance.now();
    document.querySelector('.story-hand')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    while (document.querySelector('.story-actions > [aria-disabled]')) await new Promise(requestAnimationFrame);
    return performance.now() - touchedAt;
  });
  expect(waitedFor).toBeLessThan(500);
  await button('See them all').click();
  await button('Who’s next?').click();
  await expect(button('Meet three more')).toBeEnabled();
});

test('petting Scout shows hearts that only fade with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/how-it-works');
  await page.getByRole('button', { name: 'Skip' }).click();
  await page.getByRole('button', { name: 'Pet Scout' }).click();
  await expect(page.locator('.story-love').first()).toHaveCSS('animation-name', 'story-fade-away');
});

test('the edge of the Plus badge turns, but not with reduced motion', async ({ page }) => {
  await page.goto('/how-it-works');
  await page.getByRole('button', { name: 'Skip' }).click();
  const turns = () =>
    page
      .locator('.story-plus-edge')
      .evaluate((edge) =>
        edge.getAnimations({ subtree: true }).map((animation) => animation.effect?.getComputedTiming().iterations),
      );
  expect(await turns()).toEqual([Infinity]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await turns()).toEqual([]);
});

test('a visitor who caught a Joker sees a ring around it', async ({ page }) => {
  await page.goto('/how-it-works');
  for (const button of ['Try one', 'Show answer', 'Not yet', 'I know it now'])
    await page.getByRole('button', { name: button, exact: true }).click();
  await expect(title(page)).toHaveText('4 days later. Still know it?');
  await page.getByRole('button', { name: 'Skip' }).click();
  const ring = page.locator('.story-cast .story-ring');
  await expect(ring).toHaveCSS('border-top-style', 'solid');
  expect(await ring.evaluate((element) => element.clientWidth)).toBeGreaterThan(20);
});

test('the Queen and the King show their faces with high contrast', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', contrast: 'more' });
  await page.goto('/how-it-works');
  for (const button of [...TO_THE_FIRST_ACE, 'Collect more', 'See them all', 'Who’s next?'])
    await page.getByRole('button', { name: button, exact: true }).click();
  await expect(page.locator('[data-lit]')).toHaveCount(2);
  await expect(page.locator('.royal-portrait').filter({ visible: true })).toHaveCount(4);
});

test('the Ace keeps its ready-drawn layers when it has turned and the burst starts', async ({ page }) => {
  await page.goto('/how-it-works');
  for (const button of TO_THE_FIRST_ACE.slice(0, -1))
    await page.getByRole('button', { name: button, exact: true }).click();
  const card = page.locator('.story:not(.drawn-ahead) .story-card[data-travels]');
  const layers = () =>
    card.evaluate((element) =>
      [element, ...element.querySelectorAll('.ace-card, .ace-card-light')].map(
        (part) => getComputedStyle(part).willChange,
      ),
    );
  await expect.poll(layers).toEqual(['transform', 'transform', 'transform']);
  await page.getByRole('button', { name: 'Turn it over', exact: true }).click();
  await expect(card).toHaveClass(/story-won/);
  expect(await layers()).toEqual(['transform', 'transform', 'transform']);
});

test('the colors of the Queen and the King stay in place until they have faded', async ({ page }) => {
  await page.goto('/how-it-works');
  for (const button of [...TO_THE_FIRST_ACE, 'Collect more', 'See them all', 'Who’s next?'])
    await page.getByRole('button', { name: button, exact: true }).click();
  const queen = page.getByRole('button', { name: 'Light up the Queen' });
  await expect(queen).toHaveAttribute('data-lit');
  await expect(queen).not.toHaveAttribute('data-lit');
  const fadesFor = await queen
    .locator('.story-royal-colors')
    .evaluate((colors) => getComputedStyle(colors).transitionDuration);
  for (const part of ['.story-royal-wipe', '.story-royal-wipe > .royal-card', '.royal-foil-colors', '.royal-sparkle']) {
    await expect(queen.locator(part).first()).toHaveCSS('transition-delay', fadesFor);
    await expect(queen.locator(part).first()).toHaveCSS('transition-duration', '0s');
  }
});

test('the colors of the Queen and the King and the last burst move without redrawing the cards', async ({ page }) => {
  await page.goto('/how-it-works');
  for (const button of [...TO_THE_FIRST_ACE, 'Collect more'])
    await page.getByRole('button', { name: button, exact: true }).click();
  const burst = page.locator('.story-collection > .story-burst');
  await expect(burst).toHaveAttribute('data-waiting');
  await page.getByRole('button', { name: 'See them all' }).click();
  await expect(burst).not.toHaveAttribute('data-waiting');

  await page.getByRole('button', { name: 'Who’s next?' }).click();
  const queen = page.getByRole('button', { name: 'Light up the Queen' });
  await expect(queen).toHaveAttribute('data-lit');
  const movingProperties = await queen.evaluate((card) => [
    ...new Set(
      card
        .getAnimations({ subtree: true })
        .flatMap(({ effect }) => (effect as KeyframeEffect).getKeyframes().flatMap(Object.keys))
        .filter((name) => !['offset', 'computedOffset', 'easing', 'composite'].includes(name)),
    ),
  ]);
  expect(movingProperties.sort()).toEqual(['opacity', 'transform']);
});

test('the last burst does not play again when the visitor comes back to the hand', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 763 });
  await page.addInitScript(() => {
    Object.assign(window, { startedBursts: 0 });
    document.addEventListener('animationstart', ({ animationName, target }) => {
      const isLastBurst = (target as Element).closest('.story-collection > .story-burst');
      if (animationName === 'story-burst' && isLastBurst)
        (window as unknown as { startedBursts: number }).startedBursts++;
    });
  });
  await page.goto('/how-it-works');
  for (const button of [...TO_THE_FIRST_ACE, 'Collect more', 'See them all'])
    await page.getByRole('button', { name: button, exact: true }).click();
  const burst = page.locator('.story-collection > .story-burst');
  const startedBursts = () => page.evaluate(() => (window as unknown as { startedBursts: number }).startedBursts);
  const flyingHearts = () =>
    burst.evaluate(
      (element) =>
        element
          .getAnimations({ subtree: true })
          .filter(
            (animation) =>
              (animation as CSSAnimation).animationName === 'story-burst' && animation.playState !== 'finished',
          ).length,
    );
  await expect(burst).not.toHaveAttribute('data-waiting');
  await expect.poll(startedBursts).toBeGreaterThan(0);
  await expect.poll(flyingHearts).toBe(0);
  const startedBefore = await startedBursts();

  await page.getByRole('button', { name: 'Back' }).click();
  await expect(title(page)).toHaveText('It’s an Ace.');
  await page.getByRole('button', { name: 'Collect more' }).click();
  await expect(title(page)).toHaveText('Two more to go.');
  await expect(burst).not.toHaveAttribute('data-waiting');
  expect(await flyingHearts()).toBe(0);
  expect(await startedBursts()).toBe(startedBefore);
});

test('the Queen and the King fade into color with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/how-it-works');
  for (const button of [...TO_THE_FIRST_ACE, 'Collect more', 'See them all', 'Who’s next?'])
    await page.getByRole('button', { name: button, exact: true }).click();
  const colors = page.locator('.story-royal-colors');
  await expect(colors).toHaveCount(2);
  for (const color of await colors.all()) {
    await expect(color).toHaveCSS('transition-property', 'opacity');
    await expect(color).toHaveCSS('transition-duration', '0.6s');
  }
});

test('the edge of the How it works card on the landing page turns, but not with reduced motion', async ({ page }) => {
  await page.goto('/');
  const turns = () =>
    page
      .locator('.landing-invitation-edge')
      .evaluate((edge) => edge.getAnimations().map((animation) => animation.effect?.getComputedTiming().iterations));
  expect(await turns()).toEqual([Infinity]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await turns()).toEqual([]);
});
