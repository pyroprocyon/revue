import { act } from '@testing-library/react';
import { vi } from 'vitest';

type Options = {
  sitekey: string;
  size: string;
  callback: (token: string) => void;
  'expired-callback': () => void;
  'timeout-callback': () => void;
  'before-interactive-callback': () => void;
  'after-interactive-callback': () => void;
  'unsupported-callback': () => void;
  'error-callback': (code: string) => unknown;
};

const scriptSelector = 'script[src^="https://challenges.cloudflare.com/"]';

/** Plays Cloudflare's script. The page keeps the first one it loads, so every test in a file shares it. */
export const fakeTurnstile = {
  render: vi.fn((_place: HTMLElement, _options: Options) => `widget-${fakeTurnstile.render.mock.calls.length}`),
  reset: vi.fn(),
  remove: vi.fn(),
};

export function clearFakeTurnstile() {
  fakeTurnstile.render.mockClear();
  fakeTurnstile.reset.mockClear();
  fakeTurnstile.remove.mockClear();
}

export const cloudflareScript = () => document.querySelector<HTMLScriptElement>(scriptSelector);

/** Lets a script request that is still waiting finish. A page that already has the script asks for none. */
export async function finishCloudflareScript() {
  window.turnstile = fakeTurnstile as unknown as typeof window.turnstile;
  await act(async () => {
    cloudflareScript()?.dispatchEvent(new Event('load'));
  });
}

export function newestWidget(): Options {
  const call = fakeTurnstile.render.mock.lastCall;
  if (!call) throw new Error('The page drew no security check');
  return call[1];
}

/** Makes the newest widget report something, as Cloudflare's script does. */
export async function widgetReports(report: (widget: Options) => void) {
  await act(async () => report(newestWidget()));
}

export const widgetPasses = (token: string) => widgetReports((widget) => widget.callback(token));
