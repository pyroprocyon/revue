import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { sessionRevision } from '../../../shared/navigation/sessionChanges';
import { jsonResponse, renderApp } from '../../../test/renderApp';

const currentPassword = crypto.randomUUID();
const newPassword = crypto.randomUUID();
const CHANGE = '/api/v1/me/password';
const SETTINGS = '/api/v1/me/study-settings';

type Answer = () => Response | Promise<Response>;
type Session = { status: 'signed-in' | 'signed-out' };

const changed: Answer = () => new Response(null, { status: 204 });
const lost: Answer = () => Promise.reject(new TypeError('Failed to fetch'));
const refused = (type: string, detail = 'Refused.'): Answer => {
  return () => jsonResponse(400, { type, detail });
};

/** A server that gives out a new form token after each password change, as a new session does. */
function serve(
  change: Answer,
  {
    session = { status: 'signed-in' } as Session,
    me,
    sessionCheck,
    deletion = () => jsonResponse(404),
  }: { session?: Session; me?: Answer; sessionCheck?: Answer; deletion?: Answer } = {},
) {
  let tokens = 0;
  const signedIn = () => session.status === 'signed-in';
  const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
    switch (path.split('?')[0]) {
      case '/api/v1/auth/csrf':
        tokens++;
        return jsonResponse(200, {
          token: `token-${tokens}`,
          headerName: 'X-XSRF-TOKEN',
          username: signedIn() ? 'learner' : null,
        });
      case '/api/v1/auth/session':
        return sessionCheck ? sessionCheck() : jsonResponse(200, { signedIn: signedIn() });
      case '/api/v1/me':
        if (me) return me();
        return signedIn() ? jsonResponse(200, { username: 'learner' }) : jsonResponse(401);
      case SETTINGS:
        return jsonResponse(200, { dailyNewCardLimit: init?.method === 'PUT' ? 20 : 10 });
      case CHANGE:
        return change();
      case '/api/v1/me/deletion':
        return deletion();
      case '/api/v1/auth/logout':
        session.status = 'signed-out';
        return new Response(null, { status: 204 });
      default:
        return jsonResponse(404);
    }
  });
  vi.stubGlobal('fetch', fetcher);
  return { writes: (path: string) => fetcher.mock.calls.filter(([url, init]) => url === path && init?.method) };
}

const row = () => screen.getByRole('button', { name: 'Password' });
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const problem = async () => (await screen.findByRole('alert')).textContent;
const isOpen = () => row().getAttribute('aria-expanded') === 'true';

async function openForm() {
  fireEvent.click(await screen.findByRole('button', { name: 'Password' }));
}

async function change() {
  fireEvent.change(field('Current password'), { target: { value: currentPassword } });
  fireEvent.change(field('New password'), { target: { value: newPassword } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
  });
}

async function returnToThePageLater() {
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
  await act(async () => {
    fireEvent.blur(window);
    fireEvent.focus(window);
  });
}

describe('changing the password in Account', () => {
  it('opens in place, closes the other rows, and closes again with focus on its row', async () => {
    const server = serve(changed);
    renderApp('/account');

    fireEvent.click(await screen.findByRole('button', { name: 'Appearance' }));
    await openForm();
    expect(isOpen()).toBe(true);
    expect(screen.getByRole('button', { name: 'Appearance' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText('This signs out your other devices.')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /^Delete account/ }));
    expect(isOpen()).toBe(false);

    await openForm();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(row());

    await openForm();
    fireEvent.keyDown(field('New password'), { key: 'Escape' });
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(row());
    expect(server.writes(CHANGE)).toHaveLength(0);
  });

  it('shows the new password from the first character, until the learner hides it', async () => {
    serve(changed);
    renderApp('/account');
    await openForm();

    expect(field('Current password').type).toBe('password');
    expect(field('New password').type).toBe('password');
    fireEvent.change(field('Current password'), { target: { value: 'k' } });
    fireEvent.change(field('New password'), { target: { value: 'k' } });
    expect(field('Current password').type).toBe('password');
    expect(field('New password').type).toBe('text');

    fireEvent.click(screen.getByRole('button', { name: 'Hide new password' }));
    fireEvent.change(field('New password'), { target: { value: 'ka' } });
    expect(field('New password').type).toBe('password');
  });

  it('keeps the learner on the page, says what happened and tells the other tabs', async () => {
    const server = serve(changed);
    renderApp('/account');
    await openForm();
    const form = field('Current password').form!;
    expect(new FormData(form).get('username')).toBe('learner');
    const revision = sessionRevision();
    await change();

    expect(server.writes(CHANGE)[0][1]?.body).toEqual(new URLSearchParams({ currentPassword, newPassword }));
    expect(await screen.findByText('Password changed')).toBeDefined();
    expect(screen.getByText('Your other devices are signed out.')).toBeDefined();
    expect(isOpen()).toBe(false);
    expect(row().textContent).toBe('PasswordChanged just now');
    expect(document.activeElement).toBe(row());
    expect(sessionRevision()).not.toBe(revision);
  });

  it('asks for a new form token before the next write, because the change replaced it', async () => {
    const server = serve(changed);
    renderApp('/account');
    await openForm();
    await change();

    fireEvent.click(screen.getByRole('button', { name: 'Daily new cards' }));
    fireEvent.click(await screen.findByRole('radio', { name: '20 per day' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    });
    const tokens = [...server.writes(CHANGE), ...server.writes(SETTINGS)].map(([, init]) =>
      new Headers(init?.headers).get('X-XSRF-TOKEN'),
    );
    expect(tokens).toEqual(['token-1', 'token-2']);
  });

  it('asks for the current password again after a wrong one and keeps the new one', async () => {
    serve(refused('/problems/wrong-password'));
    renderApp('/account');
    await openForm();
    await change();

    expect(await problem()).toBe('That password isn’t right.');
    expect(document.activeElement).toBe(field('Current password'));
    expect(field('Current password').value).toBe('');
    expect(field('Current password').getAttribute('aria-invalid')).toBe('true');
    expect(field('New password').value).toBe(newPassword);
    expect(field('New password').getAttribute('aria-invalid')).toBeNull();
    expect(screen.getByRole('link', { name: 'Contact support' })).toBeDefined();
  });

  it('shows the server’s reason under a new password it refused', async () => {
    const reason = 'That’s your current password. Choose a different one.';
    serve(refused('/problems/password-not-accepted', reason));
    renderApp('/account');
    await openForm();
    expect(screen.getByText('8–64 characters. Spaces are welcome.')).toBeDefined();
    await change();

    expect(await problem()).toBe(reason);
    expect(screen.queryByText('8–64 characters. Spaces are welcome.')).toBeNull();
    expect(document.activeElement).toBe(field('New password'));
    expect(field('New password').getAttribute('aria-invalid')).toBe('true');
    expect(field('Current password').value).toBe(currentPassword);
    expect(field('Current password').getAttribute('aria-invalid')).toBeNull();
  });

  it('counts down after too many tries and blocks another one', async () => {
    const server = serve(() => new Response(null, { status: 429, headers: { 'Retry-After': '45' } }));
    renderApp('/account');
    await openForm();
    await change();

    expect(await problem()).toMatch(/^Too many tries\. You can try again in 4\d\sseconds/);
    // A password manager can submit the form without pressing its button.
    await act(async () => {
      fireEvent.submit(field('New password').form!);
    });
    expect(server.writes(CHANGE)).toHaveLength(1);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 46_000);
    fireEvent.focus(window);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('You can try again now.'));
    await change();
    expect(server.writes(CHANGE)).toHaveLength(2);
  });

  it('says that nothing changed when the answer was lost and the session still works', async () => {
    serve(lost);
    renderApp('/account');
    await openForm();
    await change();

    expect(await problem()).toBe(
      'We couldn’t reach Revue. Your account hasn’t changed. Check your connection and try again.',
    );
    expect(field('Current password').value).toBe(currentPassword);
    expect(field('New password').value).toBe(newPassword);
  });

  it('asks for a sign-in with the new password when a lost answer ended the session', async () => {
    const session: Session = { status: 'signed-in' };
    const answer = () => {
      session.status = 'signed-out';
      return lost();
    };
    serve(answer, { session });
    const { router } = renderApp('/account');
    await openForm();
    const revision = sessionRevision();
    await change();

    const heading = await screen.findByRole('heading', { name: 'Sign in to check your password' });
    expect(sessionRevision()).not.toBe(revision);
    expect(document.activeElement).toBe(heading);
    expect(
      screen.getByText(
        'The connection dropped before we got an answer. Try your new password first. If it doesn’t work, use your old one.',
      ),
    ).toBeDefined();
    expect(router.state.location.pathname + router.state.location.search).toBe('/sign-in?returnTo=%2Faccount');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeDefined();

    cleanup();
    renderApp('/sign-in');
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeDefined();
  });

  it('gives the same advice when the page reloads before the change is answered', async () => {
    const session: Session = { status: 'signed-in' };
    const answer = () => {
      session.status = 'signed-out';
      return new Promise<Response>(() => {});
    };
    serve(answer, { session });
    renderApp('/account');
    await openForm();
    await change();

    cleanup();
    renderApp('/sign-in');
    expect(await screen.findByRole('heading', { name: 'Sign in to check your password' })).toBeDefined();
  });

  it('keeps the advice when a retry is refused before anyone knows whether the session ended', async () => {
    const session: Session = { status: 'signed-in' };
    let reachable = false;
    const server = serve(() => (reachable ? jsonResponse(403) : lost()), {
      session,
      me: () => {
        if (!reachable && server.writes(CHANGE).length) return lost();
        return session.status === 'signed-in' ? jsonResponse(200, { username: 'learner' }) : jsonResponse(401);
      },
      sessionCheck: lost,
    });
    renderApp('/account');
    await openForm();
    await change();
    expect(await problem()).toContain('We couldn’t confirm the request.');

    session.status = 'signed-out';
    reachable = true;
    await change();
    expect(await screen.findByRole('heading', { name: 'Sign in to check your password' })).toBeDefined();
  });

  it('gives no advice after a deletion request that proved the password', async () => {
    const session: Session = { status: 'signed-in' };
    let reachable = false;
    const server = serve(lost, {
      session,
      me: () => (reachable || !server.writes(CHANGE).length ? jsonResponse(200, { username: 'learner' }) : lost()),
      deletion: () => {
        session.status = 'signed-out';
        return jsonResponse(202, { purgeAfter: '2027-01-01T00:00:00Z' });
      },
    });
    renderApp('/account');
    await openForm();
    await change();
    expect(await problem()).toContain('We couldn’t confirm the request.');
    reachable = true;

    fireEvent.click(screen.getByRole('button', { name: /^Delete account/ }));
    const question = await screen.findByRole('region', { name: 'Delete account?' });
    fireEvent.change(within(question).getByLabelText('Password'), { target: { value: newPassword } });
    await act(async () => {
      fireEvent.click(within(question).getByRole('button', { name: 'Delete' }));
    });
    expect(await screen.findByRole('heading', { name: 'Your account will be deleted' })).toBeDefined();
    fireEvent.click(screen.getByRole('link', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeDefined();
  });

  it.each([
    ['tries again', change],
    [
      'reopens the form and tries again',
      async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        await openForm();
        await change();
      },
    ],
    ['comes back to the page later', returnToThePageLater],
  ])('gives the same advice when the change and the check got no answer and the learner %s', async (_, goOn) => {
    const session: Session = { status: 'signed-in' };
    let reachable = false;
    const server = serve(() => (reachable ? jsonResponse(401) : lost()), {
      session,
      me: () => {
        if (!reachable && server.writes(CHANGE).length) return lost();
        return session.status === 'signed-in' ? jsonResponse(200, { username: 'learner' }) : jsonResponse(401);
      },
    });
    renderApp('/account');
    await openForm();
    await change();
    expect(await problem()).toBe('We couldn’t confirm the request. Check your connection and try again.');

    session.status = 'signed-out';
    reachable = true;
    await goOn();
    expect(await screen.findByRole('heading', { name: 'Sign in to check your password' })).toBeDefined();
  });

  it('gives the same advice when the first change finishes only after the check', async () => {
    const session: Session = { status: 'signed-in' };
    serve(() => (session.status === 'signed-in' ? lost() : jsonResponse(401)), { session });
    renderApp('/account');
    await openForm();
    await change();
    expect(await problem()).toContain('Your account hasn’t changed.');

    session.status = 'signed-out';
    await change();
    expect(await screen.findByRole('heading', { name: 'Sign in to check your password' })).toBeDefined();
  });

  it('drops the advice once a retry goes through', async () => {
    let reachable = false;
    const server = serve(() => (reachable ? changed() : lost()), {
      me: () => (reachable || !server.writes(CHANGE).length ? jsonResponse(200, { username: 'learner' }) : lost()),
    });
    renderApp('/account');
    await openForm();
    await change();
    expect(await problem()).toContain('We couldn’t confirm the request.');
    reachable = true;
    await change();
    expect(await screen.findByText('Password changed')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    const question = screen.getByRole('region', { name: 'Sign out of Revue?' });
    await act(async () => {
      fireEvent.click(within(question).getByRole('button', { name: 'Sign out' }));
    });
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeDefined();
  });

  it('drops the advice once a later check finds that the session still works', async () => {
    const session: Session = { status: 'signed-in' };
    let reachable = false;
    const server = serve(lost, {
      session,
      me: () => {
        if (!reachable && server.writes(CHANGE).length) return lost();
        return session.status === 'signed-in' ? jsonResponse(200, { username: 'learner' }) : jsonResponse(401);
      },
    });
    renderApp('/account');
    await openForm();
    await change();
    expect(await problem()).toContain('We couldn’t confirm the request.');
    reachable = true;
    await returnToThePageLater();

    session.status = 'signed-out';
    await returnToThePageLater();
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeDefined();
  });

  it('opens sign-in when the session had already ended', async () => {
    const session: Session = { status: 'signed-in' };
    const answer = () => {
      session.status = 'signed-out';
      return jsonResponse(401);
    };
    serve(answer, { session });
    renderApp('/account');
    await openForm();
    await change();
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeDefined();
  });

  it.each([
    [
      'the sign-in changed in another tab',
      () => jsonResponse(403),
      /^Your sign-in changed in another tab, so your password hasn’t changed/,
    ],
    [
      'an older server lacks the route',
      () => jsonResponse(404),
      /^Revue changed while this page was open, so your password hasn’t changed/,
    ],
  ] as [string, Answer, RegExp][])('says that the password hasn’t changed when %s', async (_, answer, message) => {
    serve(answer);
    renderApp('/account');
    await openForm();
    await change();
    const alert = await within(screen.getByRole('region', { name: 'Password' })).findByRole('alert');
    expect(alert.textContent).toMatch(message);
  });

  it('stays open and keeps the other rows closed until the request finishes', async () => {
    let answer!: (response: Response) => void;
    const server = serve(() => new Promise((resolve) => (answer = resolve)));
    renderApp('/account');
    await openForm();
    await change();

    expect(screen.getByRole('button', { name: 'Changing…' }).getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.keyDown(field('New password'), { key: 'Escape' });
    fireEvent.submit(field('New password').form!);
    fireEvent.click(row());
    fireEvent.click(screen.getByRole('button', { name: 'Appearance' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(isOpen()).toBe(true);
    expect(field('New password').readOnly).toBe(true);
    await act(async () => answer(await changed()));
    expect(await screen.findByText('Password changed')).toBeDefined();
    expect(server.writes(CHANGE)).toHaveLength(1);
  });

  it('stays signed in when a session check that left before the change answers 401', async () => {
    let answer!: (response: Response) => void;
    let sessionReplaced = false;
    let checks = 0;
    serve(() => new Promise((resolve) => (answer = resolve)), {
      me: () => {
        checks++;
        return checks === 1 || sessionReplaced ? jsonResponse(200, { username: 'learner' }) : jsonResponse(401);
      },
    });
    renderApp('/account');
    await openForm();
    await change();
    await returnToThePageLater();
    expect(checks).toBe(2);

    sessionReplaced = true;
    await act(async () => answer(await changed()));
    expect(await screen.findByText('Password changed')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Welcome back' })).toBeNull();
    expect(row().textContent).toBe('PasswordChanged just now');
    expect(document.activeElement).toBe(row());
  });
});
