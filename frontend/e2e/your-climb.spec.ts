import type { Locator } from '@playwright/test';
import { test, expect, addDeck, daysAfter, registerLearner } from './fixtures';

const today = '2026-12-16';

type Study = Readonly<{ days: number; acesADay: number; cardsStarted?: number; lastDay?: string }>;

/** A learner who made Aces every day but one a week, except for 12 days in the middle. */
function learnerWith({ days, acesADay, cardsStarted, lastDay = today }: Study) {
  const climb = Array.from({ length: days }, (_, index) => ({ day: daysAfter(lastDay, index - days + 1), index }))
    .filter(({ index }) => days < 30 || (index % 7 !== 3 && Math.abs(index - days / 2) > 6))
    .map(({ day }) => ({ day, ratings: 40, goodOrEasy: 30, newCards: 10, newAces: acesADay }));
  const count = climb.length * acesADay;
  const milestones = [1, 25, 100, 500, 1000, 2500, 4000, 5000, 7500, 10_000].filter((aces) => aces <= count);
  return {
    today: lastDay,
    count,
    resting: Math.round(count / 2),
    cardsStarted: cardsStarted ?? Math.max(count + 400, climb.length * 10),
    daysStudied: climb.length,
    firstAceExpected: count === 0,
    milestones: milestones.map((aces) => ({ aces, reachedOn: climb[0].day })),
    cardsMissed: 5120,
    jokersCaught: 4873,
    bestJoker: {
      question: 'Which drug lowers potassium the most?',
      timesMissed: 3,
      caughtOn: '2026-12-09',
      daysBetweenReviews: 41,
    },
    longestMemory: count < 10 ? null : { question: 'What does a primary key do?', days: 64 },
    climb,
    exams:
      days < 30
        ? []
        : [
            { name: 'Medical-Surgical Nursing 2 with Community Health practicum final', date: daysAfter(lastDay, -40) },
            { name: 'Pharmacology midterm', date: daysAfter(lastDay, -39) },
          ],
  };
}

const semester = learnerWith({ days: 136, acesADay: 5 });
const busyYears = learnerWith({ days: 1460, acesADay: 95 });
const recentQuiz = { name: 'Anatomy final', date: daysAfter(today, -2) };
const learners = {
  'first day': learnerWith({ days: 1, acesADay: 0 }),
  'four days': learnerWith({ days: 4, acesADay: 0 }),
  'few Aces': { ...learnerWith({ days: 12, acesADay: 2 }), exams: [recentQuiz] },
  semester,
  'four busy years': { ...busyYears, exams: [...busyYears.exams, recentQuiz] },
  finished: { ...semester, cardsStarted: semester.count, climb: semester.climb.map((day) => ({ ...day, newAces: 0 })) },
};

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
  await expect(readout).toContainText('First steps taken');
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
  const allOfIt = '530 Aces since Aug 3';
  await expect(readout).toContainText(allOfIt);
  expect(reads, 'Wins uses the counts that loaded as the pointer reached the link').toBe(1);
  await expect(card, 'the page scrolls to a card that starts low').toBeInViewport({ ratio: 1 });
  const title = (await page.getByRole('heading', { level: 1, name: 'Wins' }).boundingBox())!;
  const wideCard = (await card.boundingBox())!;
  expect(wideCard.y, 'below the title that stays').toBeGreaterThan(title.y + title.height);
  const change = (await card.locator('.climb-change').boundingBox())!;
  const middle = wideCard.x + wideCard.width / 2;
  expect(change.x + change.width, 'the arrow leaves the right side of a wide card to the bars').toBeLessThan(middle);

  await card.getByRole('slider').press('Home');
  await expect(readout).toContainText('Aug 3 to 9');
  const row = (await card.getByRole('slider').boundingBox())!;
  await page.mouse.click(row.x + row.width - 50, row.y + row.height - 80);
  await expect(readout, 'today’s bar goes back').toContainText(allOfIt);
  const cardBeforeToday = (await card.locator('.climb-paper').nth(-2).boundingBox())!;
  expect(cardBeforeToday.y, 'a late card rises over the row').toBeLessThan(row.y);
  await page.mouse.click(cardBeforeToday.x + cardBeforeToday.width / 2, cardBeforeToday.y + 4);
  await expect(readout, 'a tap at the top of a high card opens it').toContainText('Dec 7 to 13');
});

test('Your climb fits every screen and text size for every learner, and nothing moves when Wins opens', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'climb_learner' } }));
  let aces: (typeof learners)[keyof typeof learners] = semester;
  await page.route('**/api/v1/me/aces', (route) => route.fulfill({ json: aces }));
  const card = page.getByRole('region', { name: 'Your climb' });
  const row = card.getByRole('slider');
  const readout = card.getByRole('status');
  const pageWidth = () => page.evaluate(() => document.documentElement.scrollWidth);
  const crowding = () =>
    card.evaluate((element) => {
      const edge = element.getBoundingClientRect();
      const boxOf = (word: Element) => {
        const text = document.createRange();
        text.selectNodeContents(word);
        const { x, y, width, bottom } = text.getBoundingClientRect();
        // A long exam name is cut after two lines, but its range still covers the hidden ones.
        return new DOMRect(x, y, width, Math.min(bottom, word.getBoundingClientRect().bottom) - y);
      };
      const boxes = (selector: string) =>
        [...element.querySelectorAll(selector)].filter((word) => word.textContent.trim()).map(boxOf);
      const cross = (one: DOMRect, other: DOMRect, inside = 1) =>
        one.left + inside < other.right &&
        other.left + inside < one.right &&
        one.top + inside < other.bottom &&
        other.top + inside < one.bottom;
      const words = boxes(
        'h3, .climb-ranges > button, .climb-read b, .climb-read span:not(:has(*)), .climb-row-name, text',
      );
      const SHARE_ABOVE_BASELINE = 0.8;
      const numbers = boxes('.climb-count');
      const marks = [...element.querySelectorAll('.climb-exam-mark:not([visibility]) > circle')].map((mark) =>
        mark.getBoundingClientRect(),
      );
      const digits = numbers.map(({ x, y, width, height }) => new DOMRect(x, y, width, height * SHARE_ABOVE_BASELINE));
      const dates = boxes('.climb-axis, .climb-tag');
      const cards = [...element.querySelectorAll('.climb-paper, .climb-count:not([visibility])')].map((part) =>
        part.getBoundingClientRect(),
      );
      const touching = (line: DOMRect[]) =>
        line.filter((box, index) => line.slice(index + 1).some((other) => cross(box, other))).length;
      const [title, ...switches] = boxes('h3, .climb-ranges > button');
      const [gain] = boxes('.climb-gain > span:first-child');
      const change = boxes('.climb-change > *');
      const said = [
        title,
        ...switches,
        ...change,
        ...boxes('.climb-gain > span:first-child, .climb-more > *, .climb-first-words > *'),
      ];
      const overTheRow = [...said, ...boxes('.climb-row-name')];
      return {
        outside: words.filter((box) => box.left < edge.left || box.right > edge.right).length,
        touchingNumbers: touching(numbers),
        touchingDates: touching(dates),
        touchingExamMarks: touching(marks) + marks.filter((mark) => digits.some((each) => cross(mark, each))).length,
        cardsOverTheWords: cards.filter((box) => overTheRow.some((word) => cross(box, word, 2))).length,
        touchingSwitch: touching([title, ...switches, ...(gain ? [gain] : []), ...change]),
        gainOverChange: gain ? change.filter((box) => cross(gain, box)).length : 0,
      };
    });
  const fits = {
    outside: 0,
    touchingNumbers: 0,
    touchingDates: 0,
    touchingExamMarks: 0,
    cardsOverTheWords: 0,
    touchingSwitch: 0,
    gainOverChange: 0,
  };
  const rowTop = () => topInCard(row);

  const lookBack = async (steps: number, context: string, keepsItsTop: boolean) => {
    await row.press('End');
    await expect.poll(crowding, context).toEqual(fits);
    const top = await rowTop();
    for (let step = 1; step <= steps; step++) {
      await row.press('ArrowLeft');
      await expect.poll(crowding, `${context}, ${step} back`).toEqual(fits);
      if (keepsItsTop) expect(await rowTop(), `the row stays under the finger: ${context}`).toBe(top);
    }
  };

  for (const [name, learner] of Object.entries(learners)) {
    aces = learner;
    await page.goto('/wins');
    await expect(row).toBeVisible();
    const moving = await page
      .locator('.aces')
      .evaluate((wins) => wins.getAnimations({ subtree: true }).filter((each) => each instanceof CSSAnimation).length);
    if (name !== 'four busy years') expect(moving, `nothing moves when Wins opens: ${name}`).toBe(0);
    for (const [width, height, text] of [
      [320, 568, '100%'],
      [390, 763, '100%'],
      [390, 763, '125%'],
      [390, 763, '200%'],
      [744, 1089, '100%'],
      [1440, 900, '100%'],
    ] as const) {
      const context = `${name} at ${width} × ${height}, ${text} text`;
      await page.setViewportSize({ width, height });
      await page.evaluate((size) => (document.documentElement.style.fontSize = size), text);
      const steps = Number(await row.getAttribute('aria-valuemax')) - 1;
      await lookBack(Math.min(steps, 5), context, text === '100%');
      expect(await pageWidth(), context).toBe(width);
      const allRowTop = await rowTop();
      for (const range of await card.getByRole('button').all()) {
        await range.click();
        const rangeContext = `${context}, ${await range.textContent()}`;
        await lookBack(1, rangeContext, text === '100%');
        if (text === '100%') expect(await rowTop(), rangeContext).toBe(allRowTop);
      }
    }
  }

  aces = semester;
  await page.setViewportSize({ width: 390, height: 763 });
  await page.goto('/wins#your-climb');
  await page.reload();
  await expect(readout).toContainText('since Aug 3');
  const { x, y, width, height } = (await row.boundingBox())!;
  await page.mouse.move(x + width - 30, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2, y + height / 2, { steps: 6 });
  await expect(readout).not.toContainText('since Aug 3');
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await expect(readout).toContainText('since Aug 3');

  await card.getByRole('button', { name: 'Month' }).click();
  await expect(readout).toContainText('in the last 30 days');
  const month = (await row.boundingBox())!;
  await page.mouse.click(month.x + 14, month.y + month.height - 80);
  await expect(readout, 'a tap reaches one day of a month').toContainText('Nov 17');
});

test('the row stays still on the smallest phone when a card across New Year has an exam', async ({ page }) => {
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'climb_learner' } }));
  const learner = learnerWith({ days: 100, acesADay: 4, lastDay: '2027-01-20' });
  const exams = [{ name: 'Anatomy final', date: '2026-12-29' }];
  await page.route('**/api/v1/me/aces', (route) => route.fulfill({ json: { ...learner, exams } }));
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/wins');
  const card = page.getByRole('region', { name: 'Your climb' });
  const row = card.getByRole('slider');
  await expect(card.getByRole('status')).toContainText('since Oct');
  const top = await topInCard(row);
  await row.press('ArrowLeft');
  await row.press('ArrowLeft');
  await expect(card.getByRole('status')).toContainText('Dec 21, 2026 to Jan 3 Anatomy final');
  expect(await topInCard(row)).toBe(top);
});

test('the words of Jinx and Remi stay in their panels and beside the characters at every text size', async ({
  page,
}) => {
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route('**/api/v1/me', (route) => route.fulfill({ json: { username: 'climb_learner' } }));
  const longestMemory = { question: 'What does a primary key do?', days: 1460 };
  const bestJoker = { ...semester.bestJoker, caughtOn: '2025-11-28', daysBetweenReviews: 1041 };
  await page.route('**/api/v1/me/aces', (route) => route.fulfill({ json: { ...semester, bestJoker, longestMemory } }));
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
