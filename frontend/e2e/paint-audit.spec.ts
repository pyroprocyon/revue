import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import type { Browser, BrowserContext, BrowserContextOptions, CDPSession, Page } from '@playwright/test';
import { expect, registrationHeaders, test } from './fixtures';

const traceEventNames = ['UpdateLayoutTree', 'Layout', 'PrePaint', 'Paint', 'RasterTask'] as const;
const traceCategories = 'devtools.timeline,disabled-by-default-devtools.timeline,cc,gpu';
const framesAfterContent = 10;
const contentTimeoutMs = 15_000;
const profile = {
  cpuSlowdown: 4,
  runs: runCountFromEnvironment(),
  colorScheme: colorSchemeFromEnvironment(),
  decks: 24,
  cardsPerDeck: 3,
};
const devices = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: {
    viewport: { width: 390, height: 763 },
    screen: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  },
} satisfies Record<string, BrowserContextOptions>;
const libraryTile = '[data-library-deck], .deck-carousel-card';
const tabs = [
  { name: 'Today', heading: 'Your review', content: 'main h2' },
  { name: 'Browse', heading: 'Reviewers', content: '.reviewer-collections' },
  { name: 'Account', heading: 'Your account', content: '.account-settings-group' },
  { name: 'Library', heading: 'Library', content: libraryTile },
];

type Storage = Awaited<ReturnType<BrowserContext['storageState']>>;
type DeviceName = keyof typeof devices;
type MeasuredEvent = (typeof traceEventNames)[number];
type TraceEvent = { name: string; ph: string; dur?: number; args?: { elementCount?: number } };
type Cost = Record<MeasuredEvent, number> & { styledElements: number };
type DeviceRun = { run: number; device: DeviceName; tabs: ({ tab: string } & Cost)[] };
type Tab = (typeof tabs)[number];

test.use({ trace: 'off', screenshot: 'off' });

test('reports tab-change style, paint and raster cost at 4x CPU', async ({ browser, pilot }, info) => {
  test.setTimeout(600_000);
  pilot.addSaveableSet();
  const storage = await seedLibrary(browser, pilot.origin);
  const runs: DeviceRun[] = [];
  for (let run = 0; run < profile.runs; run++) {
    const order: DeviceName[] = run % 2 === 0 ? ['desktop', 'phone'] : ['phone', 'desktop'];
    for (const device of order) {
      runs.push({ run, device, tabs: await measureTabChanges(browser, pilot.origin, storage, device) });
    }
  }
  expect(runs).toHaveLength(profile.runs * 2);

  const report = {
    browser: browser.version(),
    profile,
    tabs: tabs.map(({ name }) => name),
    medianOfRunTotals: { desktop: medianOfRunTotals(runs, 'desktop'), phone: medianOfRunTotals(runs, 'phone') },
    runs,
  };
  const destination = process.env.REVUE_PAINT_REPORT_DIR;
  const reportPath = destination ? resolve(destination, 'paint-tabs.json') : info.outputPath('paint-tabs.json');
  const temporaryReport = join(dirname(reportPath), `.paint-tabs-${randomUUID()}.tmp`);
  await mkdir(dirname(reportPath), { recursive: true });
  try {
    await writeFile(temporaryReport, JSON.stringify(report, null, 2) + '\n');
    await rename(temporaryReport, reportPath);
  } finally {
    await rm(temporaryReport, { force: true });
  }
  await info.attach('paint-tabs', { path: reportPath, contentType: 'application/json' });
  console.table(report.medianOfRunTotals);
  console.log(`Paint report saved to ${reportPath}`);
});

async function seedLibrary(browser: Browser, origin: string) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const headers = await registrationHeaders(page.request, origin);
    const username = `paint_${randomUUID().slice(0, 12)}`;
    const registration = await page.request.post(`${origin}/api/v1/auth/register`, {
      form: { username, password: randomUUID() },
      headers,
    });
    await expect(registration).toBeOK();
    const { headerName, token } = await (await page.request.get(`${origin}/api/v1/auth/csrf`)).json();
    const learnerHeaders = { [headerName]: token, 'X-Revue-Learner': username };
    for (let deck = 1; deck <= profile.decks; deck++) {
      const created = await page.request.post(`${origin}/api/v1/decks`, {
        headers: learnerHeaders,
        data: { title: `Paint audit deck ${deck}` },
      });
      expect(created.status()).toBe(201);
      const { id }: { id: string } = await created.json();
      const cards = Array.from({ length: profile.cardsPerDeck }, (_, card) => ({
        question: `Deck ${deck} question ${card + 1}`,
        answer: `Deck ${deck} answer ${card + 1}`,
      }));
      const imported = await page.request.post(`${origin}/api/v1/decks/${id}/import`, {
        headers: { ...learnerHeaders, 'Idempotency-Key': randomUUID() },
        data: { cards },
      });
      expect(imported.status()).toBe(201);
    }
    return await context.storageState();
  } finally {
    await context.close();
  }
}

async function measureTabChanges(browser: Browser, origin: string, storage: Storage, device: DeviceName) {
  const context = await browser.newContext({
    ...devices[device],
    baseURL: origin,
    colorScheme: profile.colorScheme,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    storageState: storage,
  });
  try {
    const page = await context.newPage();
    await page.goto('/library');
    await expect(page.locator(libraryTile).first()).toBeVisible({ timeout: contentTimeoutMs });
    await page.waitForLoadState('networkidle');
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpuSlowdown });
    const costs = [];
    for (const tab of tabs) {
      const events = await traceDuring(cdp, () => openTab(page, device, tab));
      costs.push({ tab: tab.name, ...costOf(events) });
    }
    return costs;
  } finally {
    await context.close();
  }
}

async function openTab(page: Page, device: DeviceName, tab: Tab) {
  const link = page
    .getByRole('navigation', { name: 'Your workspace' })
    .getByRole('link', { name: tab.name, exact: true });
  await (device === 'phone' ? link.tap() : link.click());
  await expect(page.getByRole('heading', { level: 1, name: tab.heading, exact: true })).toBeVisible();
  await expect(page.locator(tab.content).first()).toBeVisible({ timeout: contentTimeoutMs });
  await page.evaluate(async (frames) => {
    for (let frame = 0; frame < frames; frame++) {
      await new Promise<number>((resolve) => requestAnimationFrame(resolve));
    }
  }, framesAfterContent);
}

async function traceDuring(cdp: CDPSession, action: () => Promise<void>) {
  const events: TraceEvent[] = [];
  const collect = ({ value }: { value: object[] }) => events.push(...(value as TraceEvent[]));
  const complete = new Promise<{ dataLossOccurred: boolean }>((resolve) =>
    cdp.once('Tracing.tracingComplete', resolve),
  );
  cdp.on('Tracing.dataCollected', collect);
  await cdp.send('Tracing.start', { categories: traceCategories, transferMode: 'ReportEvents' });
  await action();
  await cdp.send('Tracing.end');
  const { dataLossOccurred } = await complete;
  cdp.off('Tracing.dataCollected', collect);
  if (dataLossOccurred) throw new Error('Chromium dropped trace events, so this tab change would be undercounted');
  return events;
}

function runCountFromEnvironment() {
  const value = process.env.REVUE_PAINT_RUNS ?? '7';
  const runs = Number(value);
  if (!Number.isInteger(runs) || runs < 1) {
    throw new Error(`REVUE_PAINT_RUNS must be a positive whole number, not "${value}"`);
  }
  return runs;
}

function colorSchemeFromEnvironment(): 'light' | 'dark' {
  const value = process.env.REVUE_PAINT_COLOR_SCHEME ?? 'light';
  if (value !== 'light' && value !== 'dark') {
    throw new Error(`REVUE_PAINT_COLOR_SCHEME must be light or dark, not "${value}"`);
  }
  return value;
}

function emptyCost(): Cost {
  return { UpdateLayoutTree: 0, Layout: 0, PrePaint: 0, Paint: 0, RasterTask: 0, styledElements: 0 };
}

function isMeasured(name: string): name is MeasuredEvent {
  return (traceEventNames as readonly string[]).includes(name);
}

function costOf(events: TraceEvent[]) {
  const cost = emptyCost();
  for (const event of events) {
    if (event.ph !== 'X' || !isMeasured(event.name)) continue;
    cost[event.name] += (event.dur ?? 0) / 1000;
    if (event.name === 'UpdateLayoutTree') cost.styledElements += event.args?.elementCount ?? 0;
  }
  return cost;
}

function medianOfRunTotals(runs: DeviceRun[], device: DeviceName) {
  const totals = runs
    .filter((run) => run.device === device)
    .map((run) => {
      const total = emptyCost();
      for (const tab of run.tabs) {
        for (const name of traceEventNames) total[name] += tab[name];
        total.styledElements += tab.styledElements;
      }
      return total;
    });
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const result = emptyCost();
  for (const name of Object.keys(result) as (keyof Cost)[]) {
    result[name] = Number(median(totals.map((total) => total[name])).toFixed(1));
  }
  return result;
}
