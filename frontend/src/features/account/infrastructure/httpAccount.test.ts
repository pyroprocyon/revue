import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountGateway } from '../application/account';
import { signupConsentVersions } from '../application/signupConsent';
import { cloudflareRefusal, NETWORK_DAY_LIMIT } from '../../../test/networkLimits';

beforeEach(() => {
  vi.resetModules();
});

const generatedPassword = crypto.randomUUID();

function csrfAnswer() {
  return Response.json({ token: 'synthetic-csrf', headerName: 'X-XSRF-TOKEN' });
}

function answerWhoseBodyStalls() {
  const body = new ReadableStream({
    start(controller) {
      controller.error(new DOMException('signal timed out', 'TimeoutError'));
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
}

async function accountAnswering(...answers: (Response | Error)[]) {
  const waiting = [...answers];
  const fetcher = vi.fn(async (path: string, _init?: RequestInit) => {
    if (path === '/api/v1/auth/csrf') return csrfAnswer();
    const answer = waiting.shift();
    if (answer instanceof Error || !answer) throw answer ?? new Error(`Unexpected request to ${path}`);
    return answer;
  });
  vi.stubGlobal('fetch', fetcher);
  const { httpAccount } = await import('./httpAccount');
  const { sessionSnapshot } = await import('../../../shared/navigation/sessionChanges');
  const tokenReads = () => fetcher.mock.calls.filter(([path]) => path === '/api/v1/auth/csrf').length;
  return { httpAccount, fetcher, sessionSnapshot, tokenReads };
}

const problem = (status: number, type: string) => Response.json({ type }, { status });

describe('account connection recovery', () => {
  it('gives retry guidance when the first CSRF request fails and succeeds after reconnecting', async () => {
    const request = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(Response.json({ token: 'synthetic-csrf', headerName: 'X-XSRF-TOKEN' }))
      .mockResolvedValueOnce(Response.json({ username: 'student' }));
    vi.stubGlobal('fetch', request);
    const { httpAccount } = await import('./httpAccount');
    await expect(httpAccount.signIn('student', 'kanji-ok')).rejects.toThrow('Check your connection');
    await expect(httpAccount.signIn('student', 'kanji-ok')).resolves.toEqual({ username: 'student' });
  });

  it('gives the same guidance when sign-in times out, and sends each request with a timeout', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ token: 'synthetic-csrf', headerName: 'X-XSRF-TOKEN' }))
      .mockRejectedValueOnce(new DOMException('Timed out', 'TimeoutError'));
    vi.stubGlobal('fetch', request);
    const { httpAccount } = await import('./httpAccount');
    await expect(httpAccount.signIn('student', 'kanji-ok')).rejects.toThrow('Check your connection');
    for (const [, init] of request.mock.calls) expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('reads a fresh token before sign-in after an unconfirmed signup', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(csrfAnswer())
      .mockRejectedValueOnce(new TypeError('Registration response was lost'))
      .mockResolvedValueOnce(Response.json({ token: 'new-csrf', headerName: 'X-XSRF-TOKEN' }))
      .mockResolvedValueOnce(Response.json({ username: 'student' }));
    vi.stubGlobal('fetch', request);
    const { httpAccount } = await import('./httpAccount');

    await expect(httpAccount.register({ username: 'student', password: generatedPassword })).rejects.toThrow(
      'then try signing in',
    );
    await expect(httpAccount.signIn('student', generatedPassword)).resolves.toEqual({ username: 'student' });
    expect(request).toHaveBeenLastCalledWith(
      '/api/v1/auth/login',
      expect.objectContaining({ headers: expect.objectContaining({ 'X-XSRF-TOKEN': 'new-csrf' }) }),
    );
  });

  it('sends the versions of the consent line and privacy notice with a signup', async () => {
    const { httpAccount, fetcher } = await accountAnswering(Response.json({ username: 'student' }));

    await httpAccount.register({ username: 'student', password: generatedPassword });

    const sent = new URLSearchParams(fetcher.mock.lastCall![1]!.body as URLSearchParams);
    expect(sent.get('signupConsentVersion')).toBe(signupConsentVersions.signupConsentVersion);
    expect(sent.get('privacyNoticeVersion')).toBe(signupConsentVersions.privacyNoticeVersion);
    expect(sent.has('from')).toBe(false);
    expect(sent.has('reviewer')).toBe(false);
  });

  it('tells the server which link and reviewer led to a signup', async () => {
    const { httpAccount, fetcher } = await accountAnswering(Response.json({ username: 'student' }));
    const { noteLandingPage, noteReviewerShown } = await import('../../../shared/funnel/stepCounts');
    noteLandingPage({ pathname: '/', search: '?from=fb-bio' });
    noteReviewerShown('human-body', '/sets/human-body');

    await httpAccount.register({ username: 'student', password: generatedPassword });

    const sent = new URLSearchParams(fetcher.mock.lastCall![1]!.body as URLSearchParams);
    expect(sent.get('from')).toBe('fb-bio');
    expect(sent.get('reviewer')).toBe('human-body');
  });

  it.each([
    ['sign-in', (account: AccountGateway) => account.signIn('student', generatedPassword)],
    [
      'registration',
      (account: AccountGateway) => account.register({ username: 'student', password: generatedPassword }),
    ],
  ])('gives the same guidance when the %s answer stalls after its headers arrive', async (_, submit) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(csrfAnswer()).mockResolvedValueOnce(answerWhoseBodyStalls()));
    const { httpAccount } = await import('./httpAccount');
    await expect(submit(httpAccount)).rejects.toThrow('Check your connection');
  });

  it('asks for a new CSRF token after sign-in, because sign-in replaces it', async () => {
    const tokens = ['guest-token', 'account-token'];
    const fetcher = vi.fn(async (path: string, _init?: { headers?: Record<string, string> }) => {
      if (path === '/api/v1/auth/csrf') return Response.json({ token: tokens.shift(), headerName: 'X-XSRF-TOKEN' });
      if (path === '/api/v1/auth/login') return Response.json({ username: 'student' });
      return new Response();
    });
    vi.stubGlobal('fetch', fetcher);
    const { httpAccount } = await import('./httpAccount');
    const { sameOriginWrite } = await import('../../../shared/http/sameOriginRequest');

    await httpAccount.signIn('student', generatedPassword);
    await sameOriginWrite('/api/v1/decks', { method: 'POST' });

    const sent = fetcher.mock.calls.filter(([path]) => path !== '/api/v1/auth/csrf');
    expect(sent.map(([, init]) => init?.headers?.['X-XSRF-TOKEN'])).toEqual(['guest-token', 'account-token']);
  });

  it('accepts the empty answer to sign-out', async () => {
    const signedOut = new Response(null, { status: 204 });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(csrfAnswer()).mockResolvedValueOnce(signedOut));
    const { httpAccount } = await import('./httpAccount');
    await expect(httpAccount.signOut()).resolves.toBeUndefined();
  });
});

describe('requests refused after a sign-in change', () => {
  it('says what the refusal stopped for sign-up, sign-in and sign-out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) =>
        path === '/api/v1/auth/csrf' ? csrfAnswer() : new Response(null, { status: 403 }),
      ),
    );
    const { httpAccount } = await import('./httpAccount');

    await expect(httpAccount.register({ username: 'student', password: generatedPassword })).rejects.toThrow(
      'Your sign-in changed in another tab, so your account wasn’t created. Try again.',
    );
    await expect(httpAccount.signIn('student', generatedPassword)).rejects.toThrow(
      'Your sign-in changed in another tab. Try signing in again.',
    );
    await expect(httpAccount.signOut()).rejects.toThrow('Your sign-in changed in another tab. Try signing out again.');
  });
});

describe('signup invitation', () => {
  it('sends the code in the CSRF-protected body and leaves authentication unchanged', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(csrfAnswer())
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', request);
    const { httpAccount } = await import('./httpAccount');
    const { sessionSnapshot } = await import('../../../shared/navigation/sessionChanges');
    const beforeInvite = sessionSnapshot();

    await httpAccount.verifyInvite('synthetic-pilot-invite');

    expect(request).toHaveBeenNthCalledWith(1, '/api/v1/auth/csrf?scope=invite', expect.anything());
    expect(request).toHaveBeenLastCalledWith(
      '/api/v1/auth/invite',
      expect.objectContaining({
        method: 'POST',
        headers: { 'X-XSRF-TOKEN': 'synthetic-csrf', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code: 'synthetic-pilot-invite' }),
      }),
    );
    expect(sessionSnapshot()).toBe(beforeInvite);
  });

  it('distinguishes an invalid grant from a failed status check', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 403 }))
        .mockResolvedValueOnce(new Response(null, { status: 503 }))
        .mockResolvedValueOnce(new Response(null, { status: 204 })),
    );
    const { httpAccount } = await import('./httpAccount');

    await expect(httpAccount.hasSignupGrant()).resolves.toBe(false);
    await expect(httpAccount.hasSignupGrant()).rejects.toThrow('Couldn’t check your invitation');
    await expect(httpAccount.hasSignupGrant()).resolves.toBe(true);
  });
});

describe('session checks while the database wakes', () => {
  it('confirms the public and private session checks after a 503', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ signedIn: true }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ username: 'student' }));
    vi.stubGlobal('fetch', request);
    const { httpAccount } = await import('./httpAccount');
    vi.useFakeTimers();
    try {
      const signedIn = httpAccount.signedIn();
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(signedIn).resolves.toBe(true);
      const current = httpAccount.current();
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(current).resolves.toEqual({ username: 'student' });
    } finally {
      vi.useRealTimers();
    }
    expect(request.mock.calls.map(([path]) => path)).toEqual([
      '/api/v1/auth/session',
      '/api/v1/auth/session',
      '/api/v1/me',
      '/api/v1/me',
    ]);
  });
});

describe('account deletion', () => {
  const purgeAfter = '2026-12-28T08:12:00Z';

  it('sends the password in the request body and reports the deadline and the ended session', async () => {
    const { httpAccount, fetcher, sessionSnapshot } = await accountAnswering(
      Response.json({ requestId: crypto.randomUUID(), purgeAfter }, { status: 202 }),
    );
    const before = sessionSnapshot();

    await expect(httpAccount.requestDeletion(generatedPassword)).resolves.toEqual({ outcome: 'scheduled', purgeAfter });

    const [path, init] = fetcher.mock.calls.at(-1)!;
    expect(path).toBe('/api/v1/me/deletion');
    expect(init?.body).toEqual(new URLSearchParams({ password: generatedPassword }));
    expect(sessionSnapshot()).not.toBe(before);
  });

  it.each([
    ['a wrong password', problem(400, '/problems/wrong-password'), 'wrong-password'],
    ['another refusal', new Response(null, { status: 500 }), 'unconfirmed'],
    ['a lost connection', new TypeError('Failed to fetch'), 'unconfirmed'],
    ['an ended session', new Response(null, { status: 401 }), 'signed-out'],
    ['a server without this route', new Response(null, { status: 404 }), 'outdated-page'],
  ])('reports %s to the deletion form', async (_, answer, outcome) => {
    const { httpAccount } = await accountAnswering(answer);
    await expect(httpAccount.requestDeletion(generatedPassword)).resolves.toEqual({ outcome });
  });

  it('shows the outdated-page notice when the server has no deletion route', async () => {
    const { httpAccount } = await accountAnswering(new Response(null, { status: 404 }));
    const { onOutdatedPage } = await import('../../../shared/http/sameOriginRequest');
    const outdated = vi.fn();
    onOutdatedPage(outdated);

    await httpAccount.requestDeletion(generatedPassword);

    expect(outdated).toHaveBeenCalledOnce();
  });

  it('passes on how long to wait after too many tries', async () => {
    const { httpAccount } = await accountAnswering(
      new Response(null, { status: 429, headers: { 'Retry-After': '45' } }),
    );
    await expect(httpAccount.requestDeletion(generatedPassword)).resolves.toMatchObject({
      outcome: 'rate-limited',
      retryDeadline: { wall: expect.any(Number) },
    });
  });

  it('starts over with a new form token when sign-in finds a waiting deletion', async () => {
    const { httpAccount, sessionSnapshot, tokenReads } = await accountAnswering(
      problem(409, '/problems/account-deletion-pending'),
      Response.json({ username: 'student' }),
    );
    const { AccountDeletionPendingError } = await import('../application/account');
    const before = sessionSnapshot();

    await expect(httpAccount.signIn('student', generatedPassword)).rejects.toBeInstanceOf(AccountDeletionPendingError);
    expect(sessionSnapshot()).not.toBe(before);

    await expect(httpAccount.cancelDeletion()).resolves.toEqual({ outcome: 'kept', username: 'student' });
    expect(tokenReads()).toBe(2);
  });

  it.each([
    ['a suspended account', new Response(null, { status: 204 }), 'suspended'],
    ['a passed deadline', problem(409, '/problems/deletion-deadline-passed'), 'deadline-passed'],
    ['an ended recovery', problem(403, '/problems/deletion-recovery-required'), 'recovery-ended'],
    ['a server problem', new Response(null, { status: 503 }), 'unconfirmed'],
    ['a lost connection', new TypeError('Failed to fetch'), 'unconfirmed'],
    ['an answer that stalls', answerWhoseBodyStalls(), 'unconfirmed'],
  ])('reports %s when the learner keeps the account', async (_, answer, outcome) => {
    const { httpAccount } = await accountAnswering(answer);
    await expect(httpAccount.cancelDeletion()).resolves.toEqual({ outcome });
  });

  it('reads the deadline, and none without a recovery sign-in or on an older server', async () => {
    const { httpAccount } = await accountAnswering(
      Response.json({ purgeAfter }),
      problem(409, '/problems/deletion-deadline-passed'),
      new Response(null, { status: 403 }),
      new Response(null, { status: 401 }),
      new Response(null, { status: 500 }),
      Response.json({ purgeAfter: 'soon' }),
    );
    await expect(httpAccount.deletionDeadline()).resolves.toEqual({ purgeAfter });
    await expect(httpAccount.deletionDeadline()).resolves.toBe('passed');
    await expect(httpAccount.deletionDeadline()).resolves.toBeNull();
    await expect(httpAccount.deletionDeadline()).resolves.toBeNull();
    await expect(httpAccount.deletionDeadline()).rejects.toThrow();
    await expect(httpAccount.deletionDeadline()).rejects.toThrow();
  });
});

describe('the recovery email', () => {
  const ana = 'ana@example.com';
  const email = { available: true, verified: null, waiting: ana };

  function limited(type: string | undefined, seconds?: number) {
    const headers = seconds === undefined ? undefined : { 'Retry-After': String(seconds) };
    return Response.json({ type }, { status: 429, headers });
  }

  async function overAWakingDatabase<Result>(request: Promise<Result>): Promise<Result> {
    await vi.advanceTimersByTimeAsync(5_000);
    return request;
  }

  it('reads the addresses, also while the database wakes', async () => {
    vi.useFakeTimers();
    try {
      const { httpAccount } = await accountAnswering(
        new Response(null, { status: 503 }),
        Response.json({ ...email, unknown: true }),
      );
      await expect(overAWakingDatabase(httpAccount.recoveryEmail())).resolves.toEqual(email);
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses an answer that isn’t the addresses', async () => {
    const { httpAccount } = await accountAnswering(
      Response.json({ available: true }),
      new Response(null, { status: 500 }),
    );
    await expect(httpAccount.recoveryEmail()).rejects.toThrow();
    await expect(httpAccount.recoveryEmail()).rejects.toThrow();
  });

  it('sends the address and the password in the request body', async () => {
    const { httpAccount, fetcher } = await accountAnswering(new Response(null, { status: 202 }));
    await expect(httpAccount.proposeRecoveryEmail(ana, generatedPassword)).resolves.toEqual({ outcome: 'sent' });
    const [path, init] = fetcher.mock.calls.at(-1)!;
    expect(path).toBe('/api/v1/me/email');
    expect(init?.body).toEqual(new URLSearchParams({ email: ana, password: generatedPassword }));
  });

  it('leaves the password out until signup needs it', async () => {
    const { httpAccount, fetcher } = await accountAnswering(problem(400, '/problems/password-required'));
    await expect(httpAccount.proposeRecoveryEmail(ana)).resolves.toEqual({ outcome: 'password-required' });
    expect(fetcher.mock.calls.at(-1)![1]?.body).toEqual(new URLSearchParams({ email: ana }));
  });

  it.each([
    ['a wrong password', problem(400, '/problems/wrong-password'), { outcome: 'wrong-password' }],
    [
      'a refused address',
      Response.json({ detail: 'That’s already your recovery email.' }, { status: 400 }),
      { outcome: 'address-refused', reason: 'That’s already your recovery email.' },
    ],
    ['email turned off', problem(503, '/problems/email-unavailable'), { outcome: 'email-off' }],
    ['the pause between codes', limited('/problems/too-many-codes', 60), { outcome: 'code-pause' }],
    ['a pause without its length', limited('/problems/too-many-codes'), { outcome: 'code-pause' }],
    ['the learner’s daily limit', limited('/problems/too-many-codes', 3600), { outcome: 'no-more-codes' }],
    ['the daily limit of the app', limited('/problems/email-limit-reached', 30), { outcome: 'no-more-codes' }],
    ['too many passwords', limited(undefined, 45), { outcome: 'rate-limited' }],
    ['a page from Cloudflare', cloudflareRefusal(), { outcome: 'rate-limited' }],
    ['a network’s daily limit', limited(NETWORK_DAY_LIMIT, 3600), { outcome: 'network-day-limit' }],
    ['a lost connection', new TypeError('Failed to fetch'), { outcome: 'unconfirmed' }],
  ])('reports %s to the address form', async (_, answer, result) => {
    const { httpAccount } = await accountAnswering(answer);
    await expect(httpAccount.proposeRecoveryEmail(ana, generatedPassword)).resolves.toMatchObject(result);
  });

  it('reports a network’s daily limit after asking for another code', async () => {
    const { httpAccount } = await accountAnswering(limited(NETWORK_DAY_LIMIT, 3600));
    await expect(httpAccount.resendEmailCode()).resolves.toEqual({
      outcome: 'network-day-limit',
      retryDeadline: { elapsed: expect.any(Number), wall: expect.any(Number) },
    });
  });

  it.each([
    ['nothing waiting', problem(400, '/problems/code-ended'), 'code-ended'],
    ['email turned off', problem(503, '/problems/email-unavailable'), 'email-off'],
    ['a sleeping database', new Response(null, { status: 503 }), 'unconfirmed'],
    ['another sign-in', new Response(null, { status: 403 }), 'session-changed'],
    ['a page from Cloudflare', cloudflareRefusal(), 'unconfirmed'],
  ])('reports %s after asking for another code', async (_, answer, outcome) => {
    const { httpAccount } = await accountAnswering(answer);
    await expect(httpAccount.resendEmailCode()).resolves.toEqual({ outcome });
  });

  it.each([
    ['a wrong code', problem(400, '/problems/code-not-accepted'), 'wrong-code'],
    ['an ended code', problem(400, '/problems/code-ended'), 'code-ended'],
    ['an address of another account', problem(409, '/problems/email-in-use'), 'email-in-use'],
    ['email turned off, without a second try', problem(503, '/problems/email-unavailable'), 'email-off'],
  ])('reports %s to the code form', async (_, answer, outcome) => {
    const { httpAccount } = await accountAnswering(answer);
    await expect(httpAccount.confirmRecoveryEmail('12345678')).resolves.toEqual({ outcome });
  });

  it('sends the code again while the database wakes', async () => {
    vi.useFakeTimers();
    try {
      const confirmed = { available: true, verified: ana, waiting: null };
      const { httpAccount } = await accountAnswering(new Response(null, { status: 503 }), Response.json(confirmed));
      await expect(overAWakingDatabase(httpAccount.confirmRecoveryEmail('12345678'))).resolves.toEqual({
        outcome: 'confirmed',
        email: confirmed,
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
