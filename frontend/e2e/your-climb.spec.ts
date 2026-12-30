import { test, expect, addDeck, daysAfter, registerLearner } from './fixtures';

const today = '2026-12-16';

type Study = Readonly<{ days: number; acesADay: number; cardsStarted?: number }>;

/** A learner who made Aces every day but one a week, except for 12 days in the middle. */
function learnerWith({ days, acesADay, cardsStarted }: Study) {
  const climb = Array.from({ length: days }, (_, index) => ({ day: daysAfter(today, index - days + 1), index }))
    .filter(({ index }) => days < 30 || (index % 7 !== 3 && Math.abs(index - days / 2) > 6))
    .map(({ day }) => ({ day, ratings: 40, goodOrEasy: 30, newCards: 10, newAces: acesADay }));
  const count = climb.length * acesADay;
  const milestones = [1, 25, 100, 500, 1000, 2500, 4000, 5000, 7500, 10_000].filter((aces) => aces <= count);
  return {
    today,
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
            { name: 'Medical-Surgical Nursing 2 with Community Health practicum final', date: daysAfter(today, -40) },
            { name: 'Pharmacology midterm', date: daysAfter(today, -39) },
          ],
  };
}

const semester = learnerWith({ days: 136, acesADay: 5 });
const learners = {
  'first day': learnerWith({ days: 1, acesADay: 0 }),
  'four days': learnerWith({ days: 4, acesADay: 0 }),
  'few Aces': learnerWith({ days: 12, acesADay: 2 }),
  semester,
  'four busy years': learnerWith({ days: 1460, acesADay: 95 }),
  finished: { ...semester, cardsStarted: semester.count, climb: semester.climb.map((day) => ({ ...day, newAces: 0 })) },
};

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
  await expect(readout).toContainText('in the last 30 days');
  expect(reads, 'Wins uses the counts that loaded as the pointer reached the link').toBe(1);
  await expect(card, 'the page scrolls to a card that starts low').toBeInViewport({ ratio: 1 });
  const title = (await page.getByRole('heading', { level: 1, name: 'Wins' }).boundingBox())!;
  const wideCard = (await card.boundingBox())!;
  expect(wideCard.y, 'below the title that stays').toBeGreaterThan(title.y + title.height);
  const change = (await card.locator('.climb-change').boundingBox())!;
  const spaceOnTheRight = wideCard.x + wideCard.width - (change.x + change.width);
  expect(spaceOnTheRight, 'the arrow stays on the right side of a wide card').toBeLessThan(64);

  await card.getByRole('slider').press('Home');
  await expect(readout).toContainText('Aug 3 to 9');
  await card.getByRole('button', { name: 'Close' }).click();
  await expect(card.getByRole('slider')).toBeFocused();
  await expect(readout).toContainText('in the last 30 days');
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
        return text.getBoundingClientRect();
      };
      const boxes = (selector: string) =>
        [...element.querySelectorAll(selector)].filter((word) => word.textContent.trim()).map(boxOf);
      const cross = (one: DOMRect, other: DOMRect, inside = 1) =>
        one.left + inside < other.right &&
        other.left + inside < one.right &&
        one.top + inside < other.bottom &&
        other.top + inside < one.bottom;
      const words = boxes('h3, .climb-back, .climb-read b, .climb-read span:not(:has(*)), .climb-row-name, text');
      const numbers = boxes('.climb-count');
      const dates = boxes('.climb-axis');
      const [rowName] = boxes('.climb-row-name');
      const cards = [...element.querySelectorAll('.climb-paper, .climb-count')].map((part) =>
        part.getBoundingClientRect(),
      );
      const touching = (line: DOMRect[]) =>
        line.filter((box, index) => line.slice(index + 1).some((other) => cross(box, other))).length;
      const [gain] = boxes('.climb-gain > span:first-child');
      const change = boxes('.climb-change > *');
      const [goal] = boxes('.climb-count[data-goal]');
      const said = [
        ...change,
        ...boxes('.climb-gain > span:first-child, .climb-gain-more > *, .climb-first-words > *'),
      ];
      return {
        outside: words.filter((box) => box.left < edge.left || box.right > edge.right).length,
        touchingNumbers: touching(numbers),
        touchingDates: touching(dates),
        overTheRowName: cards.filter((box) => cross(box, rowName, 2)).length,
        gainOverChange: gain ? change.filter((box) => cross(gain, box)).length : 0,
        overTheGoal: goal ? said.filter((box) => cross(goal, box)).length : 0,
      };
    });
  const fits = {
    outside: 0,
    touchingNumbers: 0,
    touchingDates: 0,
    overTheRowName: 0,
    gainOverChange: 0,
    overTheGoal: 0,
  };
  // Both in one read, because the page can still be scrolling to the focused row.
  const rowTop = () =>
    row.evaluate((element) =>
      Math.round(element.getBoundingClientRect().top - element.closest('section')!.getBoundingClientRect().top),
    );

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
      await row.press('End');
      await expect.poll(crowding, context).toEqual(fits);
      expect(await pageWidth(), context).toBe(width);
      const top = await rowTop();
      const steps = Number(await row.getAttribute('aria-valuemax')) - 1;
      for (let step = 0; step < Math.min(steps, 5); step++) {
        await row.press('ArrowLeft');
        await expect.poll(crowding, `${context}, ${step + 1} back`).toEqual(fits);
        if (text === '100%') expect(await rowTop(), `the row stays under the finger: ${context}`).toBe(top);
      }
    }
  }

  aces = semester;
  await page.setViewportSize({ width: 390, height: 763 });
  await page.goto('/wins#your-climb');
  await page.reload();
  await expect(readout).toContainText('in the last 30 days');
  const { x, y, width, height } = (await row.boundingBox())!;
  await page.mouse.move(x + width - 30, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2, y + height / 2, { steps: 6 });
  await expect(readout).not.toContainText('in the last 30 days');
  await page.mouse.up();
  await expect(card.getByRole('button', { name: 'Close' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(readout).toContainText('in the last 30 days');
});
