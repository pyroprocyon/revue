import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { announceSessionChange } from '../../../shared/navigation/sessionChanges';
import { jsonResponse, renderApp } from '../../../test/renderApp';
import { lastResetCodeRequest, noteResetCodeRequest } from './resetCodeRequest';

const password = crypto.randomUUID();
const purgeAfter = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
const emptyDay = { totalCards: 0, availableCards: 0, dueCards: 0, newCards: 0, nextReviewDate: null, cards: [] };

type Answer = () => Response | Promise<Response>;

const lost: Answer = () => Promise.reject(new TypeError('Failed to fetch'));
const scheduled: Answer = () => jsonResponse(202, { requestId: crypto.randomUUID(), purgeAfter });
const refused = (status: number, type: string): Answer => {
  return () => jsonResponse(status, { type, detail: 'Refused.' });
};

/** A server whose session is signed in, waiting for deletion or signed out. Each write answer can change it. */
function serve(
  session: { status: 'signed-in' | 'recovery' | 'late' | 'signed-out' },
  answers: { request?: Answer; signIn?: Answer; signOut?: Answer; cancel?: Answer; me?: Answer } = {},
) {
  const signedIn = () => session.status === 'signed-in';
  const fetcher = vi.fn(async (path: string, _init?: RequestInit) => {
    switch (path.split('?')[0]) {
      case '/api/v1/auth/csrf':
        return jsonResponse(200, {
          token: 'token',
          headerName: 'X-XSRF-TOKEN',
          username: signedIn() ? 'learner' : null,
        });
      case '/api/v1/auth/session':
        return jsonResponse(200, { signedIn: signedIn() });
      case '/api/v1/me':
        if (answers.me) return answers.me();
        return signedIn() ? jsonResponse(200, { username: 'learner' }) : jsonResponse(401);
      case '/api/v1/me/study-settings':
        return jsonResponse(200, { dailyNewCardLimit: 10 });
      case '/api/v1/cards/due':
        return jsonResponse(200, emptyDay);
      case '/api/v1/auth/deletion':
        if (session.status === 'late') return refused(409, '/problems/deletion-deadline-passed')();
        return session.status === 'recovery' ? jsonResponse(200, { purgeAfter }) : jsonResponse(403);
      case '/api/v1/me/deletion':
        return (answers.request ?? scheduled)();
      case '/api/v1/auth/login':
        return (answers.signIn ?? refused(409, '/problems/account-deletion-pending'))();
      case '/api/v1/auth/deletion/cancel':
        return (answers.cancel ?? (() => jsonResponse(200, { username: 'learner' })))();
      case '/api/v1/auth/logout':
        if (answers.signOut) return answers.signOut();
        session.status = 'signed-out';
        return new Response(null, { status: 204 });
      default:
        return jsonResponse(404);
    }
  });
  vi.stubGlobal('fetch', fetcher);
  return {
    writes: (path: string) => fetcher.mock.calls.filter(([called]) => called === path),
  };
}

async function openQuestion() {
  fireEvent.click(await screen.findByRole('button', { name: /^Delete account/ }));
  return screen.getByRole('region', { name: 'Delete account?' });
}

async function requestDeletion(question: HTMLElement) {
  fireEvent.change(within(question).getByLabelText('Password'), { target: { value: password } });
  await act(async () => {
    fireEvent.click(within(question).getByRole('button', { name: 'Delete' }));
  });
}

async function signInToWaitingAccount(username = 'learner') {
  fireEvent.change(await screen.findByRole('textbox', { name: 'Username or email' }), { target: { value: username } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  const signIn = await screen.findByRole('button', { name: 'Sign in' });
  await act(async () => {
    fireEvent.click(signIn);
  });
}

describe('asking to delete an account', () => {
  it('explains what happens, then shows the deadline and clears this browser', async () => {
    const session = { status: 'signed-in' as 'signed-in' | 'signed-out' };
    const server = serve(session, {
      request: () => {
        session.status = 'signed-out';
        return scheduled();
      },
    });
    localStorage.setItem('revue.paused-review.learner', 'set-1');
    localStorage.setItem('revue.exam-card-shown.learner', '1');
    localStorage.setItem('revue.dealt-hands.learner', '6f1d2c3b');
    localStorage.setItem('revue.shown-day-card.learner', '23');
    localStorage.setItem('revue.shown-sunrise.learner', '23 open');
    localStorage.setItem('revue.shown-fireworks.learner', '23');
    localStorage.setItem('revue.paused-review.someone-else', 'set-1');
    sessionStorage.setItem('revue.deck-undo-window', '{}');
    const { router } = renderApp('/account');

    const question = await openQuestion();
    expect(
      within(question)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Right awaySigned out on every device.',
      'For 7 daysSign in to keep your account.',
      'After thatYour decks, saved reviewers, progress and results are gone for good.',
    ]);
    expect(document.activeElement).toBe(within(question).getByRole('button', { name: 'Keep' }));
    await requestDeletion(question);

    const heading = await screen.findByRole('heading', { name: 'Your account will be deleted' });
    expect(document.activeElement).toBe(heading);
    expect(screen.getByText(/^Until /)).toBeDefined();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/sign-in');
    expect(router.state.location.pathname).toBe('/account-deletion');
    expect(server.writes('/api/v1/me/deletion')[0][1]?.body).toEqual(new URLSearchParams({ password }));
    expect(localStorage.getItem('revue.paused-review.learner')).toBeNull();
    expect(localStorage.getItem('revue.exam-card-shown.learner')).toBeNull();
    expect(localStorage.getItem('revue.dealt-hands.learner')).toBeNull();
    expect(localStorage.getItem('revue.shown-day-card.learner')).toBeNull();
    expect(localStorage.getItem('revue.shown-sunrise.learner')).toBeNull();
    expect(localStorage.getItem('revue.shown-fireworks.learner')).toBeNull();
    expect(localStorage.getItem('revue.paused-review.someone-else')).toBe('set-1');
    expect(sessionStorage.getItem('revue.deck-undo-window')).toBeNull();
  });

  it('keeps one question open at a time and returns focus after Keep or Escape', async () => {
    const server = serve({ status: 'signed-in' });
    renderApp('/account');

    await openQuestion();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(screen.queryByRole('region', { name: 'Delete account?' })).toBeNull();
    let question = await openQuestion();
    expect(screen.queryByRole('region', { name: 'Sign out of Revue?' })).toBeNull();

    fireEvent.click(within(question).getByRole('button', { name: 'Keep' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Delete account/ }));
    question = await openQuestion();
    fireEvent.keyDown(within(question).getByLabelText('Password'), { key: 'Escape' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Delete account/ }));
    expect(server.writes('/api/v1/me/deletion')).toHaveLength(0);
  });

  it('keeps a question open until its request finishes', async () => {
    let answer!: (response: Response) => void;
    const held = () => new Promise<Response>((resolve) => (answer = resolve));
    serve({ status: 'signed-in' }, { request: held, signOut: held });
    renderApp('/account');

    await requestDeletion(await openQuestion());
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await act(async () => answer(await refused(400, '/problems/wrong-password')()));
    const deletion = screen.getByRole('region', { name: 'Delete account?' });
    expect(within(deletion).getByRole('alert').textContent).toBe('That password isn’t right.');

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    const signOut = screen.getByRole('region', { name: 'Sign out of Revue?' });
    await act(async () => {
      fireEvent.click(within(signOut).getByRole('button', { name: 'Sign out' }));
    });
    fireEvent.click(screen.getByRole('button', { name: /^Delete account/ }));
    await act(async () => answer(jsonResponse(503)));
    expect((await within(signOut).findByRole('alert')).textContent).toContain('could not confirm sign-out');
  });

  it('says beside the button when an older server cannot delete accounts', async () => {
    serve({ status: 'signed-in' }, { request: () => jsonResponse(404) });
    renderApp('/account');
    const question = await openQuestion();
    await requestDeletion(question);
    expect((await within(question).findByRole('alert')).textContent).toContain('nothing was deleted');
  });

  it('asks for the password again after a wrong one and offers support', async () => {
    serve({ status: 'signed-in' }, { request: refused(400, '/problems/wrong-password') });
    renderApp('/account');
    const question = await openQuestion();
    await requestDeletion(question);

    const field = within(question).getByLabelText('Password') as HTMLInputElement;
    expect((await within(question).findByRole('alert')).textContent).toBe('That password isn’t right.');
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(within(question).getByRole('link', { name: 'Contact support' })).toBeDefined();
  });

  it('counts down after too many tries and blocks another one', async () => {
    const limited = () => new Response(null, { status: 429, headers: { 'Retry-After': '45' } });
    const server = serve({ status: 'signed-in' }, { request: limited });
    renderApp('/account');
    const question = await openQuestion();
    await requestDeletion(question);

    expect((await within(question).findByRole('alert')).textContent).toMatch(/You can try again in 4\d\sseconds/);
    await requestDeletion(question);
    expect(server.writes('/api/v1/me/deletion')).toHaveLength(1);

    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 46_000);
    fireEvent.focus(window);
    await waitFor(() => expect(within(question).getByRole('alert').textContent).toContain('You can try again now.'));
    vi.restoreAllMocks();
  });

  it('checks the session after a lost answer and offers another try while still signed in', async () => {
    serve({ status: 'signed-in' }, { request: lost });
    renderApp('/account');
    const question = await openQuestion();
    await requestDeletion(question);

    expect((await within(question).findByRole('alert')).textContent).toContain('Your account hasn’t changed.');
    expect((within(question).getByLabelText('Password') as HTMLInputElement).value).toBe(password);
  });

  it('asks the learner to sign in when a lost answer ended the session', async () => {
    const session = { status: 'signed-in' as 'signed-in' | 'signed-out' };
    serve(session, {
      request: () => {
        session.status = 'signed-out';
        return lost();
      },
    });
    renderApp('/account');
    await requestDeletion(await openQuestion());

    expect(await screen.findByRole('heading', { name: 'Sign in to check your account' })).toBeDefined();
    expect(screen.getByText(/If your deletion went through/)).toBeDefined();
  });

  it.each([
    ['the session check also failed', false, 'couldn’t confirm'],
    ['the server was still working', true, 'Your account hasn’t changed.'],
  ])('gives the same advice when a retry finds the session ended and %s', async (_, checkWorks, message) => {
    const session = { status: 'signed-in' as 'signed-in' | 'signed-out' };
    let reachable = true;
    const server = serve(session, {
      request: () => {
        reachable = checkWorks;
        return lost();
      },
      me: () => {
        if (!reachable) return lost();
        return session.status === 'signed-in' ? jsonResponse(200, { username: 'learner' }) : jsonResponse(401);
      },
    });
    renderApp('/account');
    const question = await openQuestion();
    await requestDeletion(question);
    expect((await within(question).findByRole('alert')).textContent).toContain(message);

    // The server finishes the first request only now.
    session.status = 'signed-out';
    reachable = true;
    await requestDeletion(question);
    expect(server.writes('/api/v1/me/deletion')).toHaveLength(1);
    expect(await screen.findByRole('heading', { name: 'Sign in to check your account' })).toBeDefined();
  });
});

describe('signing in while an account waits for deletion', () => {
  it('shows the deadline and username, then keeps the account and opens Today', async () => {
    const session = { status: 'signed-out' as 'signed-in' | 'recovery' | 'signed-out' };
    serve(session, {
      signIn: () => {
        session.status = 'recovery';
        return refused(409, '/problems/account-deletion-pending')();
      },
      cancel: () => {
        session.status = 'signed-in';
        return jsonResponse(200, { username: 'learner' });
      },
    });
    localStorage.setItem('revue.paused-review.learner', 'set-1');
    renderApp('/sign-in');
    await signInToWaitingAccount(' Learner ');

    expect(await screen.findByRole('heading', { name: 'Keep your account?' })).toBeDefined();
    expect(screen.getByText('learner')).toBeDefined();
    expect(screen.getByText(/^Until /)).toBeDefined();
    expect(localStorage.getItem('revue.paused-review.learner')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Keep my account' }));
    expect(await screen.findByRole('heading', { name: 'Your review' })).toBeDefined();
    expect(await screen.findByText('You kept your account')).toBeDefined();
  });

  it('uses the account’s username, not the typed email, to clean up and to check a lost answer', async () => {
    const session = { status: 'signed-out' as 'signed-in' | 'recovery' | 'signed-out' };
    serve(session, {
      signIn: () => {
        session.status = 'recovery';
        return jsonResponse(409, { type: '/problems/account-deletion-pending', username: 'learner' });
      },
      cancel: () => {
        session.status = 'signed-in';
        return lost();
      },
    });
    localStorage.setItem('revue.paused-review.learner', 'set-1');
    noteResetCodeRequest('ana@example.com');
    renderApp('/sign-in');
    await signInToWaitingAccount('ana@example.com');

    expect(await screen.findByRole('heading', { name: 'Keep your account?' })).toBeDefined();
    expect(screen.getByText('learner')).toBeDefined();
    expect(localStorage.getItem('revue.paused-review.learner')).toBeNull();
    expect(lastResetCodeRequest()).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Keep my account' }));
    expect(await screen.findByRole('heading', { name: 'Your review' })).toBeDefined();
  });

  it('works after a reload without the username, and signs out to the sign-in page', async () => {
    serve({ status: 'recovery' });
    renderApp('/account-deletion');
    expect(await screen.findByRole('heading', { name: 'Keep your account?' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeDefined();
  });

  it('opens sign-in when this browser has no recovery session', async () => {
    serve({ status: 'signed-out' });
    renderApp('/account-deletion');
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeDefined();
  });

  it.each([
    ['suspended', () => new Response(null, { status: 204 }), 'Your account won’t be deleted'],
    ['past the deadline', refused(409, '/problems/deletion-deadline-passed'), 'This account can’t be kept'],
    [
      'open for more than 10 minutes',
      refused(403, '/problems/deletion-recovery-required'),
      'Sign in again to keep your account',
    ],
  ] as [string, Answer, string][])('explains an account that is %s', async (_, cancel, title) => {
    serve({ status: 'recovery' }, { cancel });
    renderApp('/account-deletion');
    fireEvent.click(await screen.findByRole('button', { name: 'Keep my account' }));
    expect(await screen.findByRole('heading', { name: title })).toBeDefined();
  });

  it('does not keep another waiting account that signed in from a different tab', async () => {
    const server = serve({ status: 'recovery' });
    renderApp('/account-deletion');
    const keep = await screen.findByRole('button', { name: 'Keep my account' });
    announceSessionChange();
    fireEvent.click(keep);
    expect(await screen.findByText(/Your sign-in changed in another tab/)).toBeDefined();
    expect(server.writes('/api/v1/auth/deletion/cancel')).toHaveLength(0);
  });

  it('says so when the deadline passes during a lost request', async () => {
    const session: { status: 'recovery' | 'late' } = { status: 'recovery' };
    serve(session, {
      cancel: () => {
        session.status = 'late';
        return lost();
      },
    });
    renderApp('/account-deletion');
    fireEvent.click(await screen.findByRole('button', { name: 'Keep my account' }));
    expect(await screen.findByRole('heading', { name: 'This account can’t be kept' })).toBeDefined();
  });

  it('opens Today when the answer was lost but the account was kept', async () => {
    const session = { status: 'recovery' as 'signed-in' | 'recovery' };
    serve(session, {
      cancel: () => {
        session.status = 'signed-in';
        return lost();
      },
    });
    renderApp('/account-deletion');
    fireEvent.click(await screen.findByRole('button', { name: 'Keep my account' }));
    expect(await screen.findByRole('heading', { name: 'Your review' })).toBeDefined();
  });

  it('opens Today on a retry when the first answer and the check after it were both cut off', async () => {
    const session = { status: 'recovery' as 'signed-in' | 'recovery' };
    let reachable = true;
    let tries = 0;
    serve(session, {
      cancel: () => {
        tries++;
        if (tries > 1) {
          reachable = true;
          return refused(403, '/problems/deletion-recovery-required')();
        }
        session.status = 'signed-in';
        reachable = false;
        return new Response('{"usern', { status: 200 });
      },
      me: () => (reachable ? jsonResponse(200, { username: 'learner' }) : lost()),
    });
    renderApp('/account-deletion');
    fireEvent.click(await screen.findByRole('button', { name: 'Keep my account' }));
    expect((await screen.findByRole('alert')).textContent).toContain('couldn’t confirm');

    fireEvent.click(screen.getByRole('button', { name: 'Keep my account' }));
    expect(await screen.findByRole('heading', { name: 'Your review' })).toBeDefined();
  });

  it('offers another try when the lost request changed nothing', async () => {
    serve({ status: 'recovery' }, { cancel: lost });
    renderApp('/account-deletion');
    fireEvent.click(await screen.findByRole('button', { name: 'Keep my account' }));
    expect((await screen.findByRole('alert')).textContent).toContain('still set to be deleted');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Keep my account' }).getAttribute('aria-disabled')).toBe('false'),
    );
  });

  it('asks the learner to sign in when a lost answer leaves no session at all', async () => {
    const session = { status: 'recovery' as 'signed-out' | 'recovery' };
    serve(session, {
      cancel: () => {
        session.status = 'signed-out';
        return lost();
      },
    });
    renderApp('/account-deletion');
    fireEvent.click(await screen.findByRole('button', { name: 'Keep my account' }));
    expect(await screen.findByRole('heading', { name: 'Sign in to check your account' })).toBeDefined();
    expect(screen.getByText(/you’ll go straight to Today/)).toBeDefined();
  });
});
