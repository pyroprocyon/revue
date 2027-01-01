import type { Locator, Page } from '@playwright/test';
import { climbMemory } from '../src/test/climbMemory';
import { test, expect, addDeck, daysAfter, registerLearner } from './fixtures';

const today = '2026-12-16';

type Study = Omit<Parameters<typeof climbMemory>[0], 'today'> & Readonly<{ count: number; lastDay?: string }>;

function learnerWith({ count, lastDay = today, ...study }: Study) {
  const { days, started = 620 } = study;
  const milestones = [1, 25, 100, 500, 1000, 2500, 4000, 5000, 7500, 10_000].filter((aces) => aces <= count);
  return {
    today: lastDay,
    count,
    resting: Math.round(count / 2),
    cardsStarted: started,
    daysStudied: days,
    firstAceExpected: count === 0,
    milestones: milestones.map((aces, index) => ({
      aces,
      reachedOn: daysAfter(lastDay, Math.round((days * (index + 1)) / (milestones.length + 1)) - days),
    })),
    cardsMissed: 5120,
    jokersCaught: 4873,
    bestJoker: {
      question: 'Which drug lowers potassium the most?',
      timesMissed: 3,
      caughtOn: '2026-12-09',
      daysBetweenReviews: 41,
    },
    longestMemory: count < 10 ? null : { question: 'What does a primary key do?', days: 64 },
    memory: climbMemory({ today: lastDay, ...study }),
    quote: {
      text: 'If you have built castles in the air, your work need not be lost.',
      author: 'Henry David Thoreau',
      year: 1854,
    },
    exams:
      days < 30
        ? []
        : [
            { name: 'Medical-Surgical Nursing 2 with Community Health practicum final', date: daysAfter(lastDay, -40) },
            { name: 'Pharmacology midterm', date: daysAfter(lastDay, -39) },
          ],
  };
}

const semesterDays = { days: 136, count: 190, fading: 64, fadedInRange: 152, safeBefore: 489 };
const semester = learnerWith(semesterDays);
const busyYears = learnerWith({
  days: 1460,
  count: 13_800,
  started: 14_681,
  fading: 1114,
  faded: 1290,
  fadedInRange: 12_980,
  waiting: 1,
  safeBefore: 1240,
});
const recentQuiz = { name: 'Anatomy final', date: daysAfter(today, -2) };
const learners = {
  'first day': learnerWith({ days: 1, count: 0, started: 10, nextFading: '2026-12-19' }),
  'four days': learnerWith({ days: 4, count: 0, started: 20, fading: 3, waiting: 1 }),
  'few Aces': { ...learnerWith({ days: 12, count: 2, started: 60, fading: 9 }), exams: [recentQuiz] },
  semester: { ...semester, exams: [...semester.exams, recentQuiz] },
  'four busy years': { ...busyYears, exams: [...busyYears.exams, recentQuiz] },
  'a studied day': learnerWith({ ...semesterDays, fading: 11, faded: 64, waiting: 11 }),
  'a long break': learnerWith({ ...semesterDays, fading: 412, faded: 412 }),
};

async function answerWith(page: Page, aces: object) {
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'climb_learner' } }));
  await page.route('**/api/v1/me/aces', (route) => route.fulfill({ json: aces }));
}

/** Both in one read, because the page can still be scrolling to the focused row. */
function topInCard(row: Locator) {
  return row.evaluate((element) =>
    Math.round(element.getBoundingClientRect().top - element.closest('section')!.getBoundingClientRect().top),
  );
}

test('a first rating opens Your climb from Today, and a long history looks back to its first day @student-journey', async ({
  page,
  pilot,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 763 });
  const learner = await registerLearner(page, pilot.origin);
  const deckId = await addDeck(page, learner, 'Geography', 1);
  await page.goto('/today');
  const link = page.getByRole('link', { name: /See your climb$/ });
  await expect(page.getByRole('region', { name: 'Study days and next exam' })).toBeVisible();
  await expect(link).toHaveCount(0);

  await page.goto(`/review/deck-${deckId}/start`);
  await page.getByRole('button', { name: 'Show answer' }).click();
  await page.getByRole('button', { name: /^Good:/ }).click();
  await page.getByRole('link', { name: 'Back to Today' }).click();
  await expect(link).toHaveAccessibleName('Study day 1, See your climb');

  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/api/v1/me/aces', async (route) => {
    await answered;
    await route.continue();
  });
  await link.click();
  await expect(page.getByText('Loading your wins…')).toBeVisible();
  answer();
  const card = page.getByRole('region', { name: 'Your climb' });
  await expect(card).toBeFocused();
  await expect(card).toBeInViewport({ ratio: 1 });
  const readout = card.getByRole('status');
  await expect(readout).toContainText('It starts to slip away');
  await expect(card.getByRole('figure'), 'the quote of the day').toContainText(/“.+[.!?]”/);
  await page.goBack();
  await expect(link).toBeVisible();

  await page.unroute('**/api/v1/me/aces');
  let reads = 0;
  await page.route('**/api/v1/me/aces', (route) => {
    reads++;
    return route.fulfill({ json: semester });
  });
  await page.setViewportSize({ width: 1366, height: 988 });
  await page.reload();
  const loadedEarly = page.waitForResponse('**/api/v1/me/aces');
  await link.hover();
  await loadedEarly;
  await link.click();
  const now = '64 cards slipping away';
  await expect(readout).toContainText(now);
  expect(reads, 'Wins uses the counts that loaded as the pointer reached the link').toBe(1);
  await expect(card, 'the page scrolls to a card that starts low').toBeInViewport({ ratio: 1 });
  const title = (await page.getByRole('heading', { level: 1, name: 'Wins' }).boundingBox())!;
  const wideCard = (await card.boundingBox())!;
  expect(wideCard.y, 'below the title that stays').toBeGreaterThan(title.y + title.height);
  const change = (await card.locator('.climb-change').boundingBox())!;
  const middle = wideCard.x + wideCard.width / 2;
  expect(change.x + change.width, 'the arrow leaves the right side of a wide card to the bars').toBeLessThan(middle);

  await card.getByRole('slider').press('Home');
  await expect(readout).toContainText('Aug 3 to 16');
  const row = (await card.getByRole('slider').boundingBox())!;
  await page.mouse.click(row.x + row.width - 50, row.y + row.height - 80);
  await expect(readout, 'today’s bar goes back').toContainText(now);
  const barBeforeToday = (await card.locator('.climb-safe').nth(-2).boundingBox())!;
  await page.mouse.click(barBeforeToday.x + barBeforeToday.width / 2, barBeforeToday.y + 4);
  await expect(readout, 'a tap at the top of a high bar opens it').toContainText('Nov 23 to Dec 6');
});

test('a card that faded is rescued with one right answer, in Your climb and in every time @student-journey', async ({
  page,
  pilot,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 763 });
  const learner = await registerLearner(page, pilot.origin);
  const deckId = await addDeck(page, learner, 'Geography', 2);
  const good = page.getByRole('button', { name: /^Good:/ });
  const rateGood = async () => {
    await page.getByRole('button', { name: 'Show answer' }).click();
    await good.click();
  };
  await page.goto(`/review/deck-${deckId}/start`);
  await rateGood();
  await rateGood();
  await expect(page.getByRole('link', { name: 'Back to Today' })).toBeVisible();
  pilot.moveRatingsBack(learner.headers['X-Revue-Learner'], 40);

  await page.goto('/today');
  await page.getByRole('link', { name: /See your climb$/ }).click();
  const card = page.getByRole('region', { name: 'Your climb' });
  const readout = card.getByRole('status');
  await expect(readout).toContainText(/^2\s*cards\s*slipping away\s*Get them right and\s*all 2 stay yours\./);

  await page.goto(`/review/deck-${deckId}/start`);
  await rateGood();
  await page.getByRole('button', { name: 'Show answer' }).waitFor();
  await page.goto('/wins#your-climb');
  await expect(readout).toContainText('1 of 2 caught in time today');
  await expect(readout).toContainText(/^1\s*card\s*slipping away/);
  await card.getByRole('button', { name: '7 days' }).click();
  await expect(readout).toContainText('1 of 2 caught in time');
  await expect(readout).not.toContainText('today');
  await card.getByRole('button', { name: 'Month' }).click();
  const month = (await card.getByRole('slider').boundingBox())!;
  await page.mouse.click(month.x + 20, month.y + month.height - 80);
  await expect(readout, 'both cards already faded a month ago').toContainText(
    /^0\s*cards\s*still yours.*2 slipping away/,
  );
  await page.keyboard.press('Escape');
  await expect(readout).toContainText('1 of 2 caught in time');
});

function crowdingIn(card: Locator) {
  return card.evaluate((element) => {
    const edge = element.getBoundingClientRect();
    const boxOf = (word: Element) => {
      const text = document.createRange();
      text.selectNodeContents(word);
      const { x, y, width, bottom } = text.getBoundingClientRect();
      // A long exam name is cut, but its range still covers the hidden lines.
      return new DOMRect(x, y, width, Math.min(bottom, word.getBoundingClientRect().bottom) - y);
    };
    const shown = (selector: string) =>
      [...element.querySelectorAll(selector)].filter((part) => part.checkVisibility({ visibilityProperty: true }));
    const boxes = (selector: string) =>
      shown(selector)
        .filter((word) => word.textContent.trim())
        .map(boxOf);
    const areas = (selector: string) => shown(selector).map((part) => part.getBoundingClientRect());
    const cross = (one: DOMRect, other: DOMRect, inside = 1) =>
      one.left + inside < other.right &&
      other.left + inside < one.right &&
      one.top + inside < other.bottom &&
      other.top + inside < one.bottom;
    const touching = (line: DOMRect[]) =>
      line.filter((box, index) => line.slice(index + 1).some((other) => cross(box, other))).length;
    const SHARE_ABOVE_BASELINE = 0.8;
    const digits = boxes('.climb-safe-count, .climb-above-count').map(
      ({ x, y, width, height }) => new DOMRect(x, y, width, height * SHARE_ABOVE_BASELINE),
    );
    const marks = areas('.climb-exam-mark > circle');
    const switches = boxes('h3, .climb-ranges > button');
    const change = boxes('.climb-change > *');
    const quote = boxes('.climb-quote > *');
    const gain = [...boxes('.climb-count > *'), ...boxes('.climb-more span:not(:has(*))')];
    const rescueBars = areas('.climb-rescue-bar');
    const bars = areas('.climb-safe, .climb-fading, .climb-above-count');
    const said = [...switches, ...gain, ...rescueBars, ...change, ...quote];
    return {
      outside: [...said, ...boxes('text')].filter((box) => box.left < edge.left || box.right > edge.right).length,
      touchingNumbers: touching(digits),
      touchingDates: touching(boxes('.climb-axis, .climb-tag, .climb-first-ace')),
      touchingExamMarks: touching(marks) + marks.filter((mark) => digits.some((each) => cross(mark, each))).length,
      barsOverTheWords: bars.filter((bar) => said.some((word) => cross(bar, word, 2))).length,
      touchingSwitch: touching([...switches, ...gain.slice(0, 2), ...change, ...quote]),
      gainOverChange: change.filter((box) => gain.some((word) => cross(word, box))).length,
    };
  });
}

const fits = {
  outside: 0,
  touchingNumbers: 0,
  touchingDates: 0,
  touchingExamMarks: 0,
  barsOverTheWords: 0,
  touchingSwitch: 0,
  gainOverChange: 0,
};

/** A new size reaches the row in the second frame, and its new bars are drawn in the one after. */
function rowMeasuredAgain(page: Page) {
  return page.evaluate(async () => {
    for (let frame = 0; frame < 4; frame++) await new Promise(requestAnimationFrame);
  });
}

async function lookBack(card: Locator, steps: number, context: string, keepsItsTop: boolean) {
  const row = card.getByRole('slider');
  const crowding = () => crowdingIn(card);
  await row.press('End');
  await expect.poll(crowding, context).toEqual(fits);
  const top = await topInCard(row);
  for (let step = 1; step <= steps; step++) {
    await row.press('ArrowLeft');
    await expect.poll(crowding, `${context}, ${step} back`).toEqual(fits);
    if (keepsItsTop) expect(await topInCard(row), `the row stays under the finger: ${context}`).toBe(top);
  }
}

const screens = {
  phones: [
    [320, 568, '100%'],
    [390, 763, '100%'],
  ],
  'phones with large text': [
    [390, 763, '125%'],
    [390, 763, '200%'],
  ],
  'wide screens': [
    [744, 1089, '100%'],
    [1440, 900, '100%'],
    [1440, 900, '150%'],
  ],
} as const;

/** After four busy years, the rims of the Queen and the King turn. */
const learnersWithoutTurningRims = Object.entries(learners).filter(([name]) => name !== 'four busy years');

for (const [name, learner] of learnersWithoutTurningRims) {
  test(`Wins opens without a moving part: ${name}`, async ({ page }) => {
    await answerWith(page, learner);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/wins');
      await expect(page.getByRole('region', { name: 'Your climb' })).toBeVisible();
      const moving = await page
        .locator('.aces')
        .evaluate(
          (wins) => wins.getAnimations({ subtree: true }).filter((each) => each instanceof CSSAnimation).length,
        );
      expect(moving, `${width} px`).toBe(0);
    }
  });
}

for (const [name, learner] of Object.entries(learners)) {
  // One test for each kind of screen, because all of them together ran past the time limit in WebKit.
  for (const [kind, sizes] of Object.entries(screens)) {
    test(`Your climb fits ${kind}: ${name}`, async ({ page }) => {
      await answerWith(page, learner);
      const card = page.getByRole('region', { name: 'Your climb' });
      const row = card.getByRole('slider');
      await page.goto('/wins');
      await expect(row).toBeVisible();
      for (const [width, height, text] of sizes) {
        const context = `${width} × ${height}, ${text} text`;
        await page.setViewportSize({ width, height });
        await page.evaluate((size) => (document.documentElement.style.fontSize = size), text);
        await rowMeasuredAgain(page);
        const keepsItsTop = text === '100%' || width === 1440;
        const steps = Number(await row.getAttribute('aria-valuemax')) - 1;
        await lookBack(card, Math.min(steps, 5), context, keepsItsTop);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), context).toBe(width);
        const allRowTop = await topInCard(row);
        for (const range of await card.getByRole('button').all()) {
          await range.click();
          const rangeContext = `${context}, ${await range.textContent()}`;
          await lookBack(card, 1, rangeContext, keepsItsTop);
          if (keepsItsTop) expect(await topInCard(row), rangeContext).toBe(allRowTop);
        }
      }
    });
  }
}

test('a drag along Your climb looks back until Escape, and a tap reaches three days of a month', async ({ page }) => {
  await answerWith(page, semester);
  const card = page.getByRole('region', { name: 'Your climb' });
  const row = card.getByRole('slider');
  const readout = card.getByRole('status');
  await page.setViewportSize({ width: 390, height: 763 });
  await page.goto('/wins#your-climb');
  await expect(readout).toContainText('64 cards slipping away');
  const { x, y, width, height } = (await row.boundingBox())!;
  await page.mouse.move(x + width - 30, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2, y + height / 2, { steps: 6 });
  await expect(readout).not.toContainText('64 cards slipping away');
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await expect(readout).toContainText('64 cards slipping away');

  await card.getByRole('button', { name: 'Month' }).click();
  await expect(readout).toContainText('88 of 152 caught in time');
  const month = (await row.boundingBox())!;
  await page.mouse.click(month.x + 14, month.y + month.height - 80);
  await expect(readout, 'a tap reaches three days of a month').toContainText('Nov 17 to 19');
});

test('the row stays still on the smallest phone when a bar across New Year has an exam', async ({ page }) => {
  const learner = learnerWith({ days: 100, count: 100, lastDay: '2027-01-20' });
  const exams = [{ name: 'Anatomy final', date: '2026-12-29' }];
  await answerWith(page, { ...learner, exams });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/wins');
  const card = page.getByRole('region', { name: 'Your climb' });
  const row = card.getByRole('slider');
  await expect(row).toBeVisible();
  const top = await topInCard(row);
  await row.press('ArrowLeft');
  await row.press('ArrowLeft');
  await expect(card.getByRole('status')).toContainText('Dec 21, 2026 to Jan 3');
  await expect(card.getByRole('status')).toContainText('Anatomy final');
  expect(await topInCard(row)).toBe(top);
});

test('the words of Jinx and Remi stay in their panels and beside the characters at every text size', async ({
  page,
}) => {
  const longestMemory = { question: 'What does a primary key do?', days: 1460 };
  const bestJoker = { ...semester.bestJoker, caughtOn: '2025-11-28', daysBetweenReviews: 1041 };
  await answerWith(page, { ...semester, bestJoker, longestMemory });
  await page.goto('/wins');
  const panels = page.locator('.ace-record');
  await expect(panels).toHaveCount(2);
  const crowded = () =>
    panels.evaluateAll((all) =>
      all.flatMap((panel) => {
        const edge = panel.getBoundingClientRect();
        const face = panel.querySelector('.ace-character')!.getBoundingClientRect();
        const linesOf = (text: Element) => {
          const words = document.createRange();
          words.selectNodeContents(text);
          return [...words.getClientRects()];
        };
        return [...panel.querySelectorAll('.ace-record-count, .ace-record-story')]
          .flatMap(linesOf)
          .flatMap(({ left, right, top, bottom }) => {
            const touchesFace = right > face.left && left < face.right && bottom > face.top && top < face.bottom;
            if (right > edge.right) return [`${panel.className} is cut off`];
            return touchesFace ? [`${panel.className} touches the character`] : [];
          });
      }),
    );
  for (const [width, sizes] of [
    [320, [100, 108, 112, 150, 200]],
    [390, [100, 128, 136, 150, 200]],
    [744, [100, 125]],
    [1440, [100, 125]],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    for (const size of sizes) {
      await page.evaluate((percent) => (document.documentElement.style.fontSize = `${percent}%`), size);
      await expect.poll(crowded, `${width} px at ${size}% text`).toEqual([]);
    }
  }
});
