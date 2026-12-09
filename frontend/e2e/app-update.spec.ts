import { test, expect } from './fixtures';

test('an open page loads a newer server build when the next page reveals it, once per build', async ({ page }) => {
  let serverBuild: string | undefined;
  await page.route('**/api/**', async (route) => {
    const response = await route.fetch();
    const headers = serverBuild ? { ...response.headers(), 'x-revue-build': serverBuild } : response.headers();
    await route.fulfill({ response, headers });
  });
  const pageLoads: string[] = [];
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      pageLoads.push(new URL(request.url()).pathname);
    }
  });
  const preview = page.getByRole('heading', { name: 'Philippine History', exact: true });
  const tryTrial = page.getByRole('link', { name: 'Try 5 cards', exact: true });
  const firstQuestion = page.getByRole('button', { name: 'Show answer', exact: true });

  await page.goto('/sets/philippine-history');
  await expect(tryTrial).toBeVisible();
  serverBuild = 'ffffffffffffffff';
  await tryTrial.click();
  await expect.poll(() => pageLoads).toEqual(['/sets/philippine-history', '/sets/philippine-history/try']);
  await expect(firstQuestion).toBeVisible();

  await page.getByRole('button', { name: 'Exit trial' }).click();
  await expect(preview).toBeVisible();
  await tryTrial.click();
  await expect(firstQuestion).toBeVisible();
  expect(pageLoads).toHaveLength(2);
});

test('API answers, refusals included, name the build of the page the server sends', async ({ page }) => {
  await page.goto('/sets/philippine-history');
  const pageBuild = await page.locator('meta[name="revue-build"]').getAttribute('content');
  expect(pageBuild).toMatch(/^[0-9a-f]{16}$/);

  const refusal = await page.request.get('/api/v1/me');
  expect(refusal.status()).toBe(401);
  expect(refusal.headers()['x-revue-build']).toBe(pageBuild);
  expect((await page.request.get('/today')).headers()['x-revue-build']).toBeUndefined();
});
