import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearFakeTurnstile,
  cloudflareScript,
  fakeTurnstile,
  finishCloudflareScript,
  widgetPasses,
  widgetReports,
} from '../../../test/fakeTurnstile';
import { forgetCsrfToken } from '../../../shared/http/sameOriginRequest';
import { signupConsentVersions } from '../application/signupConsent';
import { httpAccount } from '../infrastructure/httpAccount';
import { AccountProvider } from './AccountProvider';
import { RegisterPage } from './RegisterPage';

const SITE_KEY = 'public-site-key';
const PASSWORD = 'kape at tsokolate';
const FIFTEEN_SECONDS = 15_000;

type Answer = Response | Error | Promise<Response>;

/** Revue's server. It answers signups in order, and accepts any that come after the listed ones. */
function serverWith(server: { key: string | null; signups: Answer[]; offline?: boolean; stalled?: Promise<void> }) {
  const signups: Record<string, string>[] = [];
  let tokenRequests = 0;
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    if (server.offline) throw new TypeError('Failed to fetch');
    if (path === '/api/v1/auth/invite') return new Response(null, { status: 204 });
    if (path === '/api/v1/auth/csrf') {
      tokenRequests++;
      await server.stalled;
      const form = { token: 'form-token', headerName: 'X-XSRF-TOKEN', username: null };
      return Response.json(server.key === null ? form : { ...form, signupCheckKey: server.key });
    }
    if (path !== '/api/v1/auth/register') return new Response(null, { status: 404 });
    signups.push(Object.fromEntries(init.body as URLSearchParams));
    const answer = (await server.signups.shift()) ?? Response.json({ username: 'maria' });
    if (answer instanceof Error) throw answer;
    return answer;
  });
  return { server, signups, tokenRequests: () => tokenRequests };
}

function stall() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve: () => resolve() };
}

const problem = (type: string, status = 400) => Response.json({ type: `/problems/signup-check-${type}` }, { status });

async function openCreateAccount() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/register']}>
        <AccountProvider gateway={httpAccount}>
          <Routes>
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/signup-email" element={<p>Account created</p>} />
          </Routes>
        </AccountProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await act(async () => vi.advanceTimersByTimeAsync(0));
  await screen.findByRole('heading', { name: 'Create your account' });
}

const username = () => screen.getByLabelText<HTMLInputElement>('Username');
const password = () => screen.getByLabelText<HTMLInputElement>('Password');
const formButton = () => document.querySelector<HTMLButtonElement>('#account-form button[type="submit"]')!;
const sheet = () => document.querySelector<HTMLDialogElement>('dialog[open]');
const sheetTitle = () => sheet()?.querySelector('h2')?.textContent;

async function fillIn({ checkIsOn = true } = {}) {
  await act(async () => {
    fireEvent.focus(username());
    fireEvent.input(username(), { target: { value: 'maria' } });
    fireEvent.input(password(), { target: { value: PASSWORD } });
  });
  if (checkIsOn)
    await vi.waitFor(() => expect(cloudflareScript() ?? fakeTurnstile.render.mock.lastCall).toBeTruthy(), {
      timeout: 20_000,
    });
  await finishCloudflareScript();
}

async function press(button: HTMLElement) {
  await act(async () => {
    fireEvent.click(button);
  });
}

const pressTryAgain = () => press(within(sheet()!).getByRole('button', { name: 'Try again' }));
const wait = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds));

function expectEntriesKept() {
  expect(username().value).toBe('maria');
  expect(password().value).toBe(PASSWORD);
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  clearFakeTurnstile();
  forgetCsrfToken();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Create account while the check is off', () => {
  it('loads nothing from Cloudflare and sends the same form as before', async () => {
    const { signups, tokenRequests } = serverWith({ key: null, signups: [] });
    await openCreateAccount();
    await fillIn({ checkIsOn: false });
    expect(cloudflareScript()).toBeNull();
    await press(formButton());

    await screen.findByText('Account created');
    expect(signups).toEqual([{ username: 'maria', password: PASSWORD, ...signupConsentVersions }]);
    expect(tokenRequests()).toBe(1);
    expect(fakeTurnstile.render).not.toHaveBeenCalled();
  });

  it('still clears the password after a lost connection', async () => {
    const { server } = serverWith({ key: null, signups: [] });
    await openCreateAccount();
    await fillIn({ checkIsOn: false });
    server.signups.push(new TypeError('Failed to fetch'));
    await press(formButton());

    expect(screen.getByRole('alert').textContent).toContain('We could not confirm the request');
    expect(password().value).toBe('');
    expect(sheet()).toBeNull();
  });
});

describe('Create account while the check is on', () => {
  it('waits for the first touch, then sends the token without showing anything', async () => {
    const { signups } = serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    expect(fakeTurnstile.render).not.toHaveBeenCalled();
    expect(cloudflareScript()).toBeNull();

    await fillIn();
    await widgetPasses('token-1');
    expect(sheet()).toBeNull();
    await press(formButton());

    await screen.findByText('Account created');
    expect(signups).toEqual([
      { username: 'maria', password: PASSWORD, ...signupConsentVersions, signupCheckToken: 'token-1' },
    ]);
  });

  it('sends a waiting press by itself once the token arrives', async () => {
    const { signups } = serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    await fillIn();
    await press(formButton());
    expect(formButton().textContent).toBe('Please wait…');
    expect(sheet()).toBeNull();
    expect(signups).toEqual([]);

    await widgetPasses('token-1');
    await screen.findByText('Account created');
    expect(signups).toHaveLength(1);
  });

  it('drops a waiting press when the student edits a field', async () => {
    const { signups } = serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    await fillIn();
    await press(formButton());
    await act(async () => {
      fireEvent.input(username(), { target: { value: 'maria_clara' } });
    });
    expect(formButton().textContent).toBe('Create account');

    await widgetPasses('token-1');
    await wait(FIFTEEN_SECONDS);
    expect(signups).toEqual([]);
    expect(sheet()).toBeNull();
    await press(formButton());
    expect(signups).toEqual([
      { username: 'maria_clara', password: PASSWORD, ...signupConsentVersions, signupCheckToken: 'token-1' },
    ]);
  });

  it('explains a slow check after 15 seconds, and says when it is ready after all', async () => {
    const { signups } = serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    await fillIn();
    await press(formButton());
    await wait(FIFTEEN_SECONDS - 5000);
    expect(sheet()).toBeNull();
    await wait(5000);

    expect(sheetTitle()).toBe('The security check is taking too long');
    expect(sheet()?.textContent).toContain('Inside Messenger or another app? Open revuetayo.com in Chrome or Safari.');
    expect(within(sheet()!).getByRole('link', { name: 'Contact support' })).toBeTruthy();
    expect(formButton().textContent).toBe('Create account');
    expectEntriesKept();

    within(sheet()!).getByRole('button', { name: 'Try again' }).focus();
    const focused = document.activeElement;
    await widgetPasses('late-token');
    expect(sheetTitle()).toBe('The security check is ready');
    expect(document.activeElement).toBe(focused);
    expect(signups).toEqual([]);
    await pressTryAgain();
    await screen.findByText('Account created');
    expect(signups).toMatchObject([{ signupCheckToken: 'late-token' }]);
    expect(fakeTurnstile.render).toHaveBeenCalledOnce();
  });

  it('says a slow check is ready when Cloudflare asks for a tap after all, and then shows the box', async () => {
    const { signups } = serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    await fillIn();
    await press(formButton());
    await wait(FIFTEEN_SECONDS);
    await widgetReports((widget) => widget['before-interactive-callback']());
    expect(sheetTitle()).toBe('The security check is ready');

    await pressTryAgain();
    expect(sheetTitle()).toBe('Quick security check');
    await widgetPasses('ticked');
    await screen.findByText('Account created');
    expect(signups).toMatchObject([{ signupCheckToken: 'ticked' }]);
  });

  it('moves the focus to the message each time a press fails', async () => {
    serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    await fillIn();
    await press(formButton());
    await wait(FIFTEEN_SECONDS);
    const title = sheet()!.querySelector('h2');
    expect(document.activeElement).toBe(title);

    within(sheet()!).getByRole('button', { name: 'Try again' }).focus();
    await pressTryAgain();
    expect(document.activeElement?.textContent).toBe('Please wait…');
    await wait(FIFTEEN_SECONDS);
    expect(document.activeElement).toBe(title);
  });

  it('sends nothing when the student closes the sheet while Try again asks the server', async () => {
    const { server, signups } = serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    await fillIn();
    await press(formButton());
    await wait(FIFTEEN_SECONDS);
    await widgetPasses('late-token');
    const { promise, resolve } = stall();
    server.stalled = promise;
    await pressTryAgain();
    await press(within(sheet()!).getByRole('button', { name: 'Close' }));
    await act(async () => resolve());

    expect(formButton().textContent).toBe('Create account');
    expect(signups).toEqual([]);
  });

  it('drops a press that still waits for the server’s key when the student edits a field', async () => {
    const { promise, resolve } = stall();
    const { signups } = serverWith({ key: SITE_KEY, signups: [], stalled: promise });
    await openCreateAccount();
    await fillIn({ checkIsOn: false });
    await press(formButton());
    await act(async () => {
      fireEvent.input(username(), { target: { value: 'maria_clara' } });
    });
    await act(async () => resolve());
    await vi.waitFor(() => expect(cloudflareScript() ?? fakeTurnstile.render.mock.lastCall).toBeTruthy(), {
      timeout: 20_000,
    });
    await finishCloudflareScript();
    await widgetPasses('token-1');
    expect(formButton().textContent).toBe('Create account');
    expect(signups).toEqual([]);
  });

  it('removes the check when the student leaves the page', async () => {
    serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    await fillIn();
    expect(fakeTurnstile.remove).not.toHaveBeenCalled();
    cleanup();
    expect(fakeTurnstile.remove).toHaveBeenCalledOnce();
  });

  it('opens the sheet for the box only after a press, and sends by itself after the tick', async () => {
    const { signups } = serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    await fillIn();
    await widgetReports((widget) => widget['before-interactive-callback']());
    expect(sheet()).toBeNull();

    await press(formButton());
    expect(sheetTitle()).toBe('Quick security check');
    await wait(4 * FIFTEEN_SECONDS);
    expect(sheetTitle()).toBe('Quick security check');

    await widgetReports((widget) => widget['after-interactive-callback']());
    await widgetPasses('ticked');
    await screen.findByText('Account created');
    expect(signups).toMatchObject([{ signupCheckToken: 'ticked' }]);
  });

  it('stops counting the 15 seconds once Cloudflare asks for a tap', async () => {
    serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    await fillIn();
    await press(formButton());
    await wait(FIFTEEN_SECONDS - 5000);
    await widgetReports((widget) => widget['before-interactive-callback']());
    await wait(4 * FIFTEEN_SECONDS);
    expect(sheetTitle()).toBe('Quick security check');
  });

  it('closes the sheet once the form is sent, so an ordinary refusal shows', async () => {
    const taken = Response.json({ detail: 'That username isn’t available.' }, { status: 409 });
    serverWith({ key: SITE_KEY, signups: [taken] });
    await openCreateAccount();
    await fillIn();
    await widgetReports((widget) => widget['before-interactive-callback']());
    await press(formButton());
    await widgetPasses('ticked');
    expect(sheet()).toBeNull();
    expect(screen.getByRole('alert').textContent).toBe('That username isn’t available.');
  });

  it('gives a ticked box that never finishes 15 seconds too', async () => {
    serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    await fillIn();
    await widgetReports((widget) => widget['before-interactive-callback']());
    await press(formButton());
    await widgetReports((widget) => widget['after-interactive-callback']());
    await wait(FIFTEEN_SECONDS);
    expect(sheetTitle()).toBe('The security check is taking too long');
  });

  it('sends nothing after the student closes the sheet, until they press again', async () => {
    const { signups } = serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    await fillIn();
    await widgetReports((widget) => widget['before-interactive-callback']());
    await press(formButton());
    await press(within(sheet()!).getByRole('button', { name: 'Close' }));
    expect(sheet()).toBeNull();
    expect(formButton().textContent).toBe('Create account');

    await widgetPasses('ticked-too-late');
    expect(signups).toEqual([]);
    await press(formButton());
    expect(signups).toMatchObject([{ signupCheckToken: 'ticked-too-late' }]);
  });

  it('starts a check that failed again only after Try again', async () => {
    const { signups } = serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    await fillIn();
    await widgetReports((widget) => {
      widget['error-callback']('300030');
      widget['error-callback']('300030');
    });
    expect(sheet()).toBeNull();
    await press(formButton());
    expect(sheetTitle()).toBe('The security check didn’t load');
    expect(fakeTurnstile.render).toHaveBeenCalledOnce();

    await pressTryAgain();
    expect(fakeTurnstile.remove).toHaveBeenCalledOnce();
    expect(fakeTurnstile.render).toHaveBeenCalledTimes(2);
    expect(within(sheet()!).getByRole('button', { name: 'Please wait…' })).toBeTruthy();
    await widgetPasses('second-widget');
    await screen.findByText('Account created');
    expect(signups).toMatchObject([{ signupCheckToken: 'second-widget' }]);
  });

  it('tells an unsupported browser what to do only after a press', async () => {
    const { signups } = serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    await fillIn();
    await widgetReports((widget) => widget['unsupported-callback']());
    expect(sheet()).toBeNull();
    await press(formButton());

    expect(sheetTitle()).toBe('This browser can’t run the security check');
    expect(within(sheet()!).queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(signups).toEqual([]);
    expectEntriesKept();
  });

  it.each([
    { type: 'refused', status: 400, title: 'The security check didn’t pass' },
    { type: 'unavailable', status: 503, title: 'We can’t check new accounts right now' },
  ])('keeps the entries and gets a new token when the server answers $type', async ({ type, status, title }) => {
    const { signups, tokenRequests } = serverWith({ key: SITE_KEY, signups: [problem(type, status)] });
    await openCreateAccount();
    await fillIn();
    await widgetPasses('token-1');
    await press(formButton());

    expect(sheetTitle()).toBe(title);
    expectEntriesKept();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(fakeTurnstile.reset).toHaveBeenCalledOnce();

    await widgetPasses('token-2');
    expect(sheetTitle()).toBe(title);
    await pressTryAgain();
    await screen.findByText('Account created');
    expect(signups.map(({ signupCheckToken }) => signupCheckToken)).toEqual(['token-1', 'token-2']);
    expect(tokenRequests()).toBe(2);
  });

  it('resends an expired token’s form once by itself, and then asks the student', async () => {
    const { signups } = serverWith({ key: SITE_KEY, signups: [problem('expired'), problem('expired')] });
    await openCreateAccount();
    await fillIn();
    await widgetPasses('token-1');
    await press(formButton());
    expect(sheet()).toBeNull();
    expect(formButton().textContent).toBe('Please wait…');

    await widgetPasses('token-2');
    expect(signups.map(({ signupCheckToken }) => signupCheckToken)).toEqual(['token-1', 'token-2']);
    expect(sheetTitle()).toBe('The security check didn’t pass');
    expectEntriesKept();
  });

  it('drops the automatic resend when the student edits a field', async () => {
    const { signups } = serverWith({ key: SITE_KEY, signups: [problem('expired')] });
    await openCreateAccount();
    await fillIn();
    await widgetPasses('token-1');
    await press(formButton());
    await act(async () => {
      fireEvent.input(username(), { target: { value: 'maria_clara' } });
    });
    await widgetPasses('token-2');
    expect(signups).toHaveLength(1);
    expect(formButton().textContent).toBe('Create account');
  });

  it('drops the automatic resend when the student edits a field before the answer', async () => {
    let answer = (_response: Response) => {};
    const slowAnswer = new Promise<Response>((resolve) => (answer = resolve));
    const { signups } = serverWith({ key: SITE_KEY, signups: [slowAnswer] });
    await openCreateAccount();
    await fillIn();
    await widgetPasses('token-1');
    await press(formButton());
    await act(async () => {
      fireEvent.input(username(), { target: { value: 'maria_clara' } });
    });
    await act(async () => answer(problem('expired')));
    await widgetPasses('token-2');
    expect(signups).toHaveLength(1);
    expect(formButton().textContent).toBe('Create account');

    await press(formButton());
    expect(signups[1]).toMatchObject({ username: 'maria_clara', signupCheckToken: 'token-2' });
  });

  it('closes the box when a password manager changes a field behind it', async () => {
    serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    await fillIn();
    await widgetReports((widget) => widget['before-interactive-callback']());
    await press(formButton());
    await act(async () => {
      fireEvent.input(username(), { target: { value: 'maria_clara' } });
    });
    expect(sheet()).toBeNull();
    expect(formButton().textContent).toBe('Create account');
  });

  it('never resends after a lost answer, because the account may exist', async () => {
    const { signups } = serverWith({ key: SITE_KEY, signups: [new TypeError('Failed to fetch')] });
    await openCreateAccount();
    await fillIn();
    await widgetPasses('token-1');
    await press(formButton());

    expect(screen.getByRole('alert').textContent).toContain('We could not confirm the request');
    expect(password().value).toBe('');
    await widgetPasses('token-2');
    expect(signups).toHaveLength(1);
  });

  it('shows an ordinary refusal in the form, and uses a new token for the next try', async () => {
    const taken = Response.json({ detail: 'That username isn’t available.' }, { status: 409 });
    const { signups } = serverWith({ key: SITE_KEY, signups: [taken] });
    await openCreateAccount();
    await fillIn();
    await widgetPasses('token-1');
    await press(formButton());
    expect(screen.getByRole('alert').textContent).toBe('That username isn’t available.');
    expect(sheet()).toBeNull();
    expect(fakeTurnstile.reset).toHaveBeenCalledOnce();

    await act(async () => {
      fireEvent.input(password(), { target: { value: PASSWORD } });
    });
    await widgetPasses('token-2');
    await press(formButton());
    expect(signups.map(({ signupCheckToken }) => signupCheckToken)).toEqual(['token-1', 'token-2']);
  });
});

describe('a setting that changes while the page is open', () => {
  it('turns the check on without a second press', async () => {
    const { server, signups } = serverWith({ key: null, signups: [problem('refused')] });
    await openCreateAccount();
    await fillIn({ checkIsOn: false });
    server.key = SITE_KEY;
    await press(formButton());
    await vi.waitFor(() => expect(cloudflareScript() ?? fakeTurnstile.render.mock.lastCall).toBeTruthy(), {
      timeout: 20_000,
    });
    await finishCloudflareScript();
    expect(sheet()).toBeNull();
    await widgetPasses('token-1');

    await screen.findByText('Account created');
    expect(signups).toEqual([
      { username: 'maria', password: PASSWORD, ...signupConsentVersions },
      { username: 'maria', password: PASSWORD, ...signupConsentVersions, signupCheckToken: 'token-1' },
    ]);
  });

  it('sends the form without a token when Try again finds the check off', async () => {
    const { server, signups } = serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    await fillIn();
    await press(formButton());
    await wait(FIFTEEN_SECONDS);
    server.key = null;
    await pressTryAgain();

    await screen.findByText('Account created');
    expect(signups).toEqual([{ username: 'maria', password: PASSWORD, ...signupConsentVersions }]);
    expect(fakeTurnstile.remove).toHaveBeenCalled();
  });

  it('starts the check again when Try again finds another key', async () => {
    const { server } = serverWith({ key: SITE_KEY, signups: [problem('unavailable', 503)] });
    await openCreateAccount();
    await fillIn();
    await widgetPasses('token-1');
    await press(formButton());
    server.key = 'another-key';
    await pressTryAgain();
    expect(fakeTurnstile.render.mock.calls.map(([, { sitekey }]) => sitekey)).toEqual([SITE_KEY, 'another-key']);
  });

  it('mentions the connection when a check that was ready loses it', async () => {
    const { server, signups } = serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    await fillIn();
    await press(formButton());
    await wait(FIFTEEN_SECONDS);
    await widgetPasses('late-token');
    server.offline = true;
    await pressTryAgain();
    expect(sheetTitle()).toBe('The security check is taking too long');
    expect(sheet()?.textContent).toContain('Check your connection');
    expectEntriesKept();

    server.offline = false;
    await pressTryAgain();
    await screen.findByText('Account created');
    expect(signups).toMatchObject([{ signupCheckToken: 'late-token' }]);
  });

  it('keeps the entries and the message when Try again has no connection', async () => {
    const { server, signups } = serverWith({ key: SITE_KEY, signups: [] });
    await openCreateAccount();
    await fillIn();
    await press(formButton());
    await wait(FIFTEEN_SECONDS);
    server.offline = true;
    await pressTryAgain();

    expect(sheetTitle()).toBe('The security check is taking too long');
    expect(within(sheet()!).getByRole('button', { name: 'Try again' })).toBeTruthy();
    expectEntriesKept();
    expect(screen.queryByRole('alert')).toBeNull();

    server.offline = false;
    await widgetPasses('token-1');
    await pressTryAgain();
    await waitFor(() => expect(signups).toHaveLength(1));
  });
});
