import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { announceSessionChange, sessionRevision } from '../../../shared/navigation/sessionChanges';
import { jsonResponse, renderApp } from '../../../test/renderApp';

const NEW_PASSWORD = 'sampaguita garland';
const TYPED_BY_MISTAKE = crypto.randomUUID();
const WARNING = 'This signs you out on every device.';

type Answer = () => Response | Promise<Response>;
type Server = { signedIn: boolean; email: Answer; sessionCheck: Answer; confirm: Answer };
type Email = { available: boolean; verified: string | null; waiting: string | null };

const confirmed: Email = { available: true, verified: 'ana@example.com', waiting: null };
const lost: Answer = () => Promise.reject(new TypeError('Failed to fetch'));
const wrongPassword: Answer = () => jsonResponse(400, { type: '/problems/wrong-password', detail: 'Refused.' });
const tooManyTries: Answer = () => new Response(null, { status: 429, headers: { 'Retry-After': '45' } });

/** A server where every form that asks for the current password gets the same answer. */
function serve({ email = confirmed as Email | null, password = wrongPassword } = {}) {
  const server: Server = {
    signedIn: true,
    email: () => (email ? jsonResponse(200, email) : jsonResponse(500)),
    sessionCheck: () => jsonResponse(200, { signedIn: server.signedIn }),
    confirm: () => {
      server.signedIn = false;
      return new Response(null, { status: 204 });
    },
  };
  const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
    const username = server.signedIn ? 'ana_reyes' : null;
    switch (path.split('?')[0]) {
      case '/api/v1/auth/csrf':
        return jsonResponse(200, { token: 'token', headerName: 'X-XSRF-TOKEN', username });
      case '/api/v1/auth/session':
        return server.sessionCheck();
      case '/api/v1/auth/password-reset':
        return jsonResponse(202);
      case '/api/v1/auth/password-reset/confirm':
        return server.confirm();
      case '/api/v1/me':
        return username ? jsonResponse(200, { username }) : jsonResponse(401);
      case '/api/v1/me/study-settings':
        return jsonResponse(200, { dailyNewCardLimit: 10 });
      case '/api/v1/me/email':
        return init?.method === 'POST' ? password() : server.email();
      case '/api/v1/me/password':
      case '/api/v1/me/deletion':
      case '/api/v1/me/email/removal':
        return password();
      default:
        return jsonResponse(404);
    }
  });
  vi.stubGlobal('fetch', fetcher);
  return Object.assign(server, {
    emailReads: () => fetcher.mock.calls.filter(([path, init]) => path === '/api/v1/me/email' && !init?.method),
  });
}

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const heading = (name: string) => screen.findByRole('heading', { name });

async function press(name: string | RegExp, role = 'button') {
  const [target] = await screen.findAllByRole(role, { name });
  await act(async () => {
    fireEvent.click(target);
  });
}

const forms = {
  'changing the password': async () => {
    await press('Password');
    type('Current password', TYPED_BY_MISTAKE);
    type('New password', NEW_PASSWORD);
    await press('Change');
  },
  'changing the recovery email': async () => {
    await screen.findByText('ana@example.com');
    await press('Recovery email');
    await press(/^Change/);
    type('New email address', 'ana.reyes@example.com');
    type('Revue password', TYPED_BY_MISTAKE);
    await press('Send code');
  },
  'removing the recovery email': async () => {
    await screen.findByText('ana@example.com');
    await press('Recovery email');
    await press(/^Remove/);
    type('Revue password', TYPED_BY_MISTAKE);
    await press('Remove');
  },
  'deleting the account': async () => {
    await press(/^Delete account/);
    fireEvent.change(screen.getByLabelText('Password', { selector: 'input' }), { target: { value: TYPED_BY_MISTAKE } });
    await press('Delete');
  },
};
type Form = keyof typeof forms;
const everyForm = Object.keys(forms) as Form[];

async function openResetFromAccount() {
  const app = renderApp('/account');
  await forms['changing the password']();
  await press('Reset by email', 'link');
  await heading('Forgot password?');
  return app;
}

async function openCodePage() {
  const app = await openResetFromAccount();
  await press('Send code');
  await heading('Change password');
  return app;
}

async function change() {
  type('8-digit code', '48210937');
  type('New password', NEW_PASSWORD);
  await press('Change');
}

describe('a forgotten password in Account', () => {
  it.each(everyForm)('offers the reset by email after a wrong password when %s', async (form) => {
    serve();
    renderApp('/account');
    await forms[form]();
    expect((await screen.findByRole('alert')).textContent).toBe('That password isn’t right.');
    const reset = screen.getByRole('link', { name: 'Reset by email' });
    expect(reset.getAttribute('href')).toBe('/forgot-password?returnTo=%2Faccount');
    expect(screen.queryByRole('link', { name: 'Contact support' })).toBeNull();
  });

  it.each(everyForm)('still offers it after too many tries when %s', async (form) => {
    serve({ password: tooManyTries });
    renderApp('/account');
    await forms[form]();
    expect((await screen.findByRole('alert')).textContent).toMatch(/^Too many tries\./);
    expect(screen.getByRole('link', { name: 'Reset by email' })).toBeDefined();
  });

  it.each<[string, Email | null]>([
    ['has no recovery email', { available: true, verified: null, waiting: null }],
    ['has not confirmed the email yet', { available: true, verified: null, waiting: 'ana@example.com' }],
    ['can’t get emails while email is off', { ...confirmed, available: false }],
    ['has an email that couldn’t load', null],
  ])('keeps Contact support for a learner who %s', async (_, email) => {
    serve({ email });
    renderApp('/account');
    await forms['changing the password']();
    expect(await screen.findByRole('link', { name: 'Contact support' })).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Reset by email' })).toBeNull();
  });

  it('doesn’t read the recovery email again for the line', async () => {
    const server = serve();
    renderApp('/account');
    await forms['changing the password']();
    await screen.findByRole('link', { name: 'Reset by email' });
    expect(server.emailReads()).toHaveLength(1);
  });
});

describe('a reset by a learner who is signed in', () => {
  it('fills in the username, and Back returns to Account', async () => {
    serve();
    await openResetFromAccount();
    expect(field('Username or email').value).toBe('ana_reyes');
    await press('Back');
    await heading('Your account');
  });

  it('says that it signs out every device, then asks for the new password', async () => {
    serve();
    const { router } = await openCodePage();
    expect(screen.getByText(WARNING)).toBeDefined();
    const revision = sessionRevision();
    await change();

    await heading('Welcome back');
    expect(router.state.location).toMatchObject({ pathname: '/sign-in', search: '?returnTo=%2Faccount' });
    expect(field('Username or email').value).toBe('ana_reyes');
    expect(screen.getByText('Password changed')).toBeDefined();
    expect(sessionRevision()).not.toBe(revision);
  });

  it('keeps the fields after a lost answer when the session still works', async () => {
    const server = serve();
    server.confirm = lost;
    await openCodePage();
    await change();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'We couldn’t confirm the request. Check your connection and try again.',
    );
    expect(field('8-digit code').value).toBe('4821 0937');
    expect(field('New password').value).toBe(NEW_PASSWORD);
  });

  it('asks to try the new password after a lost answer that ended the session', async () => {
    const server = serve();
    server.confirm = () => {
      server.signedIn = false;
      return lost();
    };
    await openCodePage();
    const revision = sessionRevision();
    await change();
    await heading('Sign in to check your password');
    expect(sessionRevision()).not.toBe(revision);
    await press('Sign in', 'link');
    await heading('Welcome back');
    expect(field('Username or email').value).toBe('ana_reyes');
  });

  it('asks to try the new password when the session can’t be checked either', async () => {
    const server = serve();
    server.confirm = () => {
      server.sessionCheck = lost;
      return lost();
    };
    await openCodePage();
    await change();
    await heading('Sign in to check your password');
    await press('Sign in', 'link');
    await heading('Welcome back');
    expect(field('Username or email').value).toBe('ana_reyes');
  });

  it('opens sign-in with the username after a change when the session can’t be checked', async () => {
    const server = serve();
    server.confirm = () => {
      server.sessionCheck = lost;
      return new Response(null, { status: 204 });
    };
    await openCodePage();
    await change();
    await heading('Welcome back');
    expect(field('Username or email').value).toBe('ana_reyes');
  });

  it('returns to Account and names no wrong account after resetting someone else’s password', async () => {
    const server = serve();
    server.confirm = () => new Response(null, { status: 204 });
    await openResetFromAccount();
    type('Username or email', 'ben_cruz');
    await press('Send code');
    await heading('Change password');
    await change();
    await heading('Your account');
    expect(screen.getByText('The other account is signed out on every device.')).toBeDefined();
    expect(screen.queryByText('Your other devices are signed out.')).toBeNull();
  });

  it('shows the warning after a reload, until another tab signs out', async () => {
    const server = serve();
    renderApp('/forgot-password?returnTo=%2Faccount', { resetStep: 'code', accountName: 'ana_reyes' });
    await heading('Change password');
    expect(await screen.findByText(WARNING)).toBeDefined();

    server.signedIn = false;
    announceSessionChange();
    fireEvent(window, new StorageEvent('storage', { key: 'revue.session-revision' }));
    await waitFor(() => expect(screen.queryByText(WARNING)).toBeNull());
    expect(field('8-digit code')).toBeDefined();
  });
});
