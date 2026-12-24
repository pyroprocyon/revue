import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cloudflareRefusal, NETWORK_BUSY, NETWORK_DAY_LIMIT, seenText, spokenText } from '../../../test/networkLimits';
import { jsonResponse, renderApp } from '../../../test/renderApp';

const RESET = '/api/v1/auth/password-reset';
const NEW_PASSWORD = 'sampaguita garland';
const BAD_CODE = 'That code isn’t right or no longer works. Use the one in the newest email, or send a new code.';

type Answer = () => Response | Promise<Response>;
type Answers = { ask?: Answer; confirm?: Answer; token?: Answer };

const accepted: Answer = () => jsonResponse(202);
const changed: Answer = () => new Response(null, { status: 204 });
const lost: Answer = () => Promise.reject(new TypeError('Failed to fetch'));
const databaseWaking: Answer = () => new Response(null, { status: 503, headers: { 'Retry-After': '1' } });
const refuse = (status: number, type?: string, detail = 'Refused.', retryAfter?: number): Answer => {
  const headers = retryAfter === undefined ? undefined : { 'Retry-After': String(retryAfter) };
  return () => new Response(JSON.stringify({ type, detail }), { status, headers });
};
const DAY_LIMIT_TEXT =
  'Too many codes were asked for from your network today. Try another connection, such as mobile data or Wi-Fi, or come back after 8:00\u00a0AM tomorrow.';
const refusedForTheDay = refuse(429, NETWORK_DAY_LIMIT, '', 18 * 3600);
const emailOff = refuse(503, '/problems/email-unavailable');

function serve(answers: Answers = {}) {
  const fetcher = vi.fn(async (path: string, _init?: RequestInit) => {
    switch (path) {
      case RESET:
        return (answers.ask ?? accepted)();
      case `${RESET}/confirm`:
        return (answers.confirm ?? changed)();
      case '/api/v1/auth/csrf':
        if (answers.token) return answers.token();
        return jsonResponse(200, { token: 'token', headerName: 'X-XSRF-TOKEN', username: null });
      case '/api/v1/auth/session':
        return jsonResponse(200, { signedIn: false });
      default:
        return jsonResponse(404);
    }
  });
  vi.stubGlobal('fetch', fetcher);
  const sent = (path: string) =>
    fetcher.mock.calls
      .filter(([called, init]) => called === path && init?.method === 'POST')
      .map(([, init]) => Object.fromEntries(new URLSearchParams(init?.body as URLSearchParams)));
  return { answers, asked: () => sent(RESET), confirmed: () => sent(`${RESET}/confirm`) };
}

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const heading = (name: string) => screen.findByRole('heading', { name });
const button = (name: string) => screen.getByRole('button', { name });
const isUnavailable = (name: string) => button(name).getAttribute('aria-disabled') === 'true';
const problem = async () => (await screen.findByRole('alert')).textContent;
const aboutTheCode = () => document.getElementById(field('8-digit code').getAttribute('aria-describedby') ?? '');

const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });

async function press(name: string, role = 'button') {
  await act(async () => {
    fireEvent.click(screen.getByRole(role, { name }));
  });
}

async function askFor(name: string) {
  await heading('Forgot password?');
  type('Username or email', name);
  await press('Send code');
}

async function openCodePage(name = 'ana_reyes') {
  const app = renderApp('/forgot-password');
  await askFor(name);
  await heading('Change password');
  return app;
}

async function change(code = '48210937', password = NEW_PASSWORD) {
  type('8-digit code', code);
  type('New password', password);
  await press('Change');
}

async function passTime(milliseconds: number) {
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + milliseconds);
  await act(async () => {
    fireEvent.focus(window);
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('asking for a reset code', () => {
  it('takes the name typed at sign-in, and returns there with the new password saved', async () => {
    const server = serve();
    const { router } = renderApp('/sign-in?returnTo=%2Flibrary');
    fireEvent.change(await screen.findByLabelText('Username or email'), { target: { value: ' ana_reyes ' } });
    await press('Forgot password?', 'link');

    await heading('Forgot password?');
    expect(field('Username or email').value).toBe('ana_reyes');
    await press('Send code');
    await heading('Change password');
    expect(server.asked()).toEqual([{ name: 'ana_reyes' }]);
    expect(document.activeElement).toBe(field('8-digit code'));
    await change();

    await heading('Welcome back');
    expect(server.confirmed()).toEqual([{ name: 'ana_reyes', code: '48210937', newPassword: NEW_PASSWORD }]);
    expect(router.state.location).toMatchObject({ pathname: '/sign-in', search: '?returnTo=%2Flibrary' });
    expect(field('Username or email').value).toBe('ana_reyes');
    expect(field('Password').value).toBe('');
    expect(screen.getByText('Password changed')).toBeDefined();
    expect(screen.getByText('Your other devices are signed out.')).toBeDefined();
    expect(sessionStorage).toHaveLength(0);
  });

  it('keeps the name typed at sign-in for a learner who goes back', async () => {
    serve();
    renderApp('/sign-in');
    fireEvent.change(await screen.findByLabelText('Username or email'), { target: { value: 'ana_reyes' } });
    await press('Forgot password?', 'link');
    await heading('Forgot password?');
    await press('Back');
    await heading('Welcome back');
    expect(field('Username or email').value).toBe('ana_reyes');
  });

  it('says what is true for every name, whether it is a username or an email', async () => {
    serve();
    await openCodePage('ana_reyes');
    expect(aboutTheCode()?.textContent).toBe(
      'We email a code only if ana_reyes has a recovery email, up to 2\u00a0a\u00a0day.',
    );
    cleanup();
    sessionStorage.clear();
    await openCodePage('ana@example.com');
    expect(aboutTheCode()?.textContent).toBe(
      'We email a code only if ana@example.com is a recovery email, up to 2\u00a0a\u00a0day.',
    );
  });

  it('asks for a missing name before sending anything', async () => {
    const server = serve();
    renderApp('/forgot-password');
    await askFor('  ');
    expect(await problem()).toBe('Enter your username or email.');
    expect(document.activeElement).toBe(field('Username or email'));
    expect(server.asked()).toEqual([]);
  });

  it('opens the code page without a new request for the same name within a minute', async () => {
    const server = serve();
    await openCodePage();
    await press('Back');
    await askFor(' Ana_Reyes');
    await heading('Change password');
    expect(server.asked()).toHaveLength(1);
    expect(screen.getByText('in 60s')).toBeDefined();

    await press('Back');
    await askFor('ben');
    await heading('Change password');
    expect(server.asked()).toHaveLength(2);

    await passTime(61_000);
    await press('Back');
    await askFor('ben');
    await heading('Change password');
    expect(server.asked()).toHaveLength(3);
  });

  it.each([
    [
      'the day’s limit',
      refuse(429, '/problems/email-limit-reached', '', 50_400),
      /^We can’t send a code until .+\s[AP]M( tomorrow)?\.$/,
    ],
    ['too many requests', refuse(429, undefined, '', 45), /^Revue is busy\. You can try again in 45\sseconds/],
    ['Cloudflare’s own refusal', () => cloudflareRefusal('45'), /^Revue is busy\. You can try again in 45\sseconds/],
  ])('waits out %s and still lets a learner use a code', async (_, answer, message) => {
    const server = serve({ ask: answer });
    renderApp('/forgot-password');
    await askFor('ana_reyes');
    expect(await problem()).toMatch(message);
    expect(isUnavailable('Send code')).toBe(true);
    await press('Send code');
    expect(server.asked()).toHaveLength(1);

    await passTime(50_401_000);
    server.answers.ask = accepted;
    await press('Send code');
    await heading('Change password');
  });

  it('sends the code from another connection after the network’s daily limit', async () => {
    vi.setSystemTime(new Date(2026, 11, 23, 14, 0));
    const server = serve({ ask: refusedForTheDay });
    renderApp('/forgot-password');
    await askFor('ana_reyes');
    expect(await problem()).toBe(DAY_LIMIT_TEXT);
    expect(isUnavailable('Send code')).toBe(false);

    server.answers.ask = accepted;
    await press('Send code');
    await heading('Change password');
    expect(server.asked()).toHaveLength(2);
  });

  it('says when the network’s daily limit is over', async () => {
    serve({ ask: refusedForTheDay });
    renderApp('/forgot-password');
    await askFor('ana_reyes');
    await passTime(18 * 3_600_000 + 1_000);
    expect(await problem()).toBe('You can try again now.');
  });

  it('shows Contact support while email is off', async () => {
    serve({ ask: emailOff });
    renderApp('/forgot-password');
    await askFor('ana_reyes');
    expect(await problem()).toBe('We can’t send emails right now. Try again later, or contact support.');
    expect(screen.queryByRole('link', { name: 'I already have a code' })).toBeNull();
    expect(isUnavailable('Send code')).toBe(false);
  });

  it('stays on the page after a lost answer, because asking again is safe', async () => {
    const server = serve({ ask: lost });
    renderApp('/forgot-password');
    await askFor('ana_reyes');
    expect(await problem()).toBe('We couldn’t confirm the request. Check your connection and try again.');
    server.answers.ask = accepted;
    await press('Send code');
    await heading('Change password');
  });

  it('asks again by itself while the database wakes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const server = serve({ ask: databaseWaking });
    renderApp('/forgot-password');
    await askFor('ana_reyes');
    server.answers.ask = accepted;
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    await heading('Change password');
    expect(server.asked()).toHaveLength(2);
  });

  it('leaves a learner alone who went back before the answer came', async () => {
    let answer: (response: Response) => void = () => {};
    serve({ ask: () => new Promise((resolve) => (answer = resolve)) });
    const { router } = renderApp(['/sign-in', '/forgot-password']);
    await askFor('ana_reyes');
    await act(() => router.navigate(-1));
    await act(async () => answer(jsonResponse(202)));
    expect(await heading('Welcome back')).toBeDefined();
  });
});

describe('the code page', () => {
  it('needs a name when the learner already has a code but typed none', async () => {
    const server = serve();
    renderApp('/forgot-password');
    await heading('Forgot password?');
    await press('I already have a code', 'link');
    await heading('Change password');
    expect(server.asked()).toEqual([]);
    expect(aboutTheCode()?.textContent).toBe('Use the newest code we sent. It works for 30 minutes.');

    await change();
    expect(await problem()).toBe('Enter your username or email.');
    expect(document.activeElement).toBe(field('Username or email'));
    type('Username or email', 'ana_reyes');
    await press('Change');
    await heading('Welcome back');
    expect(server.confirmed()).toEqual([{ name: 'ana_reyes', code: '48210937', newPassword: NEW_PASSWORD }]);
    expect(field('Username or email').value).toBe('ana_reyes');
  });

  it('keeps the name typed before “I already have a code” and sends a new code only when asked', async () => {
    const server = serve();
    renderApp('/forgot-password');
    await heading('Forgot password?');
    type('Username or email', 'ana_reyes');
    await press('I already have a code', 'link');
    await heading('Change password');
    expect(aboutTheCode()?.textContent).toBe('Use the newest code we sent for ana_reyes. It works for 30 minutes.');
    expect(screen.queryByLabelText('Username or email')).toBeNull();
    expect(server.asked()).toEqual([]);

    type('8-digit code', '1234');
    type('New password', NEW_PASSWORD);
    await press('Send a new code');
    expect(server.asked()).toEqual([{ name: 'ana_reyes' }]);
    expect(aboutTheCode()?.textContent).toBe(
      'We email a code only if ana_reyes has a recovery email, up to 2\u00a0a\u00a0day.',
    );
    expect(field('8-digit code').value).toBe('');
    expect(field('New password').value).toBe(NEW_PASSWORD);
    expect(screen.queryByRole('button', { name: 'Send a new code' })).toBeNull();
  });

  it('drops the name field once a new code was asked for with it', async () => {
    const server = serve();
    renderApp('/forgot-password');
    await heading('Forgot password?');
    await press('I already have a code', 'link');
    await heading('Change password');
    await press('Send a new code');
    expect(await problem()).toBe('Enter your username or email.');
    type('Username or email', 'ana@example.com');
    await press('Send a new code');
    expect(server.asked()).toEqual([{ name: 'ana@example.com' }]);
    expect(screen.queryByLabelText('Username or email')).toBeNull();
    expect(aboutTheCode()?.textContent).toContain('ana@example.com is a recovery email');
    await press('Back');
    await heading('Forgot password?');
    expect(field('Username or email').value).toBe('ana@example.com');
  });

  it('checks all eight digits, then the password, before sending', async () => {
    const server = serve();
    await openCodePage();
    await change('4821 093', '');
    expect(await problem()).toBe('Enter all 8 digits.');
    expect(document.activeElement).toBe(field('8-digit code'));
    type('8-digit code', '48210937');
    await press('Change');
    expect(field('New password').validity.valueMissing).toBe(true);
    expect(server.confirmed()).toEqual([]);
  });

  it('gives one message for a code that fails and keeps what was typed', async () => {
    const server = serve({ confirm: refuse(400, '/problems/code-not-accepted') });
    await openCodePage();
    await change();
    expect(await problem()).toBe(BAD_CODE);
    expect(field('8-digit code').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(field('8-digit code'));
    expect(field('New password').value).toBe(NEW_PASSWORD);
    server.answers.confirm = changed;
    await press('Change');
    await heading('Welcome back');
  });

  it('shows why the server refused the password beside that field', async () => {
    const reason = 'That’s your current password. Choose a different one.';
    serve({ confirm: refuse(400, '/problems/password-not-accepted', reason) });
    await openCodePage();
    await change();
    expect(await problem()).toBe(reason);
    expect(document.activeElement).toBe(field('New password'));
    expect(field('8-digit code').value).toBe('4821 0937');
  });

  it('keeps the fields when no more codes can be sent today', async () => {
    const server = serve();
    await openCodePage();
    await passTime(61_000);
    server.answers.ask = refuse(429, '/problems/email-limit-reached', '', 50_400);
    await press('Send a new code');
    expect(await problem()).toMatch(
      /^We can’t send another code until .+\s[AP]M( tomorrow)?\. The newest one works for 30 minutes\.$/,
    );
    expect(screen.queryByRole('button', { name: 'Send a new code' })).toBeNull();
    await change();
    await heading('Welcome back');
  });

  it('waits when the server is busy, then changes the password', async () => {
    const server = serve({ confirm: refuse(429, undefined, '', 45) });
    await openCodePage();
    await change();
    expect(await problem()).toMatch(/^Revue is busy\. You can try again in 45\sseconds/);
    expect(isUnavailable('Change')).toBe(true);
    await passTime(46_000);
    expect(await problem()).toBe('Revue was busy. You can try again now.');
    server.answers.confirm = changed;
    await press('Change');
    await heading('Welcome back');
  });

  it('changes the password from another connection while the first network waits', async () => {
    const server = serve({ confirm: refuse(429, NETWORK_BUSY, '', 8 * 60) });
    await openCodePage();
    await change();
    const alert = await screen.findByRole('alert');
    expect(seenText(alert)).toMatch(
      /^Too many tries from your network\. Wait 8\sminutes, or try another connection, such as mobile data or Wi-Fi\.$/,
    );
    expect(spokenText(alert)).toBe(
      'Too many tries from your network. Wait a few minutes, or try another connection, such as mobile data or Wi-Fi.',
    );
    expect(isUnavailable('Change')).toBe(false);
    expect(field('8-digit code').value).toBe('4821 0937');

    await passTime(8 * 60_000 + 1_000);
    expect(await problem()).toBe('You can try again now.');
    server.answers.confirm = changed;
    await press('Change');
    await heading('Welcome back');
  });

  it('keeps Send a new code and Change working after the network’s daily limit', async () => {
    vi.setSystemTime(new Date(2026, 11, 24, 13, 0));
    const server = serve();
    await openCodePage();
    vi.setSystemTime(new Date(2026, 11, 24, 14, 0));
    await passTime(0);
    server.answers.ask = refusedForTheDay;
    await press('Send a new code');
    expect(await problem()).toBe(DAY_LIMIT_TEXT);
    expect(screen.getByRole('alert').compareDocumentPosition(button('Send a new code'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(screen.getByRole('alert').compareDocumentPosition(field('New password'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(isUnavailable('Send a new code')).toBe(false);
    expect(isUnavailable('Change')).toBe(false);

    server.answers.ask = accepted;
    await press('Send a new code');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.activeElement).toBe(field('8-digit code'));
    await change();
    await heading('Welcome back');
  });

  it('shows Contact support while email is off and keeps the fields', async () => {
    serve({ confirm: emailOff });
    await openCodePage();
    await change();
    expect(await problem()).toBe('We can’t send emails right now. Try again later, or contact support.');
    expect(field('8-digit code').value).toBe('4821 0937');
    expect(screen.queryByText('Still no code?')).toBeNull();
  });

  it('tries again by itself while the database wakes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const server = serve({ confirm: databaseWaking });
    await openCodePage();
    await change();
    server.answers.confirm = changed;
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    await heading('Welcome back');
    expect(server.confirmed()).toHaveLength(2);
  });

  it.each([
    ['no answer', lost],
    ['an error from the server', () => jsonResponse(502)],
  ])('says to try the new password after %s', async (_, answer) => {
    serve({ confirm: answer });
    await openCodePage();
    await change();
    expect(document.activeElement).toBe(await heading('Sign in to check your password'));
    expect(screen.getByText(/^The connection dropped before we got an answer\./).textContent).toBe(
      'The connection dropped before we got an answer. Try your new password. If it doesn’t work, ask for a new code.',
    );
    await press('Sign in', 'link');
    await heading('Welcome back');
    expect(field('Username or email').value).toBe('ana_reyes');
  });

  it('is not tried again after a gateway’s error, because the password may have changed', async () => {
    const server = serve({ confirm: () => new Response(null, { status: 503 }) });
    await openCodePage();
    await change();
    await heading('Sign in to check your password');
    expect(server.confirmed()).toHaveLength(1);
  });

  it('keeps the fields when nothing was sent', async () => {
    const server = serve({ token: lost });
    renderApp('/forgot-password');
    await heading('Forgot password?');
    type('Username or email', 'ana_reyes');
    await press('I already have a code', 'link');
    await heading('Change password');
    await change();
    expect(await problem()).toBe('We couldn’t confirm the request. Check your connection and try again.');
    expect(server.confirmed()).toEqual([]);
    expect(field('8-digit code').value).toBe('4821 0937');
  });

  it('comes back after a reload with the name and the rest of the minute, but no code or password', async () => {
    const server = serve();
    const { router } = await openCodePage();
    type('8-digit code', '4821');
    type('New password', NEW_PASSWORD);
    const { state } = router.state.location;
    cleanup();
    await passTime(20_000);

    renderApp('/forgot-password', state);
    await heading('Change password');
    expect(screen.getByText('in 40s')).toBeDefined();
    expect(aboutTheCode()?.textContent).toContain('ana_reyes has a recovery email');
    expect(field('8-digit code').value).toBe('');
    expect(field('New password').value).toBe('');
    expect(JSON.stringify([state, Object.entries(sessionStorage)])).not.toMatch(/4821|sampaguita/);

    cleanup();
    await passTime(41_000);
    renderApp('/forgot-password', state);
    await heading('Change password');
    expect(isUnavailable('Send a new code')).toBe(false);
    expect(server.asked()).toHaveLength(1);
  });
});
