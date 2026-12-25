import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cloudflareRefusal, NETWORK_BUSY, NETWORK_DAY_LIMIT, seenText, spokenText } from '../../../test/networkLimits';
import type { AccountGateway } from '../application/account';
import { httpAccount } from '../infrastructure/httpAccount';
import { AccountProvider } from './AccountProvider';
import { AccountForm } from './AccountForm';
import { lastResetCodeRequest, noteResetCodeRequest } from './resetCodeRequest';

const testPassword = crypto.randomUUID().slice(0, 8);

function EmailQuestion() {
  const { search } = useLocation();
  return <p>Email question{search}</p>;
}

function setup(register = true, entry = '/register') {
  const gateway: AccountGateway = {
    verifyInvite: vi.fn(),
    hasSignupGrant: vi.fn(),
    signupPaused: vi.fn().mockResolvedValue(false),
    prepareWrite: vi.fn(),
    signupCheckKey: vi.fn().mockResolvedValue(null),
    startSignupCheck: vi.fn(),
    signedIn: vi.fn().mockResolvedValue(false),
    register: vi.fn().mockResolvedValue({ username: 'student' }),
    signIn: vi.fn().mockResolvedValue({ username: 'student' }),
    signOut: vi.fn().mockResolvedValue(undefined),
    current: vi.fn().mockResolvedValue(null),
    studySettings: vi.fn().mockResolvedValue({ dailyNewCardLimit: 10 }),
    saveStudySettings: vi.fn(),
    changePassword: vi.fn(),
    requestResetCode: vi.fn(),
    resetPassword: vi.fn(),
    recoveryEmail: vi.fn().mockResolvedValue({ available: true, verified: null, waiting: null }),
    proposeRecoveryEmail: vi.fn(),
    resendEmailCode: vi.fn(),
    confirmRecoveryEmail: vi.fn(),
    cancelRecoveryEmail: vi.fn(),
    removeRecoveryEmail: vi.fn(),
    requestDeletion: vi.fn(),
    deletionDeadline: vi.fn(),
    cancelDeletion: vi.fn(),
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[entry]}>
        <AccountProvider gateway={gateway}>
          <Routes>
            <Route path="/register" element={<AccountForm register={register} />} />
            <Route path="/sign-in" element={<AccountForm />} />
            <Route path="/sets/example" element={<p>Original set</p>} />
            <Route path="/today" element={<p>Today ready</p>} />
            <Route path="/signup-email" element={<EmailQuestion />} />
          </Routes>
        </AccountProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return gateway;
}

async function submitRateLimitedSignup(retryAfter: string | null) {
  const gateway = setup(true, '/register?returnTo=%2Fsets%2Fexample');
  const headers = new Headers();
  if (retryAfter !== null) headers.set('Retry-After', retryAfter);
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ token: 'form-token', headerName: 'X-XSRF-TOKEN' }))
    .mockResolvedValueOnce(new Response(null, { status: 429, headers }))
    .mockResolvedValueOnce(Response.json({ username: 'student' }));
  vi.stubGlobal('fetch', fetcher);
  vi.mocked(gateway.register).mockImplementation(httpAccount.register);
  const username = screen.getByLabelText('Username') as HTMLInputElement;
  const password = screen.getByLabelText('Password') as HTMLInputElement;
  fireEvent.change(username, { target: { value: 'student' } });
  fireEvent.change(password, { target: { value: testPassword } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
  });
  return { gateway, username, password };
}

describe('pilot account forms', () => {
  it('asks for one new password, which shows its text once the learner types', () => {
    setup();
    const password = screen.getByLabelText('Password') as HTMLInputElement;
    expect(document.querySelectorAll('input[name^="password"]')).toHaveLength(1);
    expect(password.minLength).toBe(8);
    expect(screen.getByText('8–64 characters. Spaces are welcome.')).toBeTruthy();

    expect(password.type).toBe('password');
    fireEvent.change(password, { target: { value: testPassword } });
    expect(password.type).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(password.type).toBe('password');
    expect(password.value).toBe(testPassword);
  });

  it('lets an older password of 6 characters sign in', () => {
    setup(false);
    expect((screen.getByLabelText('Password') as HTMLInputElement).minLength).toBe(6);
  });

  it('stops a phone from correcting the typed username or email', () => {
    setup(false);
    const name = screen.getByLabelText('Username or email');
    expect(name.getAttribute('autocorrect')).toBe('off');
    expect(name.getAttribute('autocapitalize')).toBe('none');
  });

  it('registers with an eight-character password, then asks for a recovery email', async () => {
    const gateway = setup();
    const username = screen.getByRole('textbox', { name: /Username/ });
    const password = screen.getByLabelText(/^Password/);
    expect(username.getAttribute('autocomplete')).toBe('username');
    expect(password.getAttribute('autocomplete')).toBe('new-password');
    fireEvent.change(username, { target: { value: 'student' } });
    fireEvent.change(password, { target: { value: testPassword } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await screen.findByText('Email question');
    expect(gateway.register).toHaveBeenCalledWith({ username: 'student', password: testPassword });
  });

  it('opens policy notices separately so reading them keeps the signup form mounted', () => {
    setup();
    const policies = screen.getByRole('navigation', { name: 'Help and policies' });
    for (const link of policies.querySelectorAll('a[href^="/"]')) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noreferrer');
      expect(link.textContent).toContain('opens in a new tab');
    }
    expect((screen.getByRole('button', { name: 'Create account' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('enables signup without asking for email on the same page', () => {
    setup();
    expect((screen.getByRole('button', { name: 'Create account' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole('textbox', { name: /email/i })).toBeNull();
  });

  it('preserves the set when switching to sign-in', async () => {
    const gateway = setup(true, '/register?returnTo=%2Fsets%2Fexample');
    const links = screen.getAllByRole('link', { name: 'Sign in' });
    for (const link of links) expect(link.getAttribute('href')).toBe('/sign-in?returnTo=%2Fsets%2Fexample');
    fireEvent.click(links[0]);
    fireEvent.change(screen.getByRole('textbox', { name: /Username/ }), { target: { value: 'student' } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: testPassword } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByText('Original set');
    expect(gateway.signIn).toHaveBeenCalledWith('student', testPassword);
  });

  it('forgets who asked for a reset code in this tab after signing in', async () => {
    noteResetCodeRequest('student');
    setup(false, '/sign-in');
    fireEvent.change(screen.getByRole('textbox', { name: 'Username or email' }), { target: { value: 'student' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: testPassword } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByText('Today ready');
    expect(lastResetCodeRequest()).toBeNull();
  });

  it('clears the signup password after a server rejection while preserving the username', async () => {
    const gateway = setup();
    vi.mocked(gateway.register).mockRejectedValue(new Error('Please try again.'));
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'student' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: testPassword } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await screen.findByRole('alert');
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Username') as HTMLInputElement).value).toBe('student');
  });

  it.each([
    { description: 'a one-second delay', seconds: 1, label: '1 second' },
    { description: 'a 60-second delay', seconds: 60, label: '60 seconds' },
    { description: 'a delay just over a minute', seconds: 61, label: '61 seconds' },
    { description: 'a delay just over a day', seconds: 86_401, label: '25 hours' },
    { description: 'a 30-day delay', seconds: 2_592_000, label: '30 days' },
    { description: 'an HTTP date', seconds: 60, label: '60 seconds', useHttpDate: true },
    { description: 'a backward clock correction', seconds: 60, label: '60 seconds', clockShiftMs: -3_600_000 },
  ])(
    'keeps signup entries and honors $description on a confirmed 429',
    async ({ seconds, label, useHttpDate, clockShiftMs }) => {
      vi.useFakeTimers({ now: new Date(2026, 10, 27, 9) });
      try {
        const retryAt = new Date(Date.now() + seconds * 1000);
        const retryAfter = useHttpDate ? retryAt.toUTCString() : String(seconds);
        const { gateway, username, password } = await submitRateLimitedSignup(retryAfter);
        const alert = screen.getByRole('alert');
        expect(alert.textContent).toBe('Signup is busy. Your entries are still here.');
        expect(username.value).toBe('student');
        expect(password.value).toBe(testPassword);
        const submit = screen.getByRole('button', { name: /^Try again in / }) as HTMLButtonElement;
        expect(submit.textContent).toBe(`Try again in ${label.replace(' ', '\u00a0')}`);
        expect(submit.disabled).toBe(true);
        fireEvent.submit(submit.form as HTMLFormElement);
        if (clockShiftMs) vi.setSystemTime(Date.now() + clockShiftMs);
        const sampleMs = seconds === 60 ? 55_000 : 0;
        await act(() => vi.advanceTimersByTimeAsync(sampleMs));
        if (seconds === 60) expect(submit.textContent).toBe('Try again in 5\u00a0seconds');
        expect(alert.textContent).toBe('Signup is busy. Your entries are still here.');
        expect(submit.disabled).toBe(true);
        await act(() => vi.advanceTimersByTimeAsync(seconds * 1000 - sampleMs - 1));
        expect(submit.disabled).toBe(true);
        expect(submit.textContent).toBe('Try again in 1\u00a0second');
        expect(gateway.register).toHaveBeenCalledTimes(1);

        username.focus();
        await act(() => vi.advanceTimersByTimeAsync(1));
        expect(screen.getByRole('alert').textContent).toContain('You can try again now');
        expect(document.activeElement).toBe(username);
        expect(submit.disabled).toBe(false);
        expect(gateway.register).toHaveBeenCalledTimes(1);
        await act(async () => {
          fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        });
        expect(screen.getByText('Email question?returnTo=%2Fsets%2Fexample')).toBeTruthy();
        expect(gateway.register).toHaveBeenNthCalledWith(2, { username: 'student', password: testPassword });
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('offers a manual retry on wake after the server wait elapsed during sleep', async () => {
    vi.useFakeTimers();
    try {
      const { gateway, password } = await submitRateLimitedSignup('60');
      const elapsedBeforeSleep = performance.now();
      vi.setSystemTime(Date.now() + 70_000);
      expect(performance.now()).toBe(elapsedBeforeSleep);

      await act(async () => {
        fireEvent(document, new Event('visibilitychange'));
      });

      expect((screen.getByRole('button', { name: 'Try again' }) as HTMLButtonElement).disabled).toBe(false);
      expect(password.value).toBe(testPassword);
      expect(gateway.register).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([null, '0', 'invalid-date'])('offers an immediate manual retry for Retry-After %s', async (header) => {
    const { gateway, password } = await submitRateLimitedSignup(header);
    expect(screen.getByRole('alert').textContent).toBe('Signup was busy. You can try again now.');
    expect((screen.getByRole('button', { name: 'Try again' }) as HTMLButtonElement).disabled).toBe(false);
    expect(password.value).toBe(testPassword);
    expect(gateway.register).toHaveBeenCalledTimes(1);
  });

  it('keeps sign-in entries and allows a manual retry after the server wait', async () => {
    const gateway = setup(false);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ token: 'form-token', headerName: 'X-XSRF-TOKEN' }))
        .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '1' } })),
    );
    vi.mocked(gateway.signIn).mockImplementation(httpAccount.signIn);
    const password = screen.getByLabelText('Password') as HTMLInputElement;
    fireEvent.change(screen.getByLabelText('Username or email'), { target: { value: 'student' } });
    fireEvent.change(password, { target: { value: testPassword } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Sign-in is busy. Your entries are still here.');
    expect(password.value).toBe(testPassword);
    expect((screen.getByRole('button', { name: /Try again in/ }) as HTMLButtonElement).disabled).toBe(true);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(gateway.signIn).toHaveBeenCalledTimes(1);
    vi.mocked(gateway.signIn).mockResolvedValue({ username: 'student' });
    fireEvent.click(retry);
    await waitFor(() => expect(gateway.signIn).toHaveBeenCalledTimes(2));
    expect(gateway.signIn).toHaveBeenLastCalledWith('student', testPassword);
  });

  it('asks for the form token once, when a field first gets focus', () => {
    const gateway = setup(false, '/sign-in');
    expect(gateway.prepareWrite).not.toHaveBeenCalled();

    fireEvent.focus(screen.getByLabelText('Username or email'));
    expect(gateway.prepareWrite).toHaveBeenCalledTimes(1);

    fireEvent.input(screen.getByLabelText('Username or email'), { target: { value: 'student' } });
    fireEvent.focus(screen.getByLabelText('Password'));
    expect(gateway.prepareWrite).toHaveBeenCalledTimes(1);
  });

  it('clears the current password after a rejected sign-in and accepts a retry', async () => {
    const gateway = setup(false);
    const credentialError = 'Username, email or password is incorrect';
    const signInResponse = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ detail: credentialError }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ username: 'student' }));
    vi.stubGlobal('fetch', async (path: string) => {
      if (path === '/api/v1/auth/csrf') return Response.json({ token: 'form-token', headerName: 'X-XSRF-TOKEN' });
      if (path === '/api/v1/auth/login') return signInResponse();
      return new Response(null, { status: 404 });
    });
    vi.mocked(gateway.signIn).mockImplementation(httpAccount.signIn);
    const password = screen.getByLabelText(/^Password/) as HTMLInputElement;
    const username = screen.getByRole('textbox', { name: /Username/ }) as HTMLInputElement;
    expect(password.getAttribute('autocomplete')).toBe('current-password');
    fireEvent.change(username, { target: { value: 'student' } });
    fireEvent.change(password, { target: { value: testPassword } });
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(password.type).toBe('text');
    expect(password.value).toBe(testPassword);
    expect(gateway.signIn).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(password.type).toBe('password');
    expect(password.value).toBe(testPassword);
    expect(gateway.signIn).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('alert');
    await waitFor(() => expect(password.value).toBe(''));
    expect(screen.getByRole('alert').textContent).toBe(credentialError);
    expect(document.activeElement).toBe(screen.getByRole('alert'));
    expect(username.value).toBe('student');
    fireEvent.change(password, { target: { value: testPassword } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByText('Today ready');
    expect(gateway.signIn).toHaveBeenCalledTimes(2);
  });
});

describe('a form refused because of its network', () => {
  const MINUTE_S = 60;
  const HOUR_S = 3600;
  const TRY_ANOTHER = 'try another connection, such as mobile data or Wi-Fi';

  function refusedByNetwork(type: string, seconds: number, passwordResetHelps?: boolean) {
    return Response.json({ type, passwordResetHelps }, { status: 429, headers: { 'Retry-After': String(seconds) } });
  }

  async function submitTo(register: boolean, ...answers: Response[]) {
    vi.useFakeTimers({ now: new Date(2026, 11, 23, 14, 0) });
    const gateway = setup(register);
    const token = () => Response.json({ token: 'form-token', headerName: 'X-XSRF-TOKEN' });
    vi.stubGlobal('fetch', async (path: string) => (path === '/api/v1/auth/csrf' ? token() : answers.shift()));
    vi.mocked(gateway.register).mockImplementation(httpAccount.register);
    vi.mocked(gateway.signIn).mockImplementation(httpAccount.signIn);
    const nameLabel = register ? 'Username' : 'Username or email';
    fireEvent.change(screen.getByLabelText(nameLabel), { target: { value: 'student' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: testPassword } });
    await press(register ? 'Create account' : 'Sign in');
  }

  async function press(name: string) {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name }));
    });
  }

  const alert = () => screen.getByRole('alert');
  const typedPassword = () => screen.getByLabelText<HTMLInputElement>('Password').value;

  afterEach(() => vi.useRealTimers());

  it.each([
    [
      'sign-in',
      false,
      refusedByNetwork(NETWORK_BUSY, 8 * MINUTE_S),
      'Too many wrong tries from your network. Wait 8\u00a0minutes. Your entries are still here.',
      'Too many wrong tries from your network. Wait a few minutes. Your entries are still here.',
    ],
    [
      'wrong passwords for one name',
      false,
      refusedByNetwork(NETWORK_BUSY, 8 * MINUTE_S, true),
      'Too many wrong passwords. Reset your password by email, or wait 8\u00a0minutes.',
      'Too many wrong passwords. Reset your password by email, or wait a few minutes.',
    ],
    [
      'signup, for ten minutes',
      true,
      refusedByNetwork(NETWORK_BUSY, 8 * MINUTE_S),
      `Too many tries from your network. Wait 8\u00a0minutes, or ${TRY_ANOTHER}. Your entries are still here.`,
      `Too many tries from your network. Wait a few minutes, or ${TRY_ANOTHER}. Your entries are still here.`,
    ],
    [
      'signup, for the day',
      true,
      refusedByNetwork(NETWORK_DAY_LIMIT, 18 * HOUR_S),
      'Many accounts were made from your network today. Try another connection, such as mobile data or Wi-Fi, or come back after 8:00\u00a0AM tomorrow.',
      'Many accounts were made from your network today. Try another connection, such as mobile data or Wi-Fi, or come back after 8:00\u00a0AM tomorrow.',
    ],
  ])('says how to go on after %s', async (_, register, answer, seen, spoken) => {
    await submitTo(register, answer);
    expect(seenText(alert())).toBe(seen);
    expect(spokenText(alert())).toBe(spoken);
    expect(document.activeElement).toBe(alert());
    expect(typedPassword()).toBe(testPassword);

    await act(() => vi.advanceTimersByTimeAsync(18 * HOUR_S * 1000));
    expect(alert().textContent).toBe('You can try again now. Your entries are still here.');
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveProperty('disabled', false);
  });

  it('offers a reset for the typed name until the wait is over', async () => {
    await submitTo(false, refusedByNetwork(NETWORK_BUSY, 8 * MINUTE_S, true));
    expect(screen.queryByRole('link', { name: 'Forgot password?' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveProperty('disabled', false);
    const reset = screen.getByRole('link', { name: 'Reset password' });
    reset.focus();

    await act(() => vi.advanceTimersByTimeAsync(8 * MINUTE_S * 1000));
    expect(reset.isConnected).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('link', { name: 'Forgot password?' })).toBeTruthy();
  });

  it('keeps the usual actions when a reset can’t end the wait', async () => {
    await submitTo(false, refusedByNetwork(NETWORK_BUSY, 8 * MINUTE_S));
    expect(screen.queryByRole('link', { name: 'Reset password' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Forgot password?' })).toBeTruthy();
  });

  it('signs in at once from another connection', async () => {
    await submitTo(false, refusedByNetwork(NETWORK_BUSY, 8 * MINUTE_S), Response.json({ username: 'student' }));
    await press('Try again');
    expect(screen.getByText('Today ready')).toBeTruthy();
  });

  it('lets a learner retry after another connection answers that the password is wrong', async () => {
    const wrongPassword = Response.json({ detail: 'Username, email or password is incorrect' }, { status: 401 });
    const refused = refusedByNetwork(NETWORK_BUSY, 8 * MINUTE_S);
    await submitTo(false, refused, wrongPassword, Response.json({ username: 'student' }));
    await press('Try again');
    expect(alert().textContent).toBe('Username, email or password is incorrect');
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: testPassword } });
    await press('Sign in');
    expect(screen.getByText('Today ready')).toBeTruthy();
  });

  it('waits when another connection reaches a busy server', async () => {
    const busy = new Response(null, { status: 429, headers: { 'Retry-After': '5' } });
    await submitTo(false, refusedByNetwork(NETWORK_BUSY, 8 * MINUTE_S), busy);
    await press('Try again');
    expect(alert().textContent).toBe('Sign-in is busy. Your entries are still here.');
    expect(screen.getByRole('button', { name: 'Try again in 5\u00a0seconds' })).toHaveProperty('disabled', true);
  });

  it.each([
    [false, 'Sign-in is busy. Your entries are still here.'],
    [true, 'Signup is busy. Your entries are still here.'],
  ])('waits out Cloudflare’s own refusal, with signup %s', async (register, message) => {
    await submitTo(register, cloudflareRefusal('10'));
    expect(alert().textContent).toBe(message);
    expect(screen.getByRole('button', { name: 'Try again in 10\u00a0seconds' })).toHaveProperty('disabled', true);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveProperty('disabled', false);
    expect(typedPassword()).toBe(testPassword);
  });
});
