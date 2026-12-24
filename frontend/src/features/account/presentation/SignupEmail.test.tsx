import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createdAccountState } from '../../../shared/navigation/routeState';
import { toast } from '../../../shared/ui/toast';
import { EMAIL, limit, lost, refuse, serve } from '../../../test/emailServer';
import { NETWORK_DAY_LIMIT } from '../../../test/networkLimits';
import { jsonResponse, renderApp } from '../../../test/renderApp';

const password = crypto.randomUUID();
const ana = 'ana@example.com';
const newAna = 'ana26@example.com';
const DAY_LIMIT_TEXT =
  'Too many codes were sent from your network today. Try another connection, such as mobile data or Wi-Fi, or come back after 8:00\u00a0AM tomorrow.';
const PAGE = '/signup-email?returnTo=%2Faccount';

const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const button = (name: string) => screen.getByRole('button', { name });

async function press(name: string) {
  await act(async () => {
    fireEvent.click(button(name));
  });
}

function type(name: string, value: string) {
  fireEvent.change(field(name), { target: { value } });
}

async function sendCode(address = ana) {
  await heading('Add a recovery email');
  type('Email address', address);
  await press('Send code');
}

async function enterCode() {
  await heading('Enter the code');
  type('8-digit code', '12345678');
  await press('Confirm');
}

async function expectAt({ router }: ReturnType<typeof renderApp>, path: string) {
  await waitFor(() => expect(router.state.location.pathname + router.state.location.search).toBe(path));
}

afterEach(() => {
  vi.useRealTimers();
  for (const notice of toast.getSnapshot()) notice.dismiss();
});

describe('the email question after signup', () => {
  it('follows a new account, and opens the page the learner was going to after the code', async () => {
    const server = serve();
    server.session.signedIn = false;
    const app = renderApp('/register?returnTo=%2Faccount');
    await heading('Create your account');
    type('Username', 'learner');
    type('Password', password);
    await waitFor(() => expect(button('Create account')).toHaveProperty('disabled', false));
    await press('Create account');

    const question = await heading('Add a recovery email');
    await expectAt(app, PAGE);
    expect(document.activeElement).toBe(question);
    expect(screen.getByText('Account created')).toBeDefined();
    expect(screen.queryByLabelText('Revue password')).toBeNull();

    await sendCode('  Ana@Example.com ');
    expect(server.sent('propose')).toEqual([{ email: ana }]);
    expect(await screen.findByRole('textbox', { description: `Code sent to ${ana}` })).toBe(document.activeElement);
    await expectAt(app, PAGE);

    await enterCode();
    expect(server.sent('confirm')).toEqual([{ code: '12345678' }]);
    await expectAt(app, '/account');
    expect(await screen.findByText('Recovery email added')).toBeDefined();
  });

  it('can be skipped before anything is sent', async () => {
    const server = serve();
    const app = renderApp(PAGE);
    await heading('Add a recovery email');
    await press('Skip');
    await expectAt(app, '/account');
    expect(server.sent('propose')).toHaveLength(0);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('can be skipped at the code, which still works in Account', async () => {
    const server = serve();
    const app = renderApp(PAGE);
    await sendCode();
    await heading('Enter the code');
    fireEvent.keyDown(field('8-digit code'), { key: 'Escape' });
    await expectAt(app, PAGE);
    await press('Skip');
    await expectAt(app, '/account');
    expect(server.sent('cancel')).toHaveLength(0);
    expect(await screen.findByRole('button', { name: 'Recovery email', description: 'Enter code' })).toBeDefined();
  });

  it.each(['/signup-email', '/signup-email?returnTo=https%3A%2F%2Fexample.com'])(
    'leads to Today without a safe page to return to: %s',
    async (path) => {
      serve();
      const app = renderApp(path);
      await heading('Add a recovery email');
      await expectAt(app, '/signup-email');
      await press('Skip');
      await expectAt(app, '/today');
    },
  );
});

describe('coming back to the question', () => {
  it('says that the account was created after a reload, but only to the learner who created it', async () => {
    serve();
    const page = renderApp(PAGE, createdAccountState('learner'));
    await heading('Add a recovery email');
    expect(screen.getByText('Account created')).toBeDefined();
    page.unmount();

    renderApp(PAGE, createdAccountState('someone_else'));
    await heading('Add a recovery email');
    expect(screen.queryByText('Account created')).toBeNull();
  });

  it('opens the code page while an address waits for its code', async () => {
    const server = serve({ waiting: ana });
    renderApp(PAGE, createdAccountState('learner'));
    const title = await heading('Enter the code');
    expect(document.activeElement).toBe(title);
    expect(screen.getByText(ana)).toBeDefined();
    expect(button('Send a new code')).toBeDefined();
    expect(server.sent('propose')).toHaveLength(0);
  });

  it('goes on when another device confirmed an address while the question was open', async () => {
    serve(
      {},
      {
        propose: (email, values) => {
          email.verified = newAna;
          return refuse(400, '/problems/password-required')(email, values);
        },
      },
    );
    const app = renderApp(PAGE);
    await sendCode();
    await expectAt(app, '/account');
  });

  it('goes on when the account already has a confirmed email', async () => {
    serve({ verified: ana });
    await expectAt(renderApp(PAGE), '/account');
    expect(screen.queryByText('Recovery email added')).toBeNull();
  });

  it('sends a signed-out learner to sign in, then to the page they were going to', async () => {
    const server = serve();
    server.session.signedIn = false;
    await expectAt(renderApp(PAGE), '/sign-in?returnTo=%2Faccount');
  });

  it('can be tried again or skipped when the saved email doesn’t load', async () => {
    const server = serve({}, { read: refuse(500) });
    const app = renderApp(PAGE);
    await heading('We couldn’t load this page');
    delete server.answers.read;
    await press('Try again');
    await heading('Add a recovery email');

    server.answers.read = refuse(500);
    app.unmount();
    const again = renderApp(PAGE);
    await heading('We couldn’t load this page');
    await press('Skip');
    await expectAt(again, '/account');
  });
});

describe('the password after the first ten minutes', () => {
  it('is asked for once the server needs it, and again after a wrong one', async () => {
    const server = serve({}, { propose: refuse(400, '/problems/password-required') });
    renderApp(PAGE);
    await sendCode();
    expect(await screen.findByLabelText('Revue password')).toBe(document.activeElement);
    expect(field('Revue password').getAttribute('aria-describedby')).toBe(
      screen.getByText('We ask again after 10 minutes.').id,
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(field('Email address').value).toBe(ana);
    expect(new FormData(field('Email address').form!).get('username')).toBe('learner');

    server.answers.propose = refuse(400, '/problems/wrong-password');
    type('Revue password', 'wrong');
    await press('Send code');
    expect((await screen.findByRole('alert')).textContent).toBe('That password isn’t right.');
    expect(document.activeElement).toBe(field('Revue password'));
    expect(field('Revue password').value).toBe('');
    expect(field('Revue password').getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByText('We ask again after 10 minutes.')).toBeNull();

    delete server.answers.propose;
    type('Revue password', password);
    await press('Send code');
    await heading('Enter the code');
    expect(server.sent('propose').at(-1)).toEqual({ email: ana, password });

    await press('Edit email');
    expect(field('Revue password').value).toBe('');
  });

  it('counts down after too many wrong passwords', async () => {
    const server = serve({}, { propose: refuse(400, '/problems/password-required') });
    renderApp(PAGE);
    await sendCode();
    server.answers.propose = limit(undefined, 45);
    type('Revue password', 'wrong');
    await press('Send code');
    const problem = await screen.findByRole('alert');
    expect(problem.textContent).toMatch(/^Too many tries\. You can try again in 4\d\sseconds/);
    expect(field('Revue password').getAttribute('aria-describedby')).toBe(problem.id);
    expect(button('Send code').getAttribute('aria-disabled')).toBe('true');
    await press('Skip');
  });
});

describe('when no code can be sent', () => {
  it('skips the question without a word when email was already off', async () => {
    serve({ available: false });
    await expectAt(renderApp(PAGE, createdAccountState('learner')), '/account');
    expect(screen.queryByText('We can’t send emails right now')).toBeNull();
  });

  it('goes on with a notice when email was turned off after the question opened', async () => {
    serve({}, { propose: refuse(503, '/problems/email-unavailable') });
    const app = renderApp(PAGE);
    await sendCode();
    await expectAt(app, '/account');
    expect(await screen.findByText('We can’t send emails right now')).toBeDefined();
    expect(screen.getByText('You can add your email later in You, then Account.')).toBeDefined();
  });

  it.each(['/problems/too-many-codes', '/problems/email-limit-reached'])(
    'goes on and says when codes work again after the daily limit %s',
    async (limitType) => {
      vi.setSystemTime(new Date(2026, 11, 23, 14, 0));
      serve({}, { propose: limit(limitType, 18 * 3600) });
      const app = renderApp(PAGE);
      await sendCode();
      await expectAt(app, '/account');
      expect(await screen.findByText('No more codes today')).toBeDefined();
      expect(screen.getByText('After 8:00 AM tomorrow, add your email in You, then Account.')).toBeDefined();
    },
  );

  it('stays after the network’s daily limit, so the learner can switch connections or skip', async () => {
    vi.setSystemTime(new Date(2026, 11, 23, 14, 0));
    const server = serve({}, { propose: limit(NETWORK_DAY_LIMIT, 18 * 3600) });
    const app = renderApp(PAGE);
    await sendCode();
    expect((await screen.findByRole('alert')).textContent).toBe(DAY_LIMIT_TEXT);
    await expectAt(app, PAGE);
    await press('Send code');
    expect(server.sent('propose')).toHaveLength(2);
    await press('Skip');
    await expectAt(app, '/account');
  });

  it('keeps the network’s words on the code page when the same address is entered again', async () => {
    vi.setSystemTime(new Date(2026, 11, 23, 14, 0));
    serve({ waiting: ana }, { propose: limit(NETWORK_DAY_LIMIT, 18 * 3600) });
    renderApp(PAGE);
    await heading('Enter the code');
    await press('Edit email');
    await sendCode();
    await heading('Enter the code');
    expect(screen.getByRole('alert').textContent).toBe(DAY_LIMIT_TEXT);
  });

  it('stays while an earlier address still has a code that works', async () => {
    vi.setSystemTime(new Date(2026, 11, 23, 14, 0));
    serve({ waiting: ana }, { propose: limit('/problems/too-many-codes', 18 * 3600) });
    const app = renderApp(PAGE);
    await heading('Enter the code');
    await press('Edit email');
    await sendCode(newAna);
    expect((await screen.findByRole('alert')).textContent).toBe('We can’t send a code until 8:00\u00a0AM tomorrow.');
    await expectAt(app, PAGE);
    await press('I already have a code');
    await heading('Enter the code');
  });

  it('keeps the code page after a reload with email off, and says why a code can’t be checked', async () => {
    serve({ available: false, waiting: ana }, { confirm: refuse(503, '/problems/email-unavailable') });
    const app = renderApp(PAGE);
    await enterCode();
    expect((await screen.findByRole('alert')).textContent).toBe('We can’t send emails right now. Try again later.');
    await press('Skip');
    await expectAt(app, '/account');
  });
});

describe('correcting the address', () => {
  it('keeps the old code until a new one is sent', async () => {
    const server = serve();
    renderApp(PAGE, createdAccountState('learner'));
    await sendCode();
    await heading('Enter the code');
    await press('Edit email');
    expect(field('Email address').value).toBe(ana);
    expect(document.activeElement).toBe(field('Email address'));
    expect(screen.queryByText('Account created')).toBeNull();

    await press('I already have a code');
    await heading('Enter the code');
    expect(document.activeElement).toBe(button('Edit email'));
    expect(server.sent('propose')).toHaveLength(1);

    await press('Edit email');
    await sendCode(newAna);
    await heading('Enter the code');
    expect(screen.getByText(newAna)).toBeDefined();
  });

  it('checks the address before sending it', async () => {
    const server = serve();
    renderApp(PAGE);
    await sendCode('ana@example');
    expect((await screen.findByRole('alert')).textContent).toBe('Check the email address.');
    expect(document.activeElement).toBe(field('Email address'));
    expect(field('Email address').getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);
    expect(screen.queryByText('We only email you about this account.')).toBeNull();
    expect(server.sent('propose')).toHaveLength(0);
  });

  it('asks for a different one when another account uses it', async () => {
    serve({}, { confirm: refuse(409, '/problems/email-in-use') });
    renderApp(PAGE);
    await sendCode();
    await enterCode();
    expect((await screen.findByRole('alert')).textContent).toContain('Another Revue account uses this email.');
    expect(document.activeElement).toBe(button('Edit email'));
    await press('Edit email');
    expect(field('Email address').value).toBe(ana);
  });

  it('asks again when another tab dropped the waiting address', async () => {
    serve({ waiting: ana }, { confirm: refuse(400, '/problems/code-ended') });
    const app = renderApp(PAGE);
    await heading('Enter the code');
    app.queryClient.setQueryData(['recovery-email', 'learner'], { available: true, verified: null, waiting: null });
    await heading('Add a recovery email');
    expect((await screen.findByRole('alert')).textContent).toBe('That email wasn’t confirmed. Enter it again.');
  });
});

describe('a request that loses its answer or its session', () => {
  it('goes on to the code when only the answer was lost', async () => {
    serve(
      {},
      {
        propose: (email, values) => {
          email.waiting = values.get('email');
          return lost(email, values);
        },
      },
    );
    renderApp(PAGE);
    await sendCode();
    await heading('Enter the code');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('explains a refusal that comes before the password is asked for', async () => {
    serve({}, { propose: limit(undefined, 45) });
    renderApp(PAGE);
    await sendCode();
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /^Too many tries\. You can try again in 4\d\sseconds/,
    );
    expect(screen.queryByLabelText('Revue password')).toBeNull();
  });

  it('keeps the address when the request never arrived', async () => {
    serve({}, { propose: lost });
    renderApp(PAGE);
    await sendCode();
    expect((await screen.findByRole('alert')).textContent).toContain('We couldn’t reach Revue.');
    expect(field('Email address').value).toBe(ana);
  });

  it('counts a confirmation whose answer was lost', async () => {
    serve(
      { waiting: ana },
      {
        confirm: (email, values) => {
          Object.assign(email, { verified: ana, waiting: null });
          return lost(email, values);
        },
      },
    );
    const app = renderApp(PAGE);
    await enterCode();
    await expectAt(app, '/account');
    expect(await screen.findByText('Recovery email added')).toBeDefined();
  });

  it.each([
    ['sending the code', null, { propose: refuse(401) }, () => sendCode()],
    ['checking the code', ana, { confirm: refuse(401) }, enterCode],
  ])('returns to the learner’s own page after signing in again while %s', async (_, waiting, answers, act) => {
    const server = serve({ waiting }, answers);
    const app = renderApp(PAGE);
    await heading(waiting ? 'Enter the code' : 'Add a recovery email');
    server.session.signedIn = false;
    await act();
    await expectAt(app, '/sign-in?returnTo=%2Faccount');
  });

  it('leaves the learner where they are when they left before the answer', async () => {
    let answer!: () => void;
    serve(
      { waiting: ana },
      {
        confirm: (email) => {
          Object.assign(email, { verified: ana, waiting: null });
          return new Promise((resolve) => (answer = () => resolve(jsonResponse(200, email))));
        },
      },
    );
    const app = renderApp(PAGE);
    await enterCode();
    await act(() => app.router.navigate('/library'));
    await act(async () => answer());
    await expectAt(app, '/library');
    expect(await screen.findByText('Recovery email added')).toBeDefined();
  });
});

it('reads the saved email once after signup', async () => {
  const server = serve();
  server.session.signedIn = false;
  renderApp('/register');
  await heading('Create your account');
  type('Username', 'learner');
  type('Password', password);
  await waitFor(() => expect(button('Create account')).toHaveProperty('disabled', false));
  await press('Create account');
  await heading('Add a recovery email');
  expect(vi.mocked(fetch).mock.calls.filter(([path]) => path === EMAIL)).toHaveLength(1);
});
