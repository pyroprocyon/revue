import { LAST_LEARNER_KEY, LAST_TODAY_KEY, saveSignedInHint } from '../../../shared/navigation/signedInHint';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { MemoryRouter, Route, Routes, useNavigate, useOutletContext } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AccountGateway, AccountProfile } from '../application/account';
import { DAILY_NEW_CARDS_PATH } from '../../../shared/navigation/paths';
import { announceSessionChange } from '../../../shared/navigation/sessionChanges';
import { sameOriginWrite } from '../../../shared/http/sameOriginRequest';
import { pendingLoginKey } from '../../../shared/cache/queryKeys';
import { toast } from '../../../shared/ui/toast';
import { AccountProvider } from './AccountProvider';
import { AccountLayout } from './AccountLayout';
import { PageUnderTitle } from '../../../app/PageUnderTitle';
import { AccountPage } from './AccountPage';
import { lastResetCodeRequest, noteResetCodeRequest } from './resetCodeRequest';

function setup(
  draft = false,
  current = vi.fn().mockResolvedValue({ username: 'first_student' }),
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  initialPath = '/account',
) {
  const gateway: AccountGateway = {
    verifyInvite: vi.fn(),
    hasSignupGrant: vi.fn(),
    signupPaused: vi.fn().mockResolvedValue(false),
    prepareWrite: vi.fn(),
    signupCheckKey: vi.fn().mockResolvedValue(null),
    startSignupCheck: vi.fn(),
    signedIn: vi.fn().mockResolvedValue(false),
    current,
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
    register: vi.fn(),
    signIn: vi.fn(),
    signOut: vi.fn().mockResolvedValue(undefined),
  };
  const accountPage = (
    <PageUnderTitle title="Account">
      <AccountPage />
    </PageUnderTitle>
  );
  const view = render(
    <QueryClientProvider client={client}>
      <AccountProvider gateway={gateway}>
        <MemoryRouter initialEntries={['/library', initialPath]}>
          <BrowserBack />
          <Routes>
            <Route element={<AccountLayout />}>
              <Route path="/library" element={<h1>Library</h1>} />
              <Route path="/library/decks/:deckId" element={<h1>Biology quiz</h1>} />
              <Route path="/account" element={draft ? <Draft /> : accountPage} />
            </Route>
            <Route path="/sign-in" element={<h1>Sign in again</h1>} />
          </Routes>
        </MemoryRouter>
      </AccountProvider>
    </QueryClientProvider>,
  );
  return { gateway, client, ...view };
}

/** A future editor must retain same-account input, but never carry it into another account. */
function Draft() {
  const profile = useOutletContext<AccountProfile>();
  const [value, setValue] = useState('');
  return (
    <>
      <h1>{profile.username}</h1>
      <input aria-label="Draft" value={value} onChange={(event) => setValue(event.target.value)} />
    </>
  );
}

function BrowserBack() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => void navigate(-1)}>
      Browser Back
    </button>
  );
}

function deferredProfile() {
  let resolve!: (value: AccountProfile | null) => void;
  const promise = new Promise<AccountProfile | null>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

afterEach(() => vi.restoreAllMocks());

function returnAfterWindowExpires() {
  const later = Date.now() + 30_000;
  vi.spyOn(Date, 'now').mockReturnValue(later);
  returnToWindow();
}

function returnToWindow() {
  fireEvent.blur(window);
  fireEvent.focus(window);
}

function blurAsChromiumDoesInsideInertContent(element: HTMLElement) {
  element.blur();
}

describe('signed-in layout', () => {
  it('suspends page toast actions while it verifies the session', async () => {
    const { gateway } = setup(true);
    const draft = await screen.findByRole('textbox', { name: 'Draft' });
    const run = vi.fn();
    const showUndo = () =>
      toast.show({ tone: 'info', title: 'Card removed.', action: { label: 'Undo', run, focus: true } });
    let feedback!: ReturnType<typeof showUndo>;
    act(() => {
      feedback = showUndo();
    });
    await screen.findByRole('button', { name: 'Undo' });
    draft.focus();
    const pending = deferredProfile();
    vi.mocked(gateway.current).mockReturnValueOnce(pending.promise);
    try {
      returnAfterWindowExpires();
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
      await act(async () => pending.resolve({ username: 'first_student' }));
      const undo = await screen.findByRole('button', { name: 'Undo' });
      expect(document.activeElement).not.toBe(undo);
      fireEvent.click(undo);
      expect(run).toHaveBeenCalledOnce();
    } finally {
      act(() => feedback.dismiss());
    }
  });

  it('remembers the confirmed learner so the next page load can start their paused review read', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Your account' });

    expect(localStorage.getItem(LAST_LEARNER_KEY)).toBe('first_student');
  });

  it('forgets the last Today with the answer that nobody is signed in', async () => {
    localStorage.setItem(LAST_TODAY_KEY, '{}');
    setup(false, vi.fn().mockResolvedValue(null));
    await screen.findByRole('heading', { name: 'Sign in again' });
    expect(localStorage.getItem(LAST_TODAY_KEY)).toBeNull();
  });

  it('shows an initial failure and retries without mounting private content early', async () => {
    const current = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ username: 'first_student' });
    setup(false, current);
    await screen.findByRole('alert');
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('heading', { name: 'Your account' });
  });

  it('waits for the session before mounting private content and reports only a slow wait', async () => {
    vi.useFakeTimers();
    try {
      const pending = deferredProfile();
      setup(false, vi.fn().mockReturnValue(pending.promise));
      expect(screen.queryByRole('status')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(screen.getByRole('status').textContent).toBe('Loading your account…');
      await act(async () => {
        pending.resolve({ username: 'first_student' });
      });
      expect(screen.getByRole('button', { name: 'Sign out' })).toBeDefined();
      expect(screen.queryByRole('status')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['first_student', 'other_student', null])(
    'accepts a tab tap during recheck only for the same learner (%s)',
    async (username) => {
      const { gateway } = setup();
      await screen.findByRole('heading', { name: 'Your account' });
      const pending = deferredProfile();
      vi.mocked(gateway.current).mockReturnValueOnce(pending.promise);
      returnAfterWindowExpires();
      const tab = screen.getByRole('link', { name: 'Library' });
      expect(tab.closest('[inert]')).toBeNull();
      fireEvent.click(tab);
      expect(screen.queryByRole('heading', { name: 'Library' })).toBeNull();
      await act(async () => pending.resolve(username === null ? null : { username }));
      const title = username === null ? 'Sign in again' : username === 'first_student' ? 'Library' : 'Your account';
      await screen.findByRole('heading', { name: title });
    },
  );

  it('opens the deck page’s way back only after a recheck confirms the same learner, like the Library tab', async () => {
    const { gateway } = setup(false, undefined, undefined, '/library/decks/7');
    await screen.findByRole('heading', { name: 'Biology quiz' });
    const pending = deferredProfile();
    vi.mocked(gateway.current).mockReturnValueOnce(pending.promise);
    returnAfterWindowExpires();
    fireEvent.click(within(screen.getByRole('banner')).getByRole('link', { name: 'Back to Library' }));
    expect(screen.queryByRole('heading', { name: 'Library' })).toBeNull();
    await act(async () => pending.resolve({ username: 'first_student' }));
    await screen.findByRole('heading', { name: 'Library' });
  });

  it('pauses the deck page’s way back with the tabs after a failed session check', async () => {
    const { gateway } = setup(false, undefined, undefined, '/library/decks/7');
    await screen.findByRole('heading', { name: 'Biology quiz' });
    vi.mocked(gateway.current).mockRejectedValueOnce(new Error('offline'));
    returnAfterWindowExpires();
    await screen.findByRole('alert');
    const back = within(screen.getByRole('banner')).getByRole('link', { name: 'Back to Library' });
    expect(back.closest('[inert]')).not.toBeNull();
  });

  it('opens the tab tapped during the initial check without loading the original page', async () => {
    saveSignedInHint(true);
    const pending = deferredProfile();
    const { gateway } = setup(false, vi.fn().mockReturnValue(pending.promise));
    const library = screen.getByRole('link', { name: 'Library' });
    fireEvent.click(library);
    expect(screen.queryByRole('heading', { name: 'Library' })).toBeNull();
    await act(async () => pending.resolve({ username: 'first_student' }));
    await screen.findByRole('heading', { name: 'Library' });
    expect(gateway.current).toHaveBeenCalledTimes(1);
  });

  it('keeps the pending tab and shares one ongoing check across brief background switches', async () => {
    const { gateway } = setup();
    await screen.findByRole('heading', { name: 'Your account' });
    const pending = deferredProfile();
    vi.mocked(gateway.current).mockReturnValueOnce(pending.promise);
    returnAfterWindowExpires();
    fireEvent.click(screen.getByRole('link', { name: 'Library' }));
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    fireEvent.blur(window);
    fireEvent(document, new Event('visibilitychange'));
    visibility.mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    fireEvent.focus(window);
    returnToWindow();
    expect(gateway.current).toHaveBeenCalledTimes(2);
    await act(async () => pending.resolve({ username: 'first_student' }));
    await screen.findByRole('heading', { name: 'Library' });
  });

  it('defers the initial request in a background tab until it becomes visible', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      const { gateway } = setup();
      expect(gateway.current).not.toHaveBeenCalled();
      visibility.mockReturnValue('visible');
      fireEvent(document, new Event('visibilitychange'));
      await screen.findByRole('heading', { name: 'Your account' });
      fireEvent.focus(window);
      expect(gateway.current).toHaveBeenCalledTimes(1);
    } finally {
      visibility.mockRestore();
    }
  });

  it('skips quick returns until exactly 30 seconds after a successful check', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(100_000);
    const { gateway } = setup();
    await screen.findByRole('heading', { name: 'Your account' });
    for (const time of [101_000, 115_000, 129_999]) {
      now.mockReturnValue(time);
      returnToWindow();
      expect(gateway.current).toHaveBeenCalledTimes(1);
    }
    now.mockReturnValue(130_000);
    returnToWindow();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign out' }).closest('[inert]')).toBeNull());
    expect(gateway.current).toHaveBeenCalledTimes(2);
    now.mockReturnValue(159_999);
    returnToWindow();
    expect(gateway.current).toHaveBeenCalledTimes(2);
  });

  it('rechecks on a quick return when the session changed while the tab was suspended', async () => {
    const { gateway, client } = setup(true);
    const draft = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Draft' });
    fireEvent.change(draft, { target: { value: 'Private notes' } });
    client.setQueryData(['private-library'], ['private']);
    vi.mocked(gateway.current).mockResolvedValueOnce({ username: 'second_student' });
    fireEvent.blur(window);
    announceSessionChange();
    fireEvent.focus(window);
    await screen.findByRole('heading', { name: 'second_student' });
    expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveProperty('value', '');
    expect(client.getQueryData(['private-library'])).toBeUndefined();
    expect(gateway.current).toHaveBeenCalledTimes(2);
  });

  it('checks again after a long absence even if another tab triggered a successful check in the background', async () => {
    const { gateway } = setup();
    await screen.findByRole('heading', { name: 'Your account' });
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    announceSessionChange();
    await act(async () => {
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    expect(gateway.current).toHaveBeenCalledTimes(2);
    vi.mocked(gateway.current).mockResolvedValueOnce(null);
    visibility.mockReturnValue('visible');
    const later = Date.now() + 30_000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    fireEvent(document, new Event('visibilitychange'));
    await screen.findByRole('heading', { name: 'Sign in again' });
  });

  it('checks every return when session changes cannot be read from storage', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('unavailable');
    });
    const { gateway } = setup();
    await screen.findByRole('heading', { name: 'Your account' });
    returnToWindow();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign out' }).closest('[inert]')).toBeNull());
    expect(gateway.current).toHaveBeenCalledTimes(2);
  });

  it('checks once per real return even if a later focus or visibility event arrives after the request completes', async () => {
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    try {
      const { gateway } = setup();
      await screen.findByRole('heading', { name: 'Your account' });
      fireEvent.focus(window);
      fireEvent(document, new Event('visibilitychange'));
      expect(gateway.current).toHaveBeenCalledTimes(1);
      returnAfterWindowExpires();
      await waitFor(() => expect(screen.getByRole('button', { name: 'Sign out' }).closest('[inert]')).toBeNull());
      fireEvent(document, new Event('visibilitychange'));
      fireEvent.focus(window);
      expect(gateway.current).toHaveBeenCalledTimes(2);
    } finally {
      focus.mockRestore();
    }
  });

  it('pauses account actions after a failed session check until retry succeeds', async () => {
    const { gateway } = setup();
    await screen.findByRole('heading', { name: 'Your account' });
    vi.mocked(gateway.current).mockRejectedValueOnce(new Error('offline'));
    returnAfterWindowExpires();
    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Sign out' }).closest('[inert]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign out' }).closest('[inert]')).toBeNull());
  });

  it.each([
    { leaves: false, outcome: 'puts the learner back where they were' },
    { leaves: true, outcome: 'leaves the page that Back opened alone' },
  ])('after a failed check passes, $outcome', async ({ leaves }) => {
    const { gateway } = setup(true);
    await screen.findByRole('textbox', { name: 'Draft' });
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(120);
    const scrollTo = vi.spyOn(window, 'scrollTo');
    vi.mocked(gateway.current).mockRejectedValueOnce(new Error('Offline'));
    returnAfterWindowExpires();
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: 'instant' });

    if (leaves) fireEvent.click(screen.getByRole('button', { name: 'Browser Back' }));
    fireEvent.click(tryAgain);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull());
    expect(scrollTo).toHaveBeenLastCalledWith({ top: leaves ? 0 : 120, behavior: 'instant' });
  });

  it('preserves drafts through session checks and a failed check followed by retry', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(100_000);
    const { gateway } = setup(true);
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Draft' });
    fireEvent.change(input, { target: { value: 'An unfinished question' } });
    input.focus();
    input.setSelectionRange(3, 8);
    const pending = deferredProfile();
    vi.mocked(gateway.current).mockReturnValueOnce(pending.promise);
    returnAfterWindowExpires();
    fireEvent(document, new Event('visibilitychange'));
    expect(gateway.current).toHaveBeenCalledTimes(2);
    expect(input.closest('[inert]')).not.toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    blurAsChromiumDoesInsideInertContent(input);
    await act(async () => {
      pending.resolve({ username: 'first_student' });
    });
    expect(screen.getByRole('textbox', { name: 'Draft' })).toBe(input);
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([3, 8]);
    expect(input.value).toBe('An unfinished question');
    vi.mocked(gateway.current).mockRejectedValueOnce(new Error('offline'));
    returnAfterWindowExpires();
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(input.closest('[inert]')).toBeNull());
    expect(input.value).toBe('An unfinished question');
  });

  it('clears prior account state and drafts when the confirmed account changes', async () => {
    const { gateway, client } = setup(true);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Draft' }), { target: { value: 'Private draft' } });
    client.setQueryData(['private-library'], ['first account data']);
    vi.mocked(gateway.current).mockResolvedValueOnce({ username: 'second_student' });
    returnAfterWindowExpires();
    await screen.findByRole('heading', { name: 'second_student' });
    expect((screen.getByRole('textbox', { name: 'Draft' }) as HTMLInputElement).value).toBe('');
    expect(client.getQueryData(['private-library'])).toBeUndefined();
  });

  it.each([
    { rejection: 'the server rejects the earlier session’s token', tokenFor: 'first_student', writesSent: 1 },
    { rejection: 'a fresh token names the learner who signed in elsewhere', tokenFor: 'second_student', writesSent: 0 },
  ])('rechecks when $rejection, so another learner never inherits the draft', async ({ tokenFor, writesSent }) => {
    const { gateway } = setup(true);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Draft' }), {
      target: { value: 'First learner’s deck' },
    });
    const beforeOtherSignIn = deferredProfile();
    vi.mocked(gateway.current)
      .mockReturnValueOnce(beforeOtherSignIn.promise)
      .mockResolvedValueOnce({ username: 'second_student' });
    returnAfterWindowExpires();
    const fetcher = vi.fn(async (path: string) => {
      if (path === '/api/v1/auth/csrf')
        return Response.json({ token: `${tokenFor}-token`, headerName: 'X-XSRF-TOKEN', username: tokenFor });
      if (path === '/api/v1/auth/session') return Response.json({ signedIn: true });
      return new Response(null, { status: tokenFor === 'first_student' ? 403 : 201 });
    });
    vi.stubGlobal('fetch', fetcher);

    await act(() => sameOriginWrite('/api/v1/decks', { method: 'POST' }));
    await screen.findByRole('heading', { name: 'second_student' });
    await act(async () => {
      beforeOtherSignIn.resolve({ username: 'first_student' });
    });

    expect(screen.getByRole('heading', { name: 'second_student' })).toBeDefined();
    expect((screen.getByRole('textbox', { name: 'Draft' }) as HTMLInputElement).value).toBe('');
    expect(fetcher.mock.calls.filter(([path]) => path === '/api/v1/decks')).toHaveLength(writesSent);
  });

  it('rechecks after a long background stay and ignores the old in-flight response', async () => {
    const { gateway, client } = setup();
    await screen.findByRole('heading', { name: 'Your account' });
    client.setQueryData(['private-library'], ['private']);
    const previous = deferredProfile();
    vi.mocked(gateway.current).mockReturnValueOnce(previous.promise).mockResolvedValueOnce(null);
    returnAfterWindowExpires();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      fireEvent(document, new Event('visibilitychange'));
      const later = Date.now() + 30_000;
      vi.spyOn(Date, 'now').mockReturnValue(later);
      visibility.mockReturnValue('visible');
      fireEvent(document, new Event('visibilitychange'));
    } finally {
      visibility.mockRestore();
    }
    await screen.findByRole('heading', { name: 'Sign in again' });
    await act(async () => {
      previous.resolve({ username: 'first_student' });
    });
    expect(screen.queryByRole('heading', { name: 'Your account' })).toBeNull();
    expect(client.getQueryData(['private-library'])).toBeUndefined();
  });

  it.each([
    { answer: { username: 'second_student' }, lands: 'second_student' },
    { answer: null, lands: 'Sign in again' },
  ])('discards pending login reads when verification answers $lands', async ({ answer, lands }) => {
    const client = new QueryClient();
    client.setQueryData(pendingLoginKey, 'first_student');
    client.setQueryData(['private-library'], ['first account data']);
    const pending = deferredProfile();
    setup(true, vi.fn().mockReturnValue(pending.promise), client);
    expect(screen.queryByRole('textbox', { name: 'Draft' })).toBeNull();
    await act(async () => pending.resolve(answer));
    await screen.findByRole('heading', { name: lands });
    expect(client.getQueryData(['private-library'])).toBeUndefined();
    expect(client.getQueryData(pendingLoginKey)).toBeUndefined();
  });

  it('reopens from the last confirmed account at once and pauses while refreshing an expired confirmation', async () => {
    const first = setup();
    await screen.findByRole('heading', { name: 'Your account' });
    first.client.setQueryData(['private-library'], ['private']);
    first.unmount();
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 30_000);

    const pending = deferredProfile();
    setup(false, vi.fn().mockReturnValue(pending.promise), first.client);
    const heading = screen.getByRole('heading', { name: 'Account' });
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign out' }).closest('[inert]')).not.toBeNull();
    blurAsChromiumDoesInsideInertContent(heading);
    await act(async () => {
      pending.resolve({ username: 'first_student' });
    });
    expect(screen.getByRole('button', { name: 'Sign out' }).closest('[inert]')).toBeNull();
    expect(document.activeElement).toBe(heading);
    expect(first.client.getQueryData(['private-library'])).toEqual(['private']);
  });

  it.each([
    { answer: { username: 'second_student' }, lands: 'second_student' },
    { answer: null, lands: 'Sign in again' },
  ])('drops the remembered account and its cache when the recheck answers $lands', async ({ answer, lands }) => {
    const first = setup(true);
    await screen.findByRole('heading', { name: 'first_student' });
    first.client.setQueryData(['private-library'], ['first account data']);
    first.unmount();
    localStorage.setItem('revue.session-revision', 'changed-session');

    setup(true, vi.fn().mockResolvedValue(answer), first.client);
    await screen.findByRole('heading', { name: lands });
    expect(screen.queryByRole('heading', { name: 'first_student' })).toBeNull();
    expect(first.client.getQueryData(['private-library'])).toBeUndefined();
  });

  it('keeps sign-out failure visible and clears cached data only after confirmed sign-out', async () => {
    const { gateway, client } = setup();
    await screen.findByRole('heading', { name: 'Your account' });
    client.setQueryData(['private-library'], ['private']);
    noteResetCodeRequest('student');
    localStorage.setItem(LAST_TODAY_KEY, '{}');
    vi.mocked(gateway.signOut).mockRejectedValueOnce(new Error('offline'));
    const trigger = () => screen.getByRole('button', { name: 'Sign out' });
    fireEvent.click(trigger());
    const prompt = () => within(screen.getByRole('region', { name: 'Sign out of Revue?' }));
    fireEvent.click(prompt().getByRole('button', { name: 'Stay signed in' }));
    expect(gateway.signOut).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger());
    fireEvent.click(trigger());
    fireEvent.click(prompt().getByRole('button', { name: 'Sign out' }));
    await screen.findByRole('alert');
    expect(client.getQueryData(['private-library'])).toEqual(['private']);
    expect(localStorage.getItem(LAST_TODAY_KEY)).not.toBeNull();
    fireEvent.click(prompt().getByRole('button', { name: 'Sign out' }));
    await screen.findByRole('heading', { name: 'Sign in again' });
    expect(localStorage.getItem(LAST_TODAY_KEY)).toBeNull();
    expect(client.getQueryData(['private-library'])).toBeUndefined();
    expect(lastResetCodeRequest()).toBeNull();
  });

  it('keeps an in-flight sign-out open and prevents another request', async () => {
    const { gateway } = setup();
    await screen.findByRole('heading', { name: 'Your account' });
    let failSignOut!: (reason: Error) => void;
    vi.mocked(gateway.signOut).mockReturnValueOnce(
      new Promise<void>((_, reject) => {
        failSignOut = reject;
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    const prompt = within(screen.getByRole('region', { name: 'Sign out of Revue?' }));
    const stay = prompt.getByRole('button', { name: 'Stay signed in' });
    expect(document.activeElement).toBe(stay);
    fireEvent.click(prompt.getByRole('button', { name: 'Sign out' }));
    const submitting = prompt.getByRole('button', { name: 'Signing out…' });
    fireEvent.keyDown(submitting, { key: 'Escape' });
    fireEvent.click(stay);
    fireEvent.click(submitting);
    expect(gateway.signOut).toHaveBeenCalledTimes(1);
    await act(async () => {
      failSignOut(new Error('offline'));
    });
    expect(prompt.getByRole('alert')).toBeDefined();
    fireEvent.keyDown(stay, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Sign out of Revue?' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Sign out' }));
  });

  it('keeps the sign-out prompt in place while a session check pauses its controls', async () => {
    const { gateway } = setup();
    await screen.findByRole('heading', { name: 'Your account' });
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    const prompt = screen.getByRole('region', { name: 'Sign out of Revue?' });
    const stay = within(prompt).getByRole('button', { name: 'Stay signed in' });
    expect(document.activeElement).toBe(stay);
    const pending = deferredProfile();
    vi.mocked(gateway.current).mockReturnValueOnce(pending.promise);
    returnAfterWindowExpires();
    await waitFor(() => expect(prompt.closest('[inert]')).not.toBeNull());
    blurAsChromiumDoesInsideInertContent(stay);
    await act(async () => {
      pending.resolve({ username: 'first_student' });
    });
    expect(prompt.closest('[inert]')).toBeNull();
    expect(document.activeElement).toBe(stay);
    expect(gateway.signOut).not.toHaveBeenCalled();
  });
});

const limitChoice = (name: string) => screen.findByRole<HTMLInputElement>('radio', { name });

describe('account settings', () => {
  it('shows both choices at once, and opens one row or question at a time', async () => {
    setup();
    expect((await limitChoice('10 per day')).checked).toBe(true);
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'System' }).checked).toBe(true);
    const password = screen.getByRole('button', { name: 'Password' });
    const install = screen.getByRole('button', { name: 'Install Revue' });

    fireEvent.click(password);
    expect(password.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(install);
    expect(password.getAttribute('aria-expanded')).toBe('false');
    expect(install.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(install.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(install);
    expect(screen.queryByRole('region', { name: 'Sign out of Revue?' })).toBeNull();
    fireEvent.click(install);
    expect(install.getAttribute('aria-expanded')).toBe('false');
  });

  it('sends one save at a time and ends with the limit tapped last', async () => {
    const { gateway } = setup();
    const answers: (() => void)[] = [];
    vi.mocked(gateway.saveStudySettings).mockImplementation(
      (saved) => new Promise((resolve) => answers.push(() => resolve(saved))),
    );
    fireEvent.click(await limitChoice('20 per day'));
    await waitFor(() => expect(answers).toHaveLength(1));
    fireEvent.click(await limitChoice('10 per day'));
    expect((await limitChoice('10 per day')).checked).toBe(true);
    expect(gateway.saveStudySettings).toHaveBeenCalledTimes(1);

    await act(async () => answers[0]!());
    await waitFor(() => expect(answers).toHaveLength(2));
    expect((await limitChoice('10 per day')).checked).toBe(true);
    await act(async () => answers[1]!());
    expect(await screen.findByText('Daily limit saved.')).toBeDefined();
    expect(vi.mocked(gateway.saveStudySettings).mock.calls).toEqual([
      [{ dailyNewCardLimit: 20 }],
      [{ dailyNewCardLimit: 10 }],
    ]);
  });

  it('gives no warning under a newer choice when an earlier save fails', async () => {
    const { gateway } = setup();
    let failFirst = () => {};
    let confirmSecond = () => {};
    vi.mocked(gateway.saveStudySettings)
      .mockReturnValueOnce(new Promise((_, reject) => (failFirst = () => reject(new Error('offline')))))
      .mockImplementationOnce((saved) => new Promise((resolve) => (confirmSecond = () => resolve(saved))));
    fireEvent.click(await limitChoice('20 per day'));
    await waitFor(() => expect(gateway.saveStudySettings).toHaveBeenCalledTimes(1));
    fireEvent.click(await limitChoice('10 per day'));
    await act(async () => failFirst());
    await waitFor(() => expect(gateway.saveStudySettings).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('alert')).toBeNull();
    expect((await limitChoice('10 per day')).checked).toBe(true);
    await act(async () => confirmSecond());
    expect(await screen.findByText('Daily limit saved.')).toBeDefined();
  });

  it('reads the daily limit while the recovery email is still on its way', async () => {
    const { gateway } = setup(false, undefined, undefined, '/library');
    vi.mocked(gateway.recoveryEmail).mockReturnValue(new Promise(() => {}));
    fireEvent.click(await screen.findByRole('link', { name: 'Account' }));
    await screen.findByText('first_student');
    expect(gateway.studySettings).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('radio')).toBeNull();
    expect(await limitChoice('10 per day')).toBeDefined();
  });

  it('says that the daily limit could not load, and loads it again', async () => {
    const { gateway } = setup(false, undefined, undefined, '/library');
    vi.mocked(gateway.studySettings).mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(await screen.findByRole('link', { name: 'Account' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Your daily limit couldn’t load.');
    const retry = screen.getByRole('button', { name: 'Try again' });
    let failAgain!: (reason: Error) => void;
    vi.mocked(gateway.studySettings).mockReturnValueOnce(
      new Promise((_, reject) => {
        failAgain = reject;
      }),
    );
    retry.focus();
    fireEvent.click(retry);
    await waitFor(() => expect(retry.getAttribute('aria-disabled')).toBe('true'));
    expect(document.activeElement).toBe(retry);
    expect((await screen.findByRole('status')).textContent).toBe('Loading your daily limit…');
    failAgain(new Error('offline'));
    await waitFor(() => expect(retry.getAttribute('aria-disabled')).toBe('false'));
    fireEvent.click(retry);
    const saved = await limitChoice('10 per day');
    expect(saved.checked).toBe(true);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(saved));
  });

  it('brings the daily limit into view for a link that names it', async () => {
    const shown: Element[] = [];
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      shown.push(this);
    });
    setup(false, undefined, undefined, DAILY_NEW_CARDS_PATH);
    await limitChoice('20 per day');
    expect(shown).toContain(screen.getByRole('region', { name: 'Daily new cards' }));
  });

  it('keeps every row closed while a sign-out is on its way', async () => {
    const { gateway } = setup();
    const install = await screen.findByRole('button', { name: 'Install Revue' });
    vi.mocked(gateway.signOut).mockReturnValueOnce(new Promise<void>(() => {}));
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    const prompt = within(screen.getByRole('region', { name: 'Sign out of Revue?' }));
    fireEvent.click(prompt.getByRole('button', { name: 'Sign out' }));
    fireEvent.click(install);
    expect(install.getAttribute('aria-expanded')).toBe('false');
    expect(prompt.getByRole('button', { name: 'Signing out…' })).toBeDefined();
  });
});

it('can save the original pace after an unconfirmed write changed it on the server', async () => {
  const { gateway } = setup();
  let storedLimit = 10;
  vi.mocked(gateway.saveStudySettings).mockImplementation(async ({ dailyNewCardLimit }) => {
    storedLimit = dailyNewCardLimit;
    if (dailyNewCardLimit === 20) throw new Error('Response lost');
    return { dailyNewCardLimit };
  });
  fireEvent.click(await limitChoice('20 per day'));
  await screen.findByText('Couldn’t confirm this change.');
  expect((await limitChoice('20 per day')).checked).toBe(true);
  expect(storedLimit).toBe(20);
  fireEvent.click(await limitChoice('10 per day'));
  await screen.findByText('Daily limit saved.');
  expect(storedLimit).toBe(10);
  expect(vi.mocked(gateway.saveStudySettings).mock.calls).toEqual([
    [{ dailyNewCardLimit: 20 }],
    [{ dailyNewCardLimit: 10 }],
  ]);
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});
