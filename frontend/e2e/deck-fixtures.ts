import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, registrationHeaders } from './fixtures';

export async function registerDeckLearner(page: Page, origin: string) {
  const headers = await registrationHeaders(page.request, origin);
  const username = `deck_${randomUUID().slice(0, 16)}`;
  const registration = await page.request.post(`${origin}/api/v1/auth/register`, {
    form: { username, password: 'kanjii' },
    headers,
  });
  await expect(registration).toBeOK();
  return username;
}

export async function addCard(page: Page, question: string, answer: string) {
  await page.getByLabel('Question', { exact: true }).fill(question);
  await page.getByLabel('Answer', { exact: true }).fill(answer);
  await page.getByRole('button', { name: 'Save card', exact: true }).click();
  await expect(page.getByText(question, { exact: true })).toBeVisible();
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('');
}

export async function createDeckWithCard(page: Page, title: string, question: string, answer: string) {
  await page.goto('/library/decks/new');
  await page.getByLabel('Name', { exact: true }).fill(title);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await addCard(page, question, answer);
  await page.getByRole('button', { name: 'Close new card editor', exact: true }).click();
}

export async function seedActionDecks(page: Page, origin: string) {
  await registerDeckLearner(page, origin);
  const csrf = await (await page.request.get('/api/v1/auth/csrf')).json();
  const headers = { [csrf.headerName]: csrf.token };
  const titles = ['Philippine geography', 'Statistics basics', 'Cell structure and transport'];
  for (const title of titles) {
    expect((await page.request.post('/api/v1/decks', { headers, data: { title } })).status()).toBe(201);
  }
  await page.goto('/library');
}
