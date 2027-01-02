import {
  test as base,
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
  type WorkerInfo,
} from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { assertPrebuiltTestImageAllowed, leaseTestImage } from './build-test-image';
import { SESSION_FRESH_MS } from '../src/features/account/presentation/confirmedProfile';
import { DELETION_TOAST_MS } from '../src/features/catalog/application/decks';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const PILOT_INVITE_CODE = 'synthetic-pilot-invite';
// Synthetic credentials exist only in the disposable test database.
export const PASSWORD = 'kanji-ok';
const ROOM_FOR_EVERY_TEST = 100_000;
const saveableSets = {
  primary: { key: 'published-test-set', title: 'Published test set', cardKey: 'published-test-card' },
  secondary: { key: 'second-test-set', title: 'Second test reviewer', cardKey: 'second-test-card' },
  retirement: { key: 'retirement-test-set', title: 'Test reviewer to retire', cardKey: 'retirement-test-card' },
};
const PRINT_INBOX = `fetch('http://127.0.0.1:8025/messages').then((response) => response.text()).then(console.log)`;
type SaveableSet = keyof typeof saveableSets;
type PilotApp = {
  origin: string;
  signupUrl: string;
  addSaveableSet: (variant?: SaveableSet) => void;
  retireTestSet: () => void;
  /** Moves a learner's exams back, because the API refuses a new exam in the past. */
  moveExamBack: (username: string, days: number) => void;
  /** Moves a learner's ratings back, because the API only takes today's. */
  moveRatingsBack: (username: string, days: number) => void;
  /** Ends a learner's seven days now. */
  passDeletionDeadline: (username: string) => void;
  /** Pauses signup or leaves only some places. An empty limit opens it with room for every test. */
  limitSignup: (limit: { paused?: boolean; places?: number }) => void;
  /** The emails the app sent to one address, newest first. */
  emailsTo: (address: string) => { subject: string; text: string }[];
  /** The stored practice log of one deck, in the order it was written. */
  practiceLog: (deckId: string) => string[];
  addLinkTag: (tag: string) => void;
  /** The stored totals of one link tag, as "step reviewer total". */
  funnelTotals: (tag: string) => string[];
};
type TestImage = { image: string; owner: string };

type WorkerFixtures = { appImage: TestImage; signupCheck: 'on' | 'off'; pilot: PilotApp };

export const test = base.extend<object, WorkerFixtures>({
  signupCheck: ['off', { scope: 'worker', option: true }],
  appImage: [
    async ({ browserName }, provide) => {
      const prebuiltImage = process.env.REVUE_APP_IMAGE;
      const owner = process.env.REVUE_E2E_OWNER;
      if (prebuiltImage && owner) {
        assertPrebuiltTestImageAllowed();
        await provide({ image: prebuiltImage, owner });
        return;
      }

      const lease = await leaseTestImage(browserName);
      try {
        await provide(lease);
      } finally {
        await lease.release();
      }
    },
    { scope: 'worker', timeout: 600_000 },
  ],
  pilot: [
    async ({ appImage, browserName, signupCheck }, provide, worker) => {
      const project = `revue-e2e-${browserName}-${randomUUID().slice(0, 12)}`;
      const environment = {
        ...process.env,
        REVUE_APP_IMAGE: appImage.image,
        REVUE_E2E_OWNER: appImage.owner,
        REVUE_E2E_PILOT_INVITE_CODE: PILOT_INVITE_CODE,
        REVUE_E2E_SIGNUP_CHECK: signupCheck,
        REVUE_E2E_DB_PASSWORD: randomBytes(32).toString('base64url'),
        REVUE_E2E_APP_PORT: String(await freeAppPort()),
      };
      mkdirSync(worker.project.outputDir, { recursive: true });
      const log = join(worker.project.outputDir, `${project}.log`);

      function compose(args: string[], input?: string): string {
        try {
          return execFileSync(
            'docker',
            ['compose', '--file', 'frontend/e2e/compose.yaml', '--project-name', project, ...args],
            {
              cwd: ROOT,
              env: environment,
              input,
              encoding: 'utf8',
              timeout: 600_000,
              maxBuffer: 10 * 1024 * 1024,
            },
          );
        } catch (error) {
          if (error instanceof Error && 'output' in error) appendFileSync(log, String(error.output));
          throw new Error(`Disposable E2E stack failed. See ${log}`, { cause: error });
        }
      }

      let servesTests = false;

      /**
       * Gives the test back the time this step took. On January 1, 2027, one database step waited 32 seconds for Docker on
       * a busy computer, so a test whose page had answered every check ran out of time.
       */
      function composeDuringTest(args: string[], input?: string) {
        const start = performance.now();
        try {
          return compose(args, input);
        } finally {
          // While the stack starts, the running time limit is the stack's own, and this would shorten it.
          if (servesTests && test.info().timeout > 0) {
            test.setTimeout(test.info().timeout + Math.ceil(performance.now() - start));
          }
        }
      }

      try {
        appendFileSync(log, compose(['up', '--no-build', '--detach', '--wait', '--wait-timeout', '120']));
        const address = compose(['port', 'app', '8080']).trim();
        if (!/^127\.0\.0\.1:\d+$/.test(address)) throw new Error('E2E app must bind only to loopback');
        const origin = `http://${address}`;
        appendFileSync(log, `\n${new Date().toISOString()} waiting for the starter catalog at ${origin}\n`);
        const readiness = await waitForStarterCatalog(origin);
        appendFileSync(log, `${new Date().toISOString()} ${readiness.ready ? 'ready' : 'not ready'}\n`);
        appendFileSync(log, `${readiness.history.join('\n')}\n`);
        if (!readiness.ready) {
          appendFileSync(log, stackState(address));
          throw new Error(
            `The app at ${origin} did not serve the starter catalog within ${READINESS_TIMEOUT_MS / 1000} s. ` +
              `Probe results: ${readiness.history.join('; ')}. Stack state and logs: ${log}`,
          );
        }

        const addedSets = new Set<string>();

        function fixtureSql(sql: string, variables: string[]) {
          return composeDuringTest(
            [
              'exec',
              '-T',
              'db',
              'psql',
              '-U',
              'e2e',
              '-d',
              'e2e',
              '-v',
              'ON_ERROR_STOP=1',
              ...variables.flatMap((variable) => ['-v', variable]),
            ],
            sql,
          );
        }

        function limitSignup({ paused = false, places = ROOM_FOR_EVERY_TEST }: { paused?: boolean; places?: number }) {
          fixtureSql(
            `update signup_settings
             set paused = :'paused', account_cap = (select count(*) from users) + :'places'::integer;`,
            [`paused=${paused}`, `places=${places}`],
          );
        }
        limitSignup({});

        servesTests = true;
        await provide({
          origin,
          limitSignup,
          signupUrl: `${origin}/register`,
          emailsTo(address) {
            const messages: { to: string; subject: string; text: string }[] = JSON.parse(
              composeDuringTest(['exec', '-T', 'inbox', 'node', '-e', PRINT_INBOX]),
            );
            return messages.filter(({ to }) => to === address);
          },
          addSaveableSet(variant = 'primary') {
            const { key, title, cardKey } = saveableSets[variant];
            if (addedSets.has(key)) return;
            fixtureSql(
              `
            insert into sets(set_key,title,description,publisher_name,subject,save_allowed,created_at,updated_at)
            values (:'set_key',:'set_title','A test publication.','Revue','History',true,now(),now())
            on conflict (set_key) do nothing;
            insert into cards(set_id,content_key,position,question,answer,explanation,source,created_at,updated_at)
            select id,:'card_key',0,'Test question','Test answer','','',now(),now()
            from sets where set_key = :'set_key'
            on conflict (content_key) do nothing;
          `,
              [`set_key=${key}`, `set_title=${title}`, `card_key=${cardKey}`],
            );
            addedSets.add(key);
          },
          practiceLog(deckId) {
            const rows = fixtureSql(
              String.raw`
            \set QUIET on
            \pset format unaligned
            \pset tuples_only on
            select concat_ws(' ', c.question, p.outcome, 'v' || p.content_version,
              case when p.reveal_ms > 0 then 'timed' end, case when p.answer_typed then 'typed' end)
            from practice_reveals p join cards c on c.id = p.card_id
            where c.deck_id = :'deck_id' order by p.id;
          `,
              [`deck_id=${deckId}`],
            );
            return rows.split('\n').filter(Boolean);
          },
          addLinkTag(tag) {
            fixtureSql("insert into link_tags (tag) values (:'tag');", [`tag=${tag}`]);
          },
          funnelTotals(tag) {
            const rows = fixtureSql(
              String.raw`
            \set QUIET on
            \pset format unaligned
            \pset tuples_only on
            select concat_ws(' ', step, reviewer, sum(total)) from funnel_totals
            where tag = :'tag' group by step, reviewer order by step;
          `,
              [`tag=${tag}`],
            );
            return rows.split('\n').filter(Boolean);
          },
          retireTestSet() {
            fixtureSql("update sets set retired_at = now() where set_key = :'set_key';", [
              `set_key=${saveableSets.retirement.key}`,
            ]);
          },
          passDeletionDeadline(username) {
            fixtureSql("update users set purge_after = now() where username = :'username';", [`username=${username}`]);
          },
          moveRatingsBack(username, days) {
            fixtureSql(
              `
            update review_logs set reviewed_at = reviewed_at - :'days'::integer * interval '1 day',
              local_review_date = local_review_date - :'days'::integer,
              recommended_review_date = recommended_review_date - :'days'::integer,
              next_review_date = next_review_date - :'days'::integer
            where user_id = (select id from users where username = :'username');
            update schedules set last_reviewed_at = last_reviewed_at - :'days'::integer * interval '1 day',
              recommended_review_date = recommended_review_date - :'days'::integer,
              next_review_date = next_review_date - :'days'::integer
            where user_id = (select id from users where username = :'username');
          `,
              [`username=${username}`, `days=${days}`],
            );
          },
          moveExamBack(username, days) {
            fixtureSql(
              `
            update exam_dates set exam_date = exam_date - :'days'::integer
            where user_id = (select id from users where username = :'username');
          `,
              [`username=${username}`, `days=${days}`],
            );
          },
        });
      } finally {
        try {
          appendFileSync(log, compose(['logs', '--no-color', '--tail', '150']));
        } finally {
          if (!runnerRemovesStack(worker)) compose(['down', '--volumes', '--remove-orphans']);
        }
      }

      function stackState(address: string) {
        const port = address.split(':')[1];
        return [
          commandOutputOrError(() => compose(['ps', '--all'])),
          commandOutputOrError(() =>
            execFileSync('ss', ['-tanp', `sport = :${port}`], { encoding: 'utf8', timeout: 10_000 }),
          ),
        ].join('\n');
      }
    },
    { scope: 'worker', timeout: 600_000 },
  ],
  baseURL: async ({ pilot }, provide) => {
    await provide(pilot.origin);
  },
});

/**
 * When Docker Engine runs directly on the Linux host, as in CI, starting or stopping a container and adding or removing
 * a Docker network change the host's network interfaces. Every running Chromium then fails the connections it is
 * opening with ERR_NETWORK_CHANGED. On December 20, 2026, the first CI worker to finish broke the other worker's
 * session check this way, so in CI the runner removes the first workers' stacks after the last test. Each failed test
 * starts another worker with its own stack. Those workers still remove theirs, so at most two stacks per worker run at
 * once.
 */
function runnerRemovesStack({ workerIndex, config }: WorkerInfo) {
  return process.env.REVUE_E2E_RUNNER_REMOVES_STACKS === '1' && workerIndex < config.workers;
}

/**
 * On December 12, 2026, Docker Desktop published container ports on 51327 to 64830, which overlaps the 32768 to 60999
 * range Linux gives outgoing connections in WSL. When its port was already in use in WSL, Docker Desktop logged "failed
 * to expose port" and still reported the port, so nothing answered there. Outgoing connections take ports only from
 * that range, so they never hold a port below 32768.
 */
const APP_PORTS = { first: 20_000, last: 32_767 };
const APP_PORT_TRIES = 20;

async function freeAppPort() {
  for (let attempt = 0; attempt < APP_PORT_TRIES; attempt++) {
    const port = randomInt(APP_PORTS.first, APP_PORTS.last + 1);
    if (await isFreeOnLoopback(port)) return port;
  }
  throw new Error(`No free loopback port from ${APP_PORTS.first} to ${APP_PORTS.last} after ${APP_PORT_TRIES} tries`);
}

function isFreeOnLoopback(port: number) {
  return new Promise<boolean>((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}

const READINESS_TIMEOUT_MS = 60_000;
const READINESS_INTERVAL_MS = 500;
const PROBE_TIMEOUT_MS = 2_000;

async function waitForStarterCatalog(origin: string) {
  const startedAt = Date.now();
  const probes: { secondsIn: number; result: string }[] = [];
  while (Date.now() - startedAt < READINESS_TIMEOUT_MS) {
    const probe = await probeStarterCatalog(origin);
    probes.push({ secondsIn: (Date.now() - startedAt) / 1000, result: probe.result });
    if (probe.ready) return { ready: true, history: summarizeProbes(probes) };
    await new Promise((resolve) => setTimeout(resolve, READINESS_INTERVAL_MS));
  }
  return { ready: false, history: summarizeProbes(probes) };
}

async function probeStarterCatalog(origin: string) {
  try {
    const response = await fetch(`${origin}/api/v1/public-sets`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
    const body = await response.text();
    const setCount = response.ok ? countSets(body) : undefined;
    const sets = setCount === undefined ? '' : `, ${setCount} sets`;
    return { ready: (setCount ?? 0) > 0, result: `HTTP ${response.status}, ${body.length} characters${sets}` };
  } catch (error) {
    return { ready: false, result: describeRequestError(error) };
  }
}

function countSets(body: string) {
  try {
    const sets: unknown = JSON.parse(body);
    return Array.isArray(sets) ? sets.length : undefined;
  } catch {
    return undefined;
  }
}

function describeRequestError(error: unknown) {
  if (!(error instanceof Error)) return String(error);
  const { cause } = error;
  if (cause instanceof Error && 'code' in cause) return `${String(cause.code)}: ${cause.message}`;
  return `${error.name}: ${error.message}`;
}

function summarizeProbes(probes: { secondsIn: number; result: string }[]) {
  const runs: { result: string; count: number; from: number; to: number }[] = [];
  for (const { secondsIn, result } of probes) {
    const last = runs.at(-1);
    if (last?.result === result) {
      last.count += 1;
      last.to = secondsIn;
    } else {
      runs.push({ result, count: 1, from: secondsIn, to: secondsIn });
    }
  }
  return runs.map(({ result, count, from, to }) => `${from.toFixed(1)}-${to.toFixed(1)} s: ${result} (${count}x)`);
}

function commandOutputOrError(run: () => string) {
  try {
    return run();
  } catch (error) {
    return `Diagnostic command failed: ${error instanceof Error ? error.message : String(error)}`;
  }
}

export async function registrationHeaders(request: APIRequestContext, origin = '') {
  const csrf = await request.get(`${origin}/api/v1/auth/csrf`);
  await expect(csrf).toBeOK();
  const { headerName, token } = await csrf.json();
  const headers = { [headerName]: token };
  const invite = await request.post(`${origin}/api/v1/auth/invite`, { form: { code: PILOT_INVITE_CODE }, headers });
  expect(invite.status()).toBe(204);
  return headers;
}

export async function openSignup(page: Page, signupUrl: string) {
  const origin = signupUrl.startsWith('/') ? '' : new URL(signupUrl).origin;
  await registrationHeaders(page.request, origin);
  await page.goto(signupUrl);
}

/** Signup asks for a recovery email first, because the test app can send one. */
export async function skipRecoveryEmail(page: Page) {
  await expect(page.getByRole('heading', { name: 'Add a recovery email' })).toBeVisible();
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
}

export async function codeSentTo(inbox: Pick<PilotApp, 'emailsTo'>, address: string) {
  await expect.poll(() => inbox.emailsTo(address).length, { timeout: 20_000 }).toBe(1);
  return /^\d{8}$/m.exec(inbox.emailsTo(address)[0]!.text)?.[0] ?? '';
}

/** 254 characters, the most the server accepts. */
export function longestAddress(start: string) {
  return `${start.padEnd(64, 'a')}@${`${'b'.repeat(62)}.`.repeat(2)}${'c'.repeat(60)}.co`;
}

export type Learner = { headers: Record<string, string>; today: string };

export async function registerLearner(page: Page, origin: string): Promise<Learner> {
  const username = `learner_${randomUUID().slice(0, 16)}`;
  const registration = await page.request.post(`${origin}/api/v1/auth/register`, {
    form: { username, password: PASSWORD },
    headers: await registrationHeaders(page.request, origin),
  });
  await expect(registration).toBeOK();
  const { headerName, token } = await (await page.request.get('/api/v1/auth/csrf')).json();
  const { today } = await (await page.request.get('/api/v1/me/exams')).json();
  return { headers: { [headerName]: token, 'X-Revue-Learner': username }, today };
}

export async function addDeck(page: Page, { headers }: Learner, title: string, cards: number) {
  const deck = await page.request.post('/api/v1/decks', { headers, data: { title } });
  expect(deck.status()).toBe(201);
  const { id }: { id: string } = await deck.json();
  const imported = await page.request.post(`/api/v1/decks/${id}/import`, {
    headers: { ...headers, 'Idempotency-Key': randomUUID() },
    data: {
      cards: Array.from({ length: cards }, (_, index) => ({ question: `${title} ${index + 1}?`, answer: 'Answer' })),
    },
  });
  expect(imported.status()).toBe(201);
  return id;
}

export function daysAfter(date: string, days: number) {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

export { expect } from '@playwright/test';

async function labelOffsetsBelowMiddle(control: Locator) {
  return control.evaluate(async (element) => {
    await document.fonts.ready;
    const label = document
      .createTreeWalker(element, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) => (node.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
      })
      .nextNode();
    if (!label?.parentElement) throw new Error('The control has no text label');
    const range = document.createRange();
    range.selectNodeContents(label);
    if (range.getClientRects().length > 1) throw new Error('The label wraps onto more than one line');
    const font = getComputedStyle(label.parentElement);
    const canvas = document.createElement('canvas').getContext('2d');
    if (!canvas) throw new Error('Canvas 2D is unavailable');
    canvas.font = `${font.fontWeight} ${font.fontSize} ${font.fontFamily}`;
    const letter = canvas.measureText('x');
    const baseline = range.getBoundingClientRect().top + letter.fontBoundingBoxAscent;
    const box = element.getBoundingClientRect();
    const borders = getComputedStyle(element);
    const faceTop = box.top + Number.parseFloat(borders.borderTopWidth);
    const faceBottom = box.bottom - Number.parseFloat(borders.borderBottomWidth);
    const faceMiddle = (faceTop + faceBottom) / 2;
    const icon = element.querySelector('svg')?.getBoundingClientRect();
    return {
      lowercase: baseline - letter.actualBoundingBoxAscent / 2 - faceMiddle,
      iconAndLabel: icon
        ? (icon.top + baseline + canvas.measureText('y').actualBoundingBoxDescent) / 2 - faceMiddle
        : null,
    };
  });
}

export async function openAnswerField(page: Page, press = (toggle: Locator) => toggle.click()) {
  const panel = page.locator('.review-draft-panel');
  if (!(await panel.evaluate((details) => (details as HTMLDetailsElement).open))) {
    await press(panel.locator('summary'));
  }
}

export async function lowercaseOffsetBelowMiddle(control: Locator) {
  return (await labelOffsetsBelowMiddle(control)).lowercase;
}

export async function iconAndLabelOffsetBelowMiddle(control: Locator) {
  const { iconAndLabel } = await labelOffsetsBelowMiddle(control);
  if (iconAndLabel === null) throw new Error('The control has no icon');
  return iconAndLabel;
}

/** A personal deck opens its settings from its name. */
export function deckNameButton(page: Page) {
  return page.getByRole('heading', { level: 1 }).getByRole('button');
}

/** Phones have no Select button. The menu of a held card, or a right-clicked one, opens the checklist with it selected. */
export async function selectFromCardMenu(page: Page, card = page.locator('[data-card-row]').first()) {
  await card.click({ button: 'right' });
  await page.getByRole('button', { name: 'Select more', exact: true }).click();
}

export async function openAccount(page: Page) {
  await page.getByRole('navigation', { name: 'Your workspace' }).getByRole('link', { name: 'Account' }).click();
}

export async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('region', { name: 'Sign out of Revue?' }).getByRole('button', { name: 'Sign out' }).click();
}

const CLOCK_STEP_MARGIN_MS = 5_000;

/**
 * Fixes the page clock past the window in which the app reuses its last session check, so returning to the tab checks
 * the session again. On December 9, 2026, the host clock stepped back by 0.5 to 1.6 seconds between a session check
 * and the next clock reading, which kept a fake time at exactly the window's end inside the window.
 */
export async function moveClockPastSessionReuse(page: Page) {
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(new Date(now + SESSION_FRESH_MS + CLOCK_STEP_MARGIN_MS));
}

/** Pauses an installed clock. It can only pause ahead of the page's time, which keeps running until the pause arrives. */
export async function pauseClock(page: Page) {
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + CLOCK_STEP_MARGIN_MS);
}

/**
 * A turning card moves its buttons. Playwright checks the target only when a press starts, so the release can miss the
 * button and the click does nothing. That matches a gate run on December 19, 2026, when Card details did not open.
 */
export async function waitForCardTurn(page: Page) {
  await page
    .locator('[data-card-frame]')
    .evaluate((card) => Promise.allSettled(card.getAnimations().map((animation) => animation.finished)));
}

/**
 * Pauses the motion that a press starts on an element as soon as it starts. Looking for it in a later step is too late
 * on a busy computer, because the motion has already ended.
 */
export async function pressAndPause(button: Locator, movingElement: string) {
  const motion = await button.evaluateHandle((_, selector) => {
    const starts = ['transitionrun', 'animationstart'] as const;
    const paused = new Promise<void>((resolve) => {
      const pause = ({ target }: Event) => {
        if (!(target instanceof Element) || !target.matches(selector)) return;
        for (const animation of target.getAnimations()) animation.pause();
        for (const start of starts) document.removeEventListener(start, pause);
        resolve();
      };
      for (const start of starts) document.addEventListener(start, pause);
    });
    return { paused };
  }, movingElement);
  await button.press('Enter');
  await motion.evaluate(({ paused }) => paused);
  await motion.dispose();
}

const RATINGS_FADE_MS = 300;

export async function revealAndCheckTapsOnMissed(page: Page) {
  return page.evaluate(async (fadeEnd) => {
    [...document.querySelectorAll('button')].find((button) => button.textContent?.includes('Show answer'))!.click();
    await Promise.resolve();
    const missed = [...document.querySelectorAll('.review-dock button')].find((button) =>
      button.textContent?.startsWith('Missed'),
    )!;
    const tapReaches = () => {
      const box = missed.getBoundingClientRect();
      return missed.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    };
    const animations = document.getAnimations();
    for (const animation of animations) {
      animation.pause();
      animation.currentTime = fadeEnd - 1;
    }
    const beforeFadeEnds = tapReaches();
    for (const animation of animations) animation.currentTime = fadeEnd + 1;
    return { beforeFadeEnds, afterFadeEnds: tapReaches() };
  }, RATINGS_FADE_MS);
}

export async function swipe(page: Page, on: Locator, distance: number) {
  const box = (await on.boundingBox())!;
  const at = (moved: number) => [{ x: box.x + 40, y: box.y + box.height / 2 + moved }];
  const touch = await page.context().newCDPSession(page);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let step = 1; step <= 6; step++)
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at((distance * step) / 6) });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await touch.detach();
}

/**
 * Messages leave by themselves after 6 seconds or more, so a longer wait can't show that Dismiss closed one. To show
 * that one never came, read count() once instead of waiting for it to reach 0.
 */
export const BEFORE_MESSAGE_LEAVES = { timeout: 5_000 };

/**
 * After a reload, the page counts Undo's 8 seconds from the deletion, so the time a busy computer spends loading is lost.
 * This answers every deck list as if each deletion had just happened.
 */
export async function restartDeckUndoOnReload(page: Page) {
  await page.context().route('**/api/v1/decks', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch().catch(() => null);
    // The page can close while a list is still loading. An error here would fail a test that already passed.
    if (!response) return route.abort().catch(() => undefined);
    if (!response.ok()) return route.fulfill({ response });
    const decks = await response.json();
    for (const deletion of decks.undoableDeletions ?? []) deletion.deletedAt = decks.serverTime;
    return route.fulfill({ response, json: decks });
  });
}

/**
 * Keeps a deck's Undo on pages opened after this, also after a reload. It leaves 8 seconds after the deletion, and on a
 * busy computer a test took longer than that to open a review. The server's own limit is 24 hours.
 */
export async function keepDeckUndo(page: Page, now = Date.now()) {
  await page.context().addInitScript(
    ({ fixedTime, undoMs }) => {
      Date.now = () => fixedTime;
      const startTimer = window.setTimeout.bind(window);
      const startUnlessUndoLeaves = (run: TimerHandler, wait?: number, ...rest: unknown[]) =>
        wait === undoMs ? 0 : startTimer(run, wait, ...rest);
      window.setTimeout = startUnlessUndoLeaves as typeof window.setTimeout;
    },
    { fixedTime: now, undoMs: DELETION_TOAST_MS },
  );
  await restartDeckUndoOnReload(page);
}

const WHEEL_EVENT_GAP_MS = 16;

/**
 * Each event carries its own time, because the app tells one swipe from the next by the pause between two events. On a
 * busy computer, the next frame came later than that pause, so one swipe moved two cards.
 */
export async function wheelSwipe(on: Locator, moves: Pick<WheelEventInit, 'deltaX' | 'deltaY'>[]) {
  await on.evaluate(
    async (element, { steps, gap }) => {
      const startedAt = performance.now();
      for (const [index, step] of steps.entries()) {
        const event = new WheelEvent('wheel', { ...step, bubbles: true, cancelable: true });
        Object.defineProperty(event, 'timeStamp', { value: startedAt + index * gap });
        element.dispatchEvent(event);
        await new Promise(requestAnimationFrame);
      }
    },
    { steps: moves, gap: WHEEL_EVENT_GAP_MS },
  );
}

type Point = Readonly<{ x: number; y: number }>;

const DOUBLE_TAP_GAP_SECONDS = 0.2;

/**
 * Both taps carry their own times, because the app tells a double tap by the time between them. On a busy computer, the
 * second of two plain taps came 618 ms after the first, so the app took it for a new tap.
 */
export async function doubleTap(page: Page, finger: Point, pageHasChanged: () => Promise<void>) {
  const touch = await page.context().newCDPSession(page);
  const tapAt = async (timestamp: number) => {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [finger], timestamp });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp });
  };
  const firstTap = Date.now() / 1000;
  await tapAt(firstTap);
  await pageHasChanged();
  await tapAt(firstTap + DOUBLE_TAP_GAP_SECONDS);
  await touch.detach();
}

export async function expectUnderFinger(controls: Locator, finger: Point) {
  await expect
    .poll(() =>
      controls.evaluateAll((elements, { x, y }) => {
        const touched = document.elementFromPoint(x, y);
        return elements.some((element) => element.contains(touched));
      }, finger),
    )
    .toBe(true);
}

export async function expectSheetToSettle(sheet: Locator) {
  await expect.poll(() => sheet.evaluate((dialog) => dialog.getAnimations({ subtree: true }).length)).toBe(0);
}
