import { randomUUID } from 'node:crypto';
import { expect } from './fixtures';

export async function signup(page: import('@playwright/test').Page, signupUrl: string) {
  await page.goto(signupUrl);
  await page.getByLabel('Username', { exact: true }).fill(`review_${randomUUID().slice(0, 16)}`);
  await page.getByLabel('Password', { exact: true }).fill('kanjii');
  await page.getByLabel('Confirm password', { exact: true }).fill('kanjii');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole('heading', { name: 'No cards to review yet' })).toBeVisible();
}
