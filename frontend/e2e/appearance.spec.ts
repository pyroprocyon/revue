import { randomUUID } from 'node:crypto';
import { test, expect, registrationHeaders, iconAndLabelOffsetBelowMiddle, PASSWORD } from './fixtures';

test('the page head applies the device appearance before any app script runs', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.route(/\.js$/, (route) => route.abort());
  await page.goto('/');
  const root = page.locator('html');
  const themeColor = page.locator('meta[name="theme-color"]');
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(themeColor).toHaveAttribute('content', '#141416');
  await expect(page.locator('meta[name="darkreader-lock"]')).toHaveCount(1);
  await expect(page.locator('#root > .crawler-text')).toHaveCount(1);

  await page.emulateMedia({ colorScheme: 'light' });
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(themeColor).toHaveAttribute('content', '#ffffff');
});

test('the landing menu and desktop header share one appearance choice for this device', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 390, height: 763 });
  await page.goto('/');
  const root = page.locator('html');
  const menu = page.getByRole('navigation', { name: 'Menu' });
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const menuChoice = menu.getByRole('group', { name: 'Appearance' });
  await expect(menuChoice.getByRole('radio', { name: 'System' })).toBeChecked();
  expect(Math.abs(await iconAndLabelOffsetBelowMiddle(menuChoice.locator('label').first()))).toBeLessThanOrEqual(1);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#ffffff');
  await menuChoice.getByText('Dark', { exact: true }).click();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(menu).toBeVisible();

  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.setViewportSize({ width: 1280, height: 800 });
  const appearance = page.getByRole('button', { name: 'Appearance', exact: true });
  await appearance.click();
  const panelChoice = page.getByRole('group', { name: 'Appearance' });
  await expect(panelChoice.getByRole('radio', { name: 'Dark' })).toBeChecked();
  await panelChoice.getByText('Light', { exact: true }).click();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.keyboard.press('Escape');
  await expect(panelChoice).toBeHidden();
  await expect(appearance).toBeFocused();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(root).toHaveAttribute('data-theme', 'light');
});

test('Account keeps the appearance chosen on this device', async ({ page, pilot }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const headers = await registrationHeaders(page.request, pilot.origin);
  const registration = await page.request.post(`${pilot.origin}/api/v1/auth/register`, {
    form: { username: `look_${randomUUID().slice(0, 16)}`, password: PASSWORD },
    headers,
  });
  await expect(registration).toBeOK();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/account');
  const root = page.locator('html');
  const row = page.getByRole('button', { name: 'Appearance' });
  await expect(row).toHaveAccessibleDescription('System');
  await row.click();
  const choice = page.getByRole('group', { name: 'Appearance' });
  await expect(choice).toHaveAccessibleDescription('System matches this device.');
  await expect(choice.getByRole('radio', { name: 'System' })).toBeChecked();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  const options = await choice
    .locator('label')
    .evaluateAll((labels) =>
      labels.map((label) => ({ top: label.getBoundingClientRect().top, fits: label.scrollWidth <= label.clientWidth })),
    );
  expect(new Set(options.map(({ top }) => top)).size).toBe(1);
  expect(options.every(({ fits }) => fits)).toBe(true);
  expect(Math.abs(await iconAndLabelOffsetBelowMiddle(choice.locator('label').first()))).toBeLessThanOrEqual(1);

  await choice.getByRole('radio', { name: 'System' }).press('ArrowRight');
  await expect(choice.getByRole('radio', { name: 'Light' })).toBeChecked();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(row).toHaveAccessibleDescription('Light');
  await page.reload();
  await expect(row).toHaveAccessibleDescription('Light');
  await row.click();
  await expect(choice.getByRole('radio', { name: 'Light' })).toBeChecked();
  await expect(root).toHaveAttribute('data-theme', 'light');
});
