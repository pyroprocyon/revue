import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetCsrfToken } from '../../../shared/http/sameOriginRequest';
import { jsonResponse, renderApp } from '../../../test/renderApp';

const PAUSED = 'New accounts are paused for now';
const NOT_CREATED = /Your account wasn’t created\./;

type Server = { status: () => Response | Promise<Response>; register?: () => Response | Promise<Response> };

function serve({ status, register = () => jsonResponse(200, { username: 'maria' }) }: Server) {
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (path: string) => {
    requests.push(path);
    switch (path) {
      case '/api/v1/auth/session':
        return jsonResponse(200, { signedIn: false });
      case '/api/v1/auth/signup':
        return status();
      case '/api/v1/auth/invite':
        return new Response(null, { status: 204 });
      case '/api/v1/auth/csrf':
        return jsonResponse(200, { token: 'token', headerName: 'X-XSRF-TOKEN', username: null });
      case '/api/v1/auth/register':
        return register();
      default:
        return jsonResponse(404);
    }
  });
  return requests;
}

async function sendSignup() {
  fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'maria' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'kape at tsokolate' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Create account' })));
}

const pausedHeading = () => screen.findByRole('heading', { level: 1, name: PAUSED });

beforeEach(forgetCsrfToken);

describe('signup while new accounts are paused', () => {
  it.each(['/register', '/join'])('offers reviewers and Sign in at %s, without a form', async (path) => {
    serve({ status: () => jsonResponse(200, { paused: true }) });
    renderApp(`${path}?returnTo=%2Flibrary`);

    const heading = await pausedHeading();
    expect(document.activeElement).toBe(heading);
    expect(screen.queryByText(NOT_CREATED)).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('link', { name: 'Browse reviewers' }).getAttribute('href')).toBe('/sets');
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/sign-in?returnTo=%2Flibrary');
  });

  it('replaces the open form when the last place went, and says no account was made', async () => {
    serve({
      status: () => jsonResponse(200, { paused: false }),
      register: () => jsonResponse(503, { type: '/problems/signup-paused', detail: 'Paused.' }),
    });
    renderApp('/register');
    await sendSignup();

    const heading = await pausedHeading();
    expect(document.activeElement).toBe(heading);
    expect(screen.getByText(NOT_CREATED)).toBeDefined();
    expect(screen.queryByLabelText('Password')).toBeNull();
  });

  it.each([
    ['a lost answer', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a server error', () => jsonResponse(502)],
  ])('doesn’t deny an account that an earlier try may have created before %s', async (_, firstAnswer) => {
    const answers = [firstAnswer, () => jsonResponse(503, { type: '/problems/signup-paused', detail: 'Paused.' })];
    serve({ status: () => jsonResponse(200, { paused: false }), register: () => answers.shift()!() });
    renderApp('/register');
    await sendSignup();
    await screen.findByRole('alert');
    await sendSignup();

    await pausedHeading();
    expect(screen.getByText(/Your earlier try may have created your account, so try signing in first\./)).toBeDefined();
    expect(screen.queryByText(NOT_CREATED)).toBeNull();
  });

  it.each([
    ['an error', () => jsonResponse(500)],
    ['no answer', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('shows the form after %s, because the server decides again', async (_, status) => {
    serve({ status });
    renderApp('/register');

    expect(await screen.findByRole('heading', { name: 'Create your account' })).toBeDefined();
  });

  it.each([
    ['/register', 'Username', 'an answer', 200],
    ['/register', 'Username', 'an error', 500],
    ['/join', 'Invite code', 'an error', 500],
  ])('asks only once at %s, so coming back keeps the typed %s after %s', async (path, label, _, status) => {
    const requests = serve({ status: () => jsonResponse(status, { paused: false }) });
    renderApp(path);
    const field = await screen.findByLabelText(label);
    fireEvent.change(field, { target: { value: 'typed' } });
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('visibilitychange'));
    });

    expect(requests.filter((request) => request === '/api/v1/auth/signup')).toHaveLength(1);
    expect(screen.getByLabelText<HTMLInputElement>(label)).toBe(field);
    expect(field).toHaveProperty('value', 'typed');
  });
});
