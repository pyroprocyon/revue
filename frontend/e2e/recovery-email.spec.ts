import { randomUUID } from 'node:crypto';
import { test, expect, registrationHeaders, PASSWORD } from './fixtures';

test('a learner confirms a recovery email with the emailed code', async ({ page, pilot }) => {
  const username = `email_${randomUUID().slice(0, 12)}`;
  const address = `${username}@example.com`;
  const registered = await page.request.post('/api/v1/auth/register', {
    form: { username, password: PASSWORD },
    headers: await registrationHeaders(page.request),
  });
  await expect(registered).toBeOK();
  const { headerName, token } = await (await page.request.get('/api/v1/auth/csrf')).json();
  const headers = { [headerName]: token, 'X-Revue-Learner': username };

  const proposed = await page.request.post('/api/v1/me/email', {
    form: { password: PASSWORD, email: address },
    headers,
  });

  expect(proposed.status()).toBe(202);
  await expect.poll(() => pilot.emailsTo(address).length).toBe(1);
  const code = /^\d{8}$/m.exec(pilot.emailsTo(address)[0]!.text)?.[0] ?? '';
  const confirmed = await page.request.post('/api/v1/me/email/confirm', { form: { code }, headers });
  await expect(confirmed).toBeOK();
  expect(await confirmed.json()).toEqual({ available: true, verified: address, waiting: null });
});
