import type { SignupCheckBox, SignupCheckStatus, SignupCheckWidget } from '../application/signupCheck';

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
/** Cloudflare refuses a token after five minutes. */
const OLDEST_TOKEN_MS = 4.5 * 60_000;
/** A wrong clock or an old cached check. It is the one error Turnstile never tries again by itself. */
const CLOCK_OR_CACHE_ERROR = '200100';

type Turnstile = {
  render: (place: HTMLElement, options: Record<string, unknown>) => string | null | undefined;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let script: Promise<Turnstile> | null = null;

function loadTurnstile(): Promise<Turnstile> {
  script ??= new Promise<Turnstile>((resolve, reject) => {
    const element = document.createElement('script');
    const fail = () => {
      script = null;
      element.remove();
      reject(new Error('Turnstile did not load'));
    };
    element.src = SCRIPT_URL;
    element.async = true;
    element.onload = () => (window.turnstile ? resolve(window.turnstile) : fail());
    element.onerror = fail;
    document.head.append(element);
  });
  return script;
}

export function startTurnstile(siteKey: string, { place, size, onChange }: SignupCheckBox): SignupCheckWidget {
  let status: SignupCheckStatus = 'working';
  let token: { value: string; receivedAt: number } | null = null;
  let errorsInARow = 0;
  let removed = false;
  let drawn: { turnstile: Turnstile; id: string } | null = null;

  function change(next: SignupCheckStatus) {
    if (removed) return;
    status = next;
    onChange();
  }

  function startOver() {
    token = null;
    change('working');
  }

  function draw(turnstile: Turnstile) {
    if (removed) return;
    const id = turnstile.render(place, {
      sitekey: siteKey,
      size,
      theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
      language: 'en',
      appearance: 'interaction-only',
      'response-field': false,
      callback: (value: string) => {
        errorsInARow = 0;
        token = { value, receivedAt: Date.now() };
        change('passed');
      },
      'expired-callback': startOver,
      'timeout-callback': startOver,
      'before-interactive-callback': () => change('needs-tap'),
      'after-interactive-callback': () => {
        if (status === 'needs-tap') change('working');
      },
      'unsupported-callback': () => change('unsupported'),
      // Turnstile throws an error that nothing handles.
      'error-callback': (code: unknown) => {
        errorsInARow++;
        change(errorsInARow > 1 || String(code) === CLOCK_OR_CACHE_ERROR ? 'failed' : 'working');
        return true;
      },
    });
    if (id) drawn = { turnstile, id };
    else change('failed');
  }

  function renew() {
    token = null;
    status = 'working';
    drawn?.turnstile.reset(drawn.id);
  }

  loadTurnstile()
    .then(draw)
    .catch(() => change('failed'));

  return {
    status: () => status,
    freshToken() {
      if (!token) return null;
      const age = Date.now() - token.receivedAt;
      if (age >= 0 && age < OLDEST_TOKEN_MS) return token.value;
      renew();
      return null;
    },
    discardToken() {
      if (token) renew();
    },
    remove() {
      removed = true;
      drawn?.turnstile.remove(drawn.id);
    },
  };
}
