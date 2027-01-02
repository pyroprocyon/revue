import { defineConfig } from '@playwright/test';

export default defineConfig({
  globalSetup: './e2e/build-test-image.ts',
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  testIgnore: [
    ...(process.env.REVUE_STARTUP_AUDIT === '1' ? [] : ['**/startup-audit.spec.ts']),
    ...(process.env.REVUE_CLOUDFLARE_CHECK === '1' ? [] : ['**/signup-check-cloudflare.spec.ts']),
    ...(process.env.REVUE_PAINT_AUDIT === '1' ? [] : ['**/paint-audit.spec.ts']),
  ],
  // GitHub splits the suite by test instead of by file, because decks.spec.ts alone holds a fifth of the tests.
  fullyParallel: process.env.CI === 'true',
  // On GitHub, Docker runs directly on the Linux host, so starting or stopping a container changes the host's network
  // interfaces. Every running Chromium then fails the connections it is opening with ERR_NETWORK_CHANGED. On December 20,
  // 2026, one worker that finished broke the other worker's test this way.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  // A passing test never waits for this limit. Between December 27, 2026 and January 2, 2027, tests ran past
  // 30 s ten times and past 60 s once in the local gate beside other sessions, and each stopped a push.
  timeout: 90_000,
  // A passing check never waits for this limit either. Playwright's own 5 s is too short here: on January 2, 2027, beside
  // other sessions, pages slowed down four times stood still for up to 36 s.
  expect: { timeout: 45_000 },
  reporter: [['list'], ['html', { open: 'never' }], ['junit', { outputFile: 'test-results/junit.xml' }]],
  use: {
    browserName: 'chromium',
    viewport: { width: 360, height: 800 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
