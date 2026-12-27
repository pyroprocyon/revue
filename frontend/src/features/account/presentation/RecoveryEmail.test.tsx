import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMAIL, limit, lost, refuse, serve, type Action, type Answer, type Email } from '../../../test/emailServer';
import { cloudflareRefusal, NETWORK_DAY_LIMIT } from '../../../test/networkLimits';
import { jsonResponse, renderApp } from '../../../test/renderApp';

const password = crypto.randomUUID();
const ana = 'ana@example.com';
const newAna = 'ana26@example.com';
const refusedForTheDay = limit(NETWORK_DAY_LIMIT, 18 * 3600);
const DAY_LIMIT_TEXT =
  'Too many codes were sent from your network today. Try another connection, such as mobile data or Wi-Fi, or come back after 8:00\u00a0AM tomorrow.';

const ADD = 'Add a recovery email: You’ll need it to reset a forgotten password.';
const ENTER_CODE = 'Finish adding your email: Enter the code we sent you.';
const NOT_CONFIRMED = 'Finish adding your email: It isn’t confirmed yet.';
const CHANGING = 'Recovery email: Waiting for your code';
const REMOVED = 'Recovery email: Not added';
const FAILED = 'Recovery email: Couldn’t load, Try again';
const saved = (address: string) => `Recovery email: ${address}`;

/** A notice beside the username until an email is confirmed, then a row under Signing in. */
const row = () =>
  screen
    .getByText(/^(Recovery email|Add a recovery email|Finish adding your email)$/, { selector: 'h3 span' })
    .closest('button')!;
const rowWords = () => {
  const words = ['aria-labelledby', 'aria-describedby'].map((source) =>
    row()
      .getAttribute(source)!
      .split(' ')
      .map((id) => document.getElementById(id)!.textContent)
      .join(', '),
  );
  return words.join(': ');
};
const region = () => within(row().closest('section')!);
const field = (name: string) => region().getByLabelText<HTMLInputElement>(name);
const button = (name: string) => region().getByRole('button', { name });
const problem = async () => (await region().findByRole('alert')).textContent;
const isOpen = () => row().getAttribute('aria-expanded') === 'true';
const isUnavailable = (name: string) => button(name).getAttribute('aria-disabled') === 'true';

async function press(name: string) {
  await act(async () => {
    fireEvent.click(button(name));
  });
}

async function openRow(value: string) {
  await waitFor(() => expect(rowWords()).toBe(value));
  await act(async () => {
    fireEvent.click(row());
  });
}

function type(name: string, value: string) {
  fireEvent.change(field(name), { target: { value } });
}

async function sendCode(address: string, label = 'Email address') {
  type(label, address);
  type('Revue password', password);
  await press('Send code');
}

async function enterCode(code = '12345678') {
  type('8-digit code', code);
  await press('Confirm');
}

async function passTime(milliseconds: number) {
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + milliseconds);
  await act(async () => {
    fireEvent.focus(window);
  });
}

/** Comes back to the page after long enough that it reads the saved state again. */
async function returnToPage() {
  const reads = () => vi.mocked(fetch).mock.calls.filter(([path]) => path === EMAIL).length;
  const before = reads();
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * 60_000);
  await act(async () => {
    fireEvent(document, new Event('visibilitychange', { bubbles: true }));
  });
  await waitFor(() => expect(reads()).toBeGreaterThan(before));
}

afterEach(() => vi.useRealTimers());

describe('adding a recovery email', () => {
  it('sends a code, then confirms the address with it', async () => {
    const server = serve();
    const { router } = renderApp('/account');
    await openRow(ADD);
    expect(region().getByText('We only email you about this account.')).toBeDefined();
    expect(new FormData(field('Email address').form!).get('username')).toBe('learner');

    await sendCode('  Ana@Example.com ');
    expect(server.sent('propose')).toEqual([{ email: ana, password }]);
    expect(rowWords()).toBe(ENTER_CODE);
    expect(document.activeElement).toBe(field('8-digit code'));
    expect(region().getByRole('textbox', { description: `Code sent to ${ana}` })).toBeDefined();
    expect(router.state.location.hash).toBe('#recovery-email');

    await enterCode();
    expect(server.sent('confirm')).toEqual([{ code: '12345678' }]);
    expect(await screen.findByText('Recovery email added')).toBeDefined();
    expect(isOpen()).toBe(false);
    expect(rowWords()).toBe(saved(ana));
    expect(document.activeElement).toBe(row());
    expect(router.state.location.hash).toBe('');
  });

  it.each([
    ['Account', '/account'],
    ['the daily new cards link', '/account#daily-new-cards-label'],
  ])('stays where it is on the page when the code form comes and goes after %s', async (_, path) => {
    serve();
    renderApp(path);
    await openRow(ADD);
    const scrollTo = vi.spyOn(window, 'scrollTo');
    await sendCode(ana);
    await enterCode();
    await screen.findByText('Recovery email added');
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it.each(['Cancel', 'Escape'])('closes with %s before anything is sent', async (way) => {
    const server = serve();
    renderApp('/account');
    await openRow(ADD);
    if (way === 'Cancel') await press('Cancel');
    else fireEvent.keyDown(field('Email address'), { key: 'Escape' });
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(row());
    expect(server.sent('propose')).toHaveLength(0);
  });

  it('checks the address before sending it, and shows the server’s own reason', async () => {
    const server = serve({}, { propose: refuse(400, undefined, 'Check the email address.') });
    renderApp('/account');
    await openRow(ADD);
    await sendCode('ana@example');
    expect(await problem()).toBe('Check the email address.');
    expect(document.activeElement).toBe(field('Email address'));
    expect(field('Email address').getAttribute('aria-invalid')).toBe('true');
    expect(server.sent('propose')).toHaveLength(0);

    server.answers.propose = refuse(400, undefined, 'The server’s reason.');
    await sendCode(ana);
    expect(await problem()).toBe('The server’s reason.');
    expect(document.activeElement).toBe(field('Email address'));
  });

  it('asks for the password again after a wrong one and keeps the address', async () => {
    serve({}, { propose: refuse(400, '/problems/wrong-password') });
    renderApp('/account');
    await openRow(ADD);
    await sendCode(ana);
    expect(await problem()).toBe('That password isn’t right.');
    expect(document.activeElement).toBe(field('Revue password'));
    expect(field('Revue password').value).toBe('');
    expect(field('Email address').value).toBe(ana);
    expect(region().getByRole('link', { name: 'Contact support' })).toBeDefined();
  });

  it('waits a minute before another code to the same address, but not to a corrected one', async () => {
    const server = serve({}, { propose: limit('/problems/too-many-codes', 45) });
    renderApp('/account');
    await openRow(ADD);
    await sendCode(ana);
    expect(await problem()).toMatch(/^We just sent a code to this address\. You can send another in 4\d\sseconds/);
    expect(isUnavailable('Send code')).toBe(true);
    fireEvent.submit(field('Email address').form!);
    expect(server.sent('propose')).toHaveLength(1);

    delete server.answers.propose;
    await sendCode(newAna);
    expect(rowWords()).toBe(ENTER_CODE);
    expect(server.email.waiting).toBe(newAna);
  });

  it.each(['/problems/too-many-codes', '/problems/email-limit-reached'])(
    'says when codes work again after the daily limit %s',
    async (limitType) => {
      vi.setSystemTime(new Date(2026, 11, 23, 14, 0));
      serve({}, { propose: limit(limitType, 18 * 3600) });
      renderApp('/account');
      await openRow(ADD);
      await sendCode(ana);
      expect(await problem()).toBe('We can’t send a code until 8:00\u00a0AM tomorrow.');
      expect(isUnavailable('Send code')).toBe(true);
    },
  );

  it('sends the code from another connection after the network’s daily limit', async () => {
    vi.setSystemTime(new Date(2026, 11, 23, 14, 0));
    const server = serve({}, { propose: refusedForTheDay });
    renderApp('/account');
    await openRow(ADD);
    await sendCode(ana);
    await waitFor(async () => expect(await problem()).toBe(DAY_LIMIT_TEXT));
    expect(isUnavailable('Send code')).toBe(false);
    type('Email address', newAna);
    expect(await problem()).toBe(DAY_LIMIT_TEXT);

    delete server.answers.propose;
    await press('Send code');
    expect(field('8-digit code')).toBeDefined();
    expect(server.sent('propose')).toHaveLength(2);
  });

  it('checks the address and the password again after the network’s daily limit', async () => {
    const server = serve({}, { propose: refusedForTheDay });
    renderApp('/account');
    await openRow(ADD);
    await sendCode(ana);
    await sendCode('ana@');
    expect(await problem()).toBe('Check the email address.');
    expect(isUnavailable('Send code')).toBe(false);
    server.answers.propose = refuse(400, '/problems/wrong-password');
    await sendCode(ana);
    expect(await problem()).toBe('That password isn’t right.');
    expect(isUnavailable('Send code')).toBe(false);
  });

  it('says when the network’s daily limit is over', async () => {
    serve({}, { propose: refusedForTheDay });
    renderApp('/account');
    await openRow(ADD);
    await sendCode(ana);
    await passTime(18 * 3_600_000 + 1_000);
    expect(await problem()).toBe('You can try again now.');
  });

  it.each([
    ['too many wrong passwords', limit(undefined, 45)],
    ['Cloudflare’s own refusal', () => cloudflareRefusal('45')],
  ])('counts down after %s, also for another address', async (_, propose) => {
    serve({}, { propose });
    renderApp('/account');
    await openRow(ADD);
    await sendCode(ana);
    expect(await problem()).toMatch(/^Too many tries\. You can try again in 4\d\sseconds/);
    type('Email address', newAna);
    expect(isUnavailable('Send code')).toBe(true);
    await passTime(46_000);
    await waitFor(() => expect(isUnavailable('Send code')).toBe(false));
  });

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
    renderApp('/account');
    await openRow(ADD);
    await sendCode(ana);
    expect(await region().findByLabelText('8-digit code')).toBe(document.activeElement);
    // Revue doesn't know when that code was sent, so the server decides whether another one may go out.
    expect(button('Send a new code')).toBeDefined();
  });

  it.each([
    ['/problems/too-many-codes', 45, 'Send again'],
    ['/problems/email-limit-reached', 18 * 3600, 'The newest one still works.'],
  ])(
    'goes on to the code when a lost first try makes the second one meet the limit %s',
    async (type, seconds, shown) => {
      const server = serve(
        {},
        {
          propose: (email, values) => {
            email.waiting = values.get('email');
            return lost(email, values);
          },
        },
      );
      renderApp('/account');
      await openRow(ADD);
      server.answers.read = lost;
      await sendCode(ana);
      await waitFor(async () => expect(await problem()).toContain('We couldn’t confirm the request.'));

      delete server.answers.read;
      server.answers.propose = limit(type, seconds);
      await press('Send code');
      expect(await region().findByLabelText('8-digit code')).toBe(document.activeElement);
      expect(region().getByText(shown, { exact: false })).toBeDefined();
      expect(region().queryByRole('button', { name: 'Send a new code' })).toBeNull();
    },
  );

  it('says that nothing changed when the request never arrived', async () => {
    const server = serve({}, { propose: lost });
    renderApp('/account');
    await openRow(ADD);
    await sendCode(ana);
    expect(await problem()).toContain('We couldn’t reach Revue. Your account hasn’t changed.');
    expect(field('Email address').value).toBe(ana);
    expect(field('Revue password').value).toBe(password);

    server.answers.read = lost;
    await press('Send code');
    await waitFor(async () => expect(await problem()).toContain('We couldn’t confirm the request.'));
  });

  it('lets the learner leave while the code is being sent', async () => {
    let answer!: () => void;
    serve(
      {},
      {
        propose: (email, values) => {
          email.waiting = values.get('email');
          return new Promise((resolve) => (answer = () => resolve(jsonResponse(202))));
        },
      },
    );
    const { router } = renderApp('/account');
    await openRow(ADD);
    await sendCode(ana);
    fireEvent.click(screen.getByRole('link', { name: 'Help' }));
    await screen.findByRole('heading', { level: 1, name: /help/i });
    const { pathname } = router.state.location;
    await act(async () => answer());
    expect(router.state.location.pathname).toBe(pathname);
  });

  it('keeps the other rows closed until the request finishes', async () => {
    let answer!: (response: Response) => void;
    const server = serve({}, { propose: () => new Promise((resolve) => (answer = resolve)) });
    renderApp('/account');
    await openRow(ADD);
    await sendCode(ana);
    expect(isUnavailable('Sending…')).toBe(true);
    fireEvent.keyDown(field('Email address'), { key: 'Escape' });
    fireEvent.submit(field('Email address').form!);
    fireEvent.click(row());
    fireEvent.click(screen.getByRole('button', { name: 'Password' }));
    expect(isOpen()).toBe(true);
    expect(field('Email address').readOnly).toBe(true);
    await act(async () => answer(jsonResponse(202)));
    expect(field('8-digit code')).toBeDefined();
    expect(server.sent('propose')).toHaveLength(1);
  });
});

describe('entering the code', () => {
  it('opens on the code again after a phone reloaded the page', async () => {
    serve();
    const { router } = renderApp('/account');
    await openRow(ADD);
    await sendCode(ana);
    const { pathname, hash } = router.state.location;
    cleanup();

    const reloaded = renderApp(`${pathname}${hash}`);
    expect(await screen.findByLabelText('8-digit code')).toBeDefined();
    expect(isOpen()).toBe(true);
    await enterCode();
    expect(await screen.findByText('Recovery email added')).toBeDefined();
    expect(reloaded.router.state.location.hash).toBe('');
  });

  it('adds no step for Back when the learner presses Account again', async () => {
    serve({ waiting: ana });
    const { router } = renderApp(['/library', '/account']);
    await openRow(ENTER_CODE);
    type('8-digit code', '1234');
    for (let press = 0; press < 2; press += 1) {
      await act(async () => {
        fireEvent.click(screen.getByRole('link', { name: 'Account' }));
      });
    }
    expect(field('8-digit code').value).toBe('1234');
    expect(router.state.location.hash).toBe('#recovery-email');
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe('/library');
  });

  it('opens on the saved address when another tab confirmed it before the reload', async () => {
    serve({ verified: ana });
    const { router } = renderApp('/account#recovery-email');
    expect(await screen.findByRole('button', { name: 'Change' })).toBeDefined();
    expect(router.state.location.hash).toBe('');
  });

  it('keeps a wrong code on screen so the learner can correct it', async () => {
    const server = serve({ waiting: ana }, { confirm: refuse(400, '/problems/code-not-accepted') });
    renderApp('/account');
    await openRow(ENTER_CODE);
    await enterCode('1234567');
    expect(await problem()).toBe('Enter all 8 digits.');
    expect(document.activeElement).toBe(field('8-digit code'));
    expect(server.sent('confirm')).toHaveLength(0);

    await enterCode('12345678');
    expect(await problem()).toBe('That code isn’t right. Use the one in the newest email.');
    expect(field('8-digit code').value).toBe('1234 5678');
    expect(field('8-digit code').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(field('8-digit code'));
  });

  it('replaces the field with a new code when the old one ended', async () => {
    const server = serve({ waiting: ana }, { confirm: refuse(400, '/problems/code-ended') });
    renderApp('/account');
    await openRow(ENTER_CODE);
    await enterCode();
    expect(await problem()).toBe('This code no longer works. Send a new one.');
    expect(rowWords()).toBe(NOT_CONFIRMED);
    expect(region().queryByLabelText('8-digit code')).toBeNull();
    expect(document.activeElement).toBe(button('Send code'));

    fireEvent.click(row());
    await openRow(NOT_CONFIRMED);
    delete server.answers.confirm;
    await press('Send code');
    expect(server.sent('resend')).toHaveLength(1);
    expect(rowWords()).toBe(ENTER_CODE);
    expect(document.activeElement).toBe(field('8-digit code'));
    expect(field('8-digit code').value).toBe('');
    expect(region().getByText(/^Send again/).textContent).toMatch(/^Send again in \d+s/);
  });

  it.each([
    [
      'the pause',
      limit('/problems/too-many-codes', 45),
      /^This code no longer works\. You can send a new one in 4\d\sseconds/,
    ],
    [
      'the daily limit',
      limit('/problems/too-many-codes', 18 * 3600),
      /^This code no longer works\. You can send a new one after 8:00\sAM tomorrow\.$/,
    ],
  ])('says when a new code can replace an ended one during %s', async (_, resend, message) => {
    vi.setSystemTime(new Date(2026, 11, 23, 14, 0));
    serve({ waiting: ana }, { confirm: refuse(400, '/problems/code-ended'), resend });
    renderApp('/account');
    await openRow(ENTER_CODE);
    await enterCode();
    await press('Send code');
    await waitFor(async () => expect(await problem()).toMatch(message));
    expect(isUnavailable('Send code')).toBe(true);
  });

  it('still says that the code ended when a limit refuses another one for the same address', async () => {
    const pause = limit('/problems/too-many-codes', 45);
    serve({ waiting: ana }, { confirm: refuse(400, '/problems/code-ended'), propose: pause });
    renderApp('/account');
    await openRow(ENTER_CODE);
    await enterCode();
    await press('Edit email');
    await sendCode(ana);
    await waitFor(async () =>
      expect(await problem()).toMatch(/^This code no longer works\. You can send a new one in/),
    );
    expect(document.activeElement).toBe(button('Send code'));
  });

  it('sends a new code from another connection when the network’s daily limit refused one', async () => {
    vi.setSystemTime(new Date(2026, 11, 23, 14, 0));
    const server = serve({ waiting: ana }, { confirm: refuse(400, '/problems/code-ended'), resend: refusedForTheDay });
    renderApp('/account');
    await openRow(ENTER_CODE);
    await enterCode();
    await press('Send code');
    expect(await problem()).toBe(DAY_LIMIT_TEXT);
    expect(isUnavailable('Send code')).toBe(false);

    delete server.answers.resend;
    await press('Send code');
    expect(region().queryByRole('alert')).toBeNull();
    expect(document.activeElement).toBe(field('8-digit code'));
  });

  it('keeps the network’s words when the same address is entered again', async () => {
    vi.setSystemTime(new Date(2026, 11, 23, 14, 0));
    serve({ waiting: ana }, { propose: refusedForTheDay });
    renderApp('/account');
    await openRow(ENTER_CODE);
    await press('Edit email');
    await sendCode(ana);
    expect(await region().findByLabelText('8-digit code')).toBeDefined();
    expect(await problem()).toBe(DAY_LIMIT_TEXT);
    expect(isUnavailable('Send a new code')).toBe(false);
  });

  it('offers a new code, not the field of an ended one, when the network’s daily limit refuses the same address', async () => {
    vi.setSystemTime(new Date(2026, 11, 23, 14, 0));
    serve({ waiting: ana }, { confirm: refuse(400, '/problems/code-ended'), propose: refusedForTheDay });
    renderApp('/account');
    await openRow(ENTER_CODE);
    await enterCode();
    await press('Edit email');
    await sendCode(ana);
    await waitFor(() => expect(document.activeElement).toBe(button('Send code')));
    expect(await problem()).toBe(DAY_LIMIT_TEXT);
    expect(region().queryByLabelText('8-digit code')).toBeNull();
  });

  it('asks for a different address when another account uses this one', async () => {
    serve({ waiting: ana }, { confirm: refuse(409, '/problems/email-in-use') });
    renderApp('/account');
    await openRow(ENTER_CODE);
    await enterCode();
    expect(await problem()).toBe('Another Revue account uses this email. Use a different one.');
    expect(document.activeElement).toBe(button('Edit email'));
    expect(rowWords()).toBe(NOT_CONFIRMED);

    await press('Edit email');
    expect(field('Email address').value).toBe(ana);
    expect(document.activeElement).toBe(field('Email address'));
    await press('Back');
    expect(document.activeElement).toBe(button('Edit email'));

    await press('Edit email');
    await sendCode(newAna);
    expect(field('8-digit code')).toBeDefined();
    expect(rowWords()).toBe(ENTER_CODE);
    expect(region().getByText(newAna)).toBeDefined();
  });

  it('corrects a mistyped address and can go back to the code', async () => {
    const server = serve({ waiting: ana });
    renderApp('/account');
    await openRow(ENTER_CODE);
    await press('Edit email');
    await press('Back');
    expect(document.activeElement).toBe(button('Edit email'));

    await press('Edit email');
    await sendCode(newAna);
    expect(server.sent('propose')).toEqual([{ email: newAna, password }]);
    expect(region().getByText(newAna)).toBeDefined();
  });

  it('sends another code after the pause and clears the old one', async () => {
    const server = serve();
    renderApp('/account');
    await openRow(ADD);
    await sendCode(ana);
    expect(region().getByText(/^Send again/).textContent).toMatch(/^Send again in (60|59)s/);
    expect(region().queryByRole('button', { name: 'Send a new code' })).toBeNull();

    await passTime(61_000);
    type('8-digit code', '1234');
    await press('Send a new code');
    expect(server.sent('resend')).toHaveLength(1);
    expect(field('8-digit code').value).toBe('');
    expect(document.activeElement).toBe(field('8-digit code'));
  });

  it.each([
    ['/problems/too-many-codes', 18 * 3600],
    ['/problems/email-limit-reached', 18 * 3600],
  ])('keeps the newest code usable after the daily limit %s', async (limitType, seconds) => {
    vi.setSystemTime(new Date(2026, 11, 23, 14, 0));
    serve({ waiting: ana }, { resend: limit(limitType, seconds) });
    renderApp('/account');
    await openRow(ENTER_CODE);
    await press('Send a new code');
    expect(await problem()).toBe('We can’t send another code until 8:00\u00a0AM tomorrow. The newest one still works.');
    expect(region().queryByText('No email? Check spam.')).toBeNull();
    expect(document.activeElement).toBe(field('8-digit code'));
    await enterCode();
    expect(await screen.findByText('Recovery email added')).toBeDefined();
  });

  it('keeps both buttons working after the network’s daily limit', async () => {
    vi.setSystemTime(new Date(2026, 11, 23, 14, 0));
    serve({ waiting: ana }, { resend: refusedForTheDay });
    renderApp('/account');
    await openRow(ENTER_CODE);
    await press('Send a new code');
    expect(await problem()).toBe(DAY_LIMIT_TEXT);
    expect(isUnavailable('Send a new code')).toBe(false);
    await passTime(18 * 3_600_000 + 1_000);
    expect(await problem()).toBe('You can try again now.');
    await enterCode();
    expect(await screen.findByText('Recovery email added')).toBeDefined();
  });

  it('counts down when the last code was sent less than a minute ago', async () => {
    serve({ waiting: ana }, { resend: limit('/problems/too-many-codes', 30) });
    renderApp('/account');
    await openRow(ENTER_CODE);
    await press('Send a new code');
    expect(region().getByText(/^Send again/).textContent).toMatch(/^Send again in (30|29)s/);
    expect(region().queryByRole('alert')).toBeNull();
    expect(document.activeElement).toBe(field('8-digit code'));
  });

  it('says that email is off and keeps the newest code usable', async () => {
    serve({ waiting: ana }, { resend: refuse(503, '/problems/email-unavailable') });
    renderApp('/account');
    await openRow(ENTER_CODE);
    await press('Send a new code');
    expect(await problem()).toBe('We can’t send emails right now. Try again later.');
    await enterCode();
    expect(await screen.findByText('Recovery email added')).toBeDefined();
  });

  it('confirms when only the answer was lost', async () => {
    serve(
      { waiting: ana },
      {
        confirm: (email, values) => {
          Object.assign(email, { verified: ana, waiting: null });
          return lost(email, values);
        },
      },
    );
    renderApp('/account');
    await openRow(ENTER_CODE);
    await enterCode();
    expect(await screen.findByText('Recovery email added')).toBeDefined();
    expect(rowWords()).toBe(saved(ana));
  });

  it('keeps the code for another try when it never arrived', async () => {
    serve({ waiting: ana }, { confirm: lost });
    renderApp('/account');
    await openRow(ENTER_CODE);
    await enterCode();
    expect(await problem()).toBe('We couldn’t check the code. Check your connection and try again.');
    expect(field('8-digit code').value).toBe('1234 5678');
    expect(field('8-digit code').getAttribute('aria-invalid')).toBeNull();
  });

  it('can’t tell whether a lost request sent a new code, so it asks to check', async () => {
    serve({ waiting: ana }, { resend: lost });
    renderApp('/account');
    await openRow(ENTER_CODE);
    await press('Send a new code');
    expect(await problem()).toBe('We couldn’t confirm the request. Check your connection and try again.');
    expect(field('8-digit code')).toBeDefined();
  });

  it('brings the field back when it can’t tell whether a new code replaced an ended one', async () => {
    serve({ waiting: ana }, { confirm: refuse(400, '/problems/code-ended'), resend: lost });
    renderApp('/account');
    await openRow(ENTER_CODE);
    await enterCode();
    await press('Send code');
    expect(await problem()).toBe('We couldn’t confirm the request. Check your connection and try again.');
    expect(document.activeElement).toBe(field('8-digit code'));
  });

  it.each(['confirm', 'resend'] as const)(
    'asks for the address again when it stopped waiting before %s',
    async (action) => {
      const ended: Answer = (email, values) => {
        email.waiting = null;
        return refuse(400, '/problems/code-ended')(email, values);
      };
      serve({ waiting: ana }, { [action]: ended });
      renderApp('/account');
      await openRow(ENTER_CODE);
      if (action === 'confirm') await enterCode();
      else await press('Send a new code');
      expect(await problem()).toBe('That email wasn’t confirmed. Enter it again.');
      expect(field('Email address').value).toBe('');
      expect(document.activeElement).toBe(field('Email address'));
      expect(rowWords()).toBe(ADD);
    },
  );

  it('shows the address another tab chose', async () => {
    const replaced: Answer = (email, values) => {
      email.waiting = newAna;
      return refuse(400, '/problems/code-ended')(email, values);
    };
    serve({ waiting: ana }, { confirm: replaced });
    renderApp('/account');
    await openRow(ENTER_CODE);
    field('8-digit code').focus();
    await enterCode();
    expect(await region().findByText(newAna)).toBeDefined();
    expect(field('8-digit code').value).toBe('');
    expect(document.activeElement).toBe(row());
  });

  it('keeps the focus on the row when another tab confirmed the address', async () => {
    const server = serve({ waiting: ana });
    renderApp('/account');
    await openRow(ENTER_CODE);
    field('8-digit code').focus();
    Object.assign(server.email, { verified: ana, waiting: null });
    await returnToPage();
    await waitFor(() => expect(button('Change')).toBeDefined());
    expect(document.activeElement).toBe(row());
  });

  it('stays confirmed when an older read of the saved state arrives late', async () => {
    const server = serve({ waiting: ana });
    renderApp('/account');
    await openRow(ENTER_CODE);
    let arrive = () => {};
    server.answers.read = (email) => {
      const older = jsonResponse(200, email);
      return new Promise((resolve) => {
        arrive = () => resolve(older);
      });
    };
    await returnToPage();
    await enterCode();
    await screen.findByText('Recovery email added');
    await act(async () => {
      arrive();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(rowWords()).toBe(saved(ana));
  });

  it('asks for the address again after a password change ended it', async () => {
    serve({ waiting: ana });
    renderApp('/account');
    await waitFor(() => expect(rowWords()).toBe(ENTER_CODE));
    fireEvent.click(screen.getByRole('button', { name: 'Password' }));
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: password } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: crypto.randomUUID() } });
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    await waitFor(() => expect(rowWords()).toBe(ADD));
  });

  it('drops the address on Cancel', async () => {
    const server = serve({ waiting: ana });
    renderApp('/account#recovery-email');
    await screen.findByLabelText('8-digit code');
    await press('Cancel');
    expect(server.sent('cancel')).toHaveLength(1);
    expect(isOpen()).toBe(false);
    expect(rowWords()).toBe(ADD);
    expect(document.activeElement).toBe(row());
  });

  it.each([
    ['the code field', () => field('8-digit code')],
    ['Edit email', () => button('Edit email')],
    ['Send a new code', () => button('Send a new code')],
  ])('closes on Escape from %s, keeps the address waiting and stays closed after a reload', async (_, control) => {
    const server = serve({ waiting: ana });
    const { router } = renderApp(['/help', '/account']);
    await openRow(ENTER_CODE);
    expect(router.state.location.hash).toBe('#recovery-email');
    fireEvent.keyDown(control(), { key: 'Escape' });
    expect(isOpen()).toBe(false);
    expect(rowWords()).toBe(ENTER_CODE);
    expect(document.activeElement).toBe(row());
    expect(server.sent('cancel')).toHaveLength(0);
    expect(router.state.location.hash).toBe('');
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe('/help');
  });
});

describe('a confirmed recovery email', () => {
  it('changes to a new address and keeps the old one until then', async () => {
    const server = serve({ verified: ana });
    renderApp('/account');
    await openRow(saved(ana));
    await press('Change');
    expect(document.activeElement).toBe(field('New email address'));
    expect(region().getByText('Your current email stays until you confirm the new one.')).toBeDefined();
    await sendCode(ana.toUpperCase(), 'New email address');
    expect(await problem()).toBe('That’s already your recovery email.');
    expect(server.sent('propose')).toHaveLength(0);

    await sendCode(newAna, 'New email address');
    expect(region().getByText(ana).parentElement?.textContent).toBe(`${ana} stays until you confirm the new one.`);
    await enterCode();
    expect(await screen.findByText('Recovery email changed')).toBeDefined();
    expect(rowWords()).toBe(saved(newAna));
  });

  it('keeps the old address when the change is canceled', async () => {
    serve({ verified: ana, waiting: newAna });
    renderApp('/account');
    await openRow(CHANGING);
    await press('Cancel');
    expect(await screen.findByText('Change canceled')).toBeDefined();
    expect(rowWords()).toBe(saved(ana));
  });

  it.each([
    ['only the answer was lost', true],
    ['the request never arrived', false],
  ])('settles a cancel when %s', async (_, arrives) => {
    serve(
      { verified: ana, waiting: newAna },
      {
        cancel: (email, values) => {
          if (arrives) email.waiting = null;
          return lost(email, values);
        },
      },
    );
    renderApp('/account');
    await openRow(CHANGING);
    await press('Cancel');
    if (arrives) expect(await screen.findByText('Change canceled')).toBeDefined();
    else expect(await problem()).toContain('We couldn’t reach Revue. Your account hasn’t changed.');
    expect(isOpen()).toBe(!arrives);
  });

  it('is removed only with the password', async () => {
    const server = serve({ verified: ana }, { removal: refuse(400, '/problems/wrong-password') });
    renderApp('/account');
    await openRow(saved(ana));
    await press('Remove');
    expect(region().getByRole('form', { name: 'Remove recovery email?' })).toBeDefined();
    expect(document.activeElement).toBe(button('Keep'));
    type('Revue password', 'wrong');
    await press('Remove');
    expect(await problem()).toBe('That password isn’t right.');
    expect(document.activeElement).toBe(field('Revue password'));

    delete server.answers.removal;
    type('Revue password', password);
    await press('Remove');
    expect(server.sent('removal').at(-1)).toEqual({ password });
    expect(await screen.findByText('Recovery email removed')).toBeDefined();
    expect(rowWords()).toBe(REMOVED);
    expect(document.activeElement).toBe(row());
  });

  it('stays when the learner keeps it', async () => {
    serve({ verified: ana });
    renderApp('/account');
    await openRow(saved(ana));
    await press('Remove');
    await press('Keep');
    expect(isOpen()).toBe(false);
    expect(rowWords()).toBe(saved(ana));
  });

  it.each([
    ['only the answer was lost', true],
    ['the request never arrived', false],
  ])('settles a removal when %s', async (_, arrives) => {
    serve(
      { verified: ana },
      {
        removal: (email, values) => {
          if (arrives) email.verified = null;
          return lost(email, values);
        },
      },
    );
    renderApp('/account');
    await openRow(saved(ana));
    await press('Remove');
    type('Revue password', password);
    await press('Remove');
    if (arrives) expect(await screen.findByText('Recovery email removed')).toBeDefined();
    else expect(await problem()).toContain('We couldn’t reach Revue. Your account hasn’t changed.');
  });

  it('counts down after too many wrong passwords', async () => {
    serve({ verified: ana }, { removal: limit(undefined, 45) });
    renderApp('/account');
    await openRow(saved(ana));
    await press('Remove');
    type('Revue password', password);
    await press('Remove');
    expect(await problem()).toMatch(/^Too many tries\. You can try again in 4\d\sseconds/);
    expect(isUnavailable('Remove')).toBe(true);
  });
});

describe('the recovery email row', () => {
  it.each([
    ['nothing was added', null, '/account'],
    ['a code can’t be checked', ana, '/account#recovery-email'],
  ])('is left out when email is off and %s', async (_, waiting, path) => {
    serve({ available: false, waiting });
    renderApp(path);
    await screen.findByRole('button', { name: 'Password' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Recovery email' })).toBeNull());
  });

  it('offers only removal when email is off, and stays afterwards', async () => {
    serve({ available: false, verified: ana, waiting: newAna });
    renderApp('/account');
    await openRow(saved(ana));
    expect(region().getByText('We can’t send emails right now, so you can only remove it.')).toBeDefined();
    expect(region().queryByRole('button', { name: 'Change' })).toBeNull();
    await press('Remove');
    type('Revue password', password);
    await press('Remove');
    expect(await screen.findByText('Recovery email removed')).toBeDefined();
    expect(document.activeElement).toBe(row());
  });

  it('keeps the code on screen when email goes off before the learner comes back to the page', async () => {
    const server = serve({ waiting: ana });
    renderApp('/account');
    await openRow(ENTER_CODE);
    server.email.available = false;
    type('8-digit code', '1234');
    await returnToPage();
    expect(field('8-digit code').value).toBe('1234');
  });

  it('says that email went off while the form was open', async () => {
    serve({}, { propose: refuse(503, '/problems/email-unavailable') });
    renderApp('/account');
    await openRow(ADD);
    await sendCode(ana);
    expect(await problem()).toBe('We can’t send emails right now. Try again later.');
    expect(field('Email address').value).toBe(ana);
  });

  it('can load again after a failure', async () => {
    const server = serve({ verified: ana }, { read: refuse(500) });
    renderApp('/account');
    await waitFor(() => expect(rowWords()).toBe(FAILED));
    delete server.answers.read;
    row().focus();
    await openRow(FAILED);
    await waitFor(() => expect(rowWords()).toBe(saved(ana)));
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(row());
  });

  it('stays when the learner loads it again and email turns out to be off', async () => {
    const server = serve({ available: false }, { read: refuse(500) });
    renderApp('/account');
    await waitFor(() => expect(rowWords()).toBe(FAILED));
    delete server.answers.read;
    row().focus();
    await openRow(FAILED);
    await waitFor(() => expect(rowWords()).toBe(REMOVED));
    expect(document.activeElement).toBe(row());
  });

  it('asks for an email again when a load that failed on an earlier visit now works', async () => {
    const server = serve({}, { read: refuse(500) });
    const { router } = renderApp('/account');
    await waitFor(() => expect(rowWords()).toBe(FAILED));
    delete server.answers.read;
    await act(() => router.navigate('/library'));
    await act(() => router.navigate('/account'));
    await waitFor(() => expect(rowWords()).toBe(ADD));
  });

  it('stays hidden while email is off, even when a later refresh fails', async () => {
    const server = serve({ available: false });
    const { router } = renderApp('/account');
    await screen.findByRole('radio', { name: '10 per day' });
    server.answers.read = refuse(500);
    await act(() => router.navigate('/library'));
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * 60_000);
    const reads = () => vi.mocked(fetch).mock.calls.filter(([path]) => path === EMAIL).length;
    const before = reads();
    await act(() => router.navigate('/account'));
    await screen.findByRole('radio', { name: '10 per day' });
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
    await act(async () => {});
    expect(screen.queryByText(/recovery email/i, { selector: 'h3 span' })).toBeNull();
  });

  it('keeps its place under Signing in when a slow answer says that no email was added', async () => {
    let answer = () => {};
    serve({}, { read: (email) => new Promise((resolve) => (answer = () => resolve(jsonResponse(200, email)))) });
    renderApp('/account');
    await waitFor(() => expect(rowWords()).toBe('Recovery email: Loading…'));
    const place = row();
    await act(async () => answer());
    await waitFor(() => expect(rowWords()).toBe(REMOVED));
    expect(row()).toBe(place);
  });

  it.each([
    ['sending a code', {}, 'propose', () => sendCode(ana)],
    ['confirming', { waiting: ana }, 'confirm', () => enterCode()],
    ['asking for a new code', { waiting: ana }, 'resend', () => press('Send a new code')],
    ['canceling', { waiting: ana }, 'cancel', () => press('Cancel')],
    [
      'removing',
      { verified: ana },
      'removal',
      async () => {
        await press('Remove');
        type('Revue password', password);
        await press('Remove');
      },
    ],
  ] as [string, Partial<Email>, Action, () => Promise<void>][])(
    'opens sign-in when the session ended before %s',
    async (_, start, action, act_) => {
      const server = serve(start, {
        [action]: () => {
          server.session.signedIn = false;
          return jsonResponse(401);
        },
      });
      const { router } = renderApp('/account#recovery-email');
      await waitFor(() => expect(isOpen()).toBe(true));
      await region().findAllByRole('button', { name: /^(Send code|Confirm|Remove)$/ });
      await act_();
      expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeDefined();
      expect(router.state.location.search).toBe('?returnTo=%2Faccount');
    },
  );

  it('says that the email hasn’t changed when another tab changed the sign-in', async () => {
    serve({ waiting: ana }, { confirm: () => jsonResponse(403) });
    renderApp('/account');
    await openRow(ENTER_CODE);
    await enterCode();
    expect(await problem()).toBe(
      'Your sign-in changed in another tab, so your recovery email hasn’t changed. Try again.',
    );
  });
});
