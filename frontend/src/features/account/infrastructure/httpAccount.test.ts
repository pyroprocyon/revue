import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountGateway } from '../application/account';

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

describe('account connection recovery', () => {
  it('gives retry guidance when the first CSRF request fails and succeeds after reconnecting', async () => {
    const request = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(Response.json({ token: 'synthetic-csrf', headerName: 'X-XSRF-TOKEN' }))
      .mockResolvedValueOnce(Response.json({ username: 'student' }));
    vi.stubGlobal('fetch', request);
    const { httpAccount } = await import('./httpAccount');
    await expect(httpAccount.signIn('student', 'kanjii')).rejects.toThrow('Check your connection');
    await expect(httpAccount.signIn('student', 'kanjii')).resolves.toEqual({ username: 'student' });
  });

  it('gives the same guidance when sign-in times out, and sends each request with a timeout', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ token: 'synthetic-csrf', headerName: 'X-XSRF-TOKEN' }))
      .mockRejectedValueOnce(new DOMException('Timed out', 'TimeoutError'));
    vi.stubGlobal('fetch', request);
    const { httpAccount } = await import('./httpAccount');
    await expect(httpAccount.signIn('student', 'kanjii')).rejects.toThrow('Check your connection');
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
