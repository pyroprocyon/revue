import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  clearFakeTurnstile,
  cloudflareScript,
  fakeTurnstile,
  finishCloudflareScript,
  newestWidget,
} from '../../../test/fakeTurnstile';

async function start() {
  const { startTurnstile } = await import('./turnstile');
  const onChange = vi.fn();
  const place = document.createElement('div');
  return { onChange, place, check: startTurnstile('site-key', { place, size: 'flexible', onChange }) };
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  clearFakeTurnstile();
});

afterEach(() => {
  vi.useRealTimers();
  cloudflareScript()?.remove();
  delete window.turnstile;
  delete document.documentElement.dataset.theme;
});

it('draws a box that shows only when the student must tap, in the page’s theme', async () => {
  document.documentElement.dataset.theme = 'dark';
  const { place } = await start();
  await finishCloudflareScript();

  expect(fakeTurnstile.render).toHaveBeenCalledExactlyOnceWith(
    place,
    expect.objectContaining({
      sitekey: 'site-key',
      appearance: 'interaction-only',
      theme: 'dark',
      language: 'en',
      size: 'flexible',
      'response-field': false,
    }),
  );
});

it('says so when the script is blocked, and asks for it again on the next start', async () => {
  const { check, onChange } = await start();
  cloudflareScript()?.dispatchEvent(new Event('error'));
  await vi.waitFor(() => expect(check.status()).toBe('failed'), { timeout: 20_000 });
  expect(onChange).toHaveBeenCalledOnce();
  expect(cloudflareScript()).toBeNull();

  await start();
  await finishCloudflareScript();
  expect(fakeTurnstile.render).toHaveBeenCalledOnce();
});

it('fails when a blocker answers with an empty script, or Cloudflare refuses to draw the box', async () => {
  const { check } = await start();
  cloudflareScript()?.dispatchEvent(new Event('load'));
  await vi.waitFor(() => expect(check.status()).toBe('failed'), { timeout: 20_000 });

  fakeTurnstile.render.mockImplementationOnce(() => {
    throw new Error('Invalid site key');
  });
  const { check: second } = await start();
  await finishCloudflareScript();
  expect(second.status()).toBe('failed');
});

it('counts two errors in a row as failed, and one before a token as nothing', async () => {
  const { check } = await start();
  await finishCloudflareScript();
  const widget = newestWidget();

  expect(widget['error-callback']('300030')).toBe(true);
  expect(check.status()).toBe('working');
  widget.callback('first-token');
  widget['error-callback']('300030');
  expect(check.status()).toBe('working');
  widget['error-callback']('300030');
  expect(check.status()).toBe('failed');
  widget.callback('late-token');
  expect(check.freshToken()).toBe('late-token');
});

it('fails at once on a wrong clock, which Turnstile never tries again', async () => {
  const { check } = await start();
  await finishCloudflareScript();
  newestWidget()['error-callback']('200100');
  expect(check.status()).toBe('failed');
});

it('replaces a token that is nearly five minutes old, spent or expired', async () => {
  const { check } = await start();
  await finishCloudflareScript();
  const widget = newestWidget();

  widget.callback('sleeping-phone');
  vi.setSystemTime(Date.now() + 269_000);
  expect(check.freshToken()).toBe('sleeping-phone');
  vi.setSystemTime(Date.now() + 1000);
  expect(check.freshToken()).toBeNull();
  expect(fakeTurnstile.reset).toHaveBeenCalledExactlyOnceWith('widget-1');

  widget.callback('spent');
  check.discardToken();
  expect(check.freshToken()).toBeNull();
  expect(fakeTurnstile.reset).toHaveBeenCalledTimes(2);

  widget.callback('expired');
  widget['expired-callback']();
  expect(check.freshToken()).toBeNull();
  check.discardToken();
  expect(fakeTurnstile.reset).toHaveBeenCalledTimes(2);
});

it('stays quiet after it is removed, even when the script arrives later', async () => {
  const { check, onChange } = await start();
  check.remove();
  await finishCloudflareScript();
  expect(fakeTurnstile.render).not.toHaveBeenCalled();
  expect(onChange).not.toHaveBeenCalled();
});
