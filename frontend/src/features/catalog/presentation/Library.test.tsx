import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { historySet } from '../../../test/fixtures';
import { jsonResponse, renderApp } from '../../../test/renderApp';
import { libraryKeys } from '../../../shared/cache/queryKeys';
import { SIGNED_IN_HINT_KEY } from '../../../shared/navigation/signedInHint';

const setPath = '/sets/watawat-at-lupang-hinirang';
const savePath = `/api/v1/sets/${Number.parseInt(historySet.shareCode, 36)}/save`;
const actionsPath = '/api/v1/me/saved-sets/actions';
const savedSet = {
  id: '1',
  setKey: historySet.setKey,
  title: historySet.title,
  description: historySet.description,
  publisherName: historySet.publisherName,
  cardCount: 5,
  retired: false,
  saveAllowed: true,
  savedAt: '2026-11-13T00:00:00Z',
};

function api({
  signedIn = true,
  saved = false,
  retired = false,
  save = async () => jsonResponse(200, savedSet),
  remove = async () => jsonResponse(204),
  moreSaved = [] as (typeof savedSet)[],
} = {}) {
  const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn });
    if (path === '/api/v1/me') return jsonResponse(signedIn ? 200 : 401, { username: 'learner' });
    if (path === '/api/v1/auth/csrf')
      return jsonResponse(200, { token: 'csrf', headerName: 'X-XSRF-TOKEN', username: 'learner' });
    if (path === '/api/v1/public-sets/watawat-at-lupang-hinirang')
      return jsonResponse(200, { ...historySet, saveAllowed: true });
    if (path === actionsPath && init?.method === 'POST') {
      const response = await remove();
      if (response.ok) saved = false;
      return response;
    }
    if (path === `${actionsPath}?ids=1`) {
      return jsonResponse(200, saved ? [{ id: savedSet.id, savedAt: savedSet.savedAt }] : []);
    }
    if (path === savePath) {
      if (init?.method === 'POST') {
        const response = await save();
        if (response.ok) saved = true;
        return response;
      }
      return jsonResponse(signedIn ? 200 : 401, { saved });
    }
    if (path === '/api/v1/decks') return jsonResponse(200, { items: [] });
    if (/^\/api\/v1\/me\/saved-sets\/\d+\/cards(?:\?|$)/.test(path))
      return jsonResponse(saved ? 200 : 404, {
        deck: { id: savedSet.id, title: savedSet.title, cardCount: savedSet.cardCount, archived: false },
        progress: { dueCards: 0, newCards: savedSet.cardCount, newCardsLeftToday: 10, nextReviewDate: null },
        items: [],
        dueCardIds: [],
        nextCursor: null,
      });
    if (path === `/api/v1/me/saved-sets/${savedSet.id}`)
      return jsonResponse(saved ? 200 : 404, { ...savedSet, retired });
    if (path === '/api/v1/me/saved-sets?limit=50&paused=false')
      return jsonResponse(200, { items: saved ? [{ ...savedSet, retired }, ...moreSaved] : [], nextCursor: null });
    return jsonResponse(404);
  });
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

describe('saved shared sets', () => {
  it('reads saved reviewers when Library opens and keeps their errors off Account', async () => {
    const fetcher = api();
    const defaultResponse = fetcher.getMockImplementation()!;
    const readSavedReviewers = vi.fn(() => jsonResponse(503));
    fetcher.mockImplementation(async (path, init) =>
      path.startsWith('/api/v1/me/saved-sets?') ? readSavedReviewers() : defaultResponse(path, init),
    );
    renderApp('/account');
    await screen.findByRole('heading', { name: 'Your account' });
    expect(await screen.findByRole('button', { name: 'Sign out' })).toBeDefined();
    expect(screen.queryByRole('link', { name: /^(Browse reviewers|Open Library)$/ })).toBeNull();
    expect(readSavedReviewers).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('link', { name: /^Library$/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('saved reviewers couldn’t load');
    expect(readSavedReviewers).toHaveBeenCalledTimes(1);
  });

  it('shows signed-out visitors only the trial, and asks nothing about saving', async () => {
    const fetcher = api({ signedIn: false });
    renderApp(setPath);
    const actions = await screen.findByRole('group', { name: 'Reviewer actions' });
    await waitFor(() => expect(fetcher).toHaveBeenCalledWith('/api/v1/auth/session', expect.anything()));
    expect(within(actions).queryByText(/save/i)).toBeNull();
    expect(actions.children).toHaveLength(2);
    expect(fetcher.mock.calls.filter(([path]) => path === savePath)).toEqual([]);
  });

  it('removes the save action when a remembered session has ended', async () => {
    localStorage.setItem(SIGNED_IN_HINT_KEY, 'true');
    const fetcher = api({ signedIn: false });
    const answer = fetcher.getMockImplementation()!;
    let answerSession!: (response: Response) => void;
    const heldSession = new Promise<Response>((resolve) => {
      answerSession = resolve;
    });
    fetcher.mockImplementation((path, init) => {
      if (path === '/api/v1/auth/session') return heldSession;
      return path === savePath ? Promise.resolve(jsonResponse(500)) : answer(path, init);
    });
    renderApp(setPath);
    await screen.findByRole('button', { name: 'Check again' });

    answerSession(jsonResponse(200, { signedIn: false }));

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull());
    expect(screen.queryByRole('link', { name: 'Sign in to save' })).toBeNull();
  });

  it('waits for confirmation then exposes Library and sends a CSRF-protected explicit POST', async () => {
    let finish!: (response: Response) => void;
    const fetcher = api({
      save: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    renderApp(setPath);
    const save = await screen.findByRole('button', { name: 'Save to Library' });
    save.focus();
    fireEvent.click(save);
    expect(await screen.findByRole('button', { name: 'Saving…' })).toHaveProperty('disabled', true);
    expect(screen.queryByText('Saved')).toBeNull();
    await waitFor(() => expect(finish).toBeDefined());
    finish(jsonResponse(200, savedSet));
    const open = await screen.findByRole('link', { name: 'Open Library', description: 'Saved to your Library' });
    expect(open).toBe(document.activeElement);
    expect(open.className).toContain(save.className);
    expect(open.getAttribute('href')).toBe('/library?shelf=saved&set=1');
    expect(open.contains(await screen.findByText('Saved'))).toBe(true);
    expect(fetcher).toHaveBeenCalledWith(
      savePath,
      expect.objectContaining({ method: 'POST', headers: { 'X-XSRF-TOKEN': 'csrf' } }),
    );
  });

  it('keeps an unknown result unconfirmed and permits a safe retry', async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('connection lost'))
      .mockResolvedValueOnce(jsonResponse(200, savedSet));
    api({ save });
    renderApp(setPath);
    fireEvent.click(await screen.findByRole('button', { name: 'Save to Library' }));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'We couldn’t confirm the save. Trying again won’t create a duplicate.',
    );
    expect(screen.queryByText('Saved')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try saving again' }));
    expect(await screen.findByText('Saved')).toBeDefined();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('explains the saved-set limit and links to the shelf where the learner can make room', async () => {
    api({ save: async () => jsonResponse(409) });
    renderApp(setPath);
    const save = await screen.findByRole('button', { name: 'Save to Library' });
    save.focus();
    fireEvent.click(save);
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Your Library holds up to 50 saved reviewers. Remove a reviewer to make room.',
    );
    const library = screen.getByRole('link', { name: 'Open Library' });
    expect(library.getAttribute('href')).toBe('/library?shelf=saved');
    expect(document.activeElement).toBe(library);
  });

  it.each([401, 403, 404])('handles a save rejected with HTTP %i without claiming success', async (status) => {
    api({ save: async () => jsonResponse(status) });
    renderApp(setPath);
    fireEvent.click(await screen.findByRole('button', { name: 'Save to Library' }));
    if (status === 401) {
      fireEvent.click(await screen.findByRole('link', { name: 'Sign in to save' }));
      expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeDefined();
    } else expect(await screen.findByRole('alert')).toBeDefined();
    if (status === 403) {
      expect(screen.getByRole('alert').textContent).toBe(
        'Your sign-in changed in another tab, so this reviewer wasn’t saved. Try again.',
      );
    }
    expect(screen.queryByText('Saved')).toBeNull();
  });

  it('rechecks the current session after a save instead of attributing the old account response to a new account', async () => {
    let posted = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, init?: RequestInit) => {
        if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
        if (path === '/api/v1/public-sets/watawat-at-lupang-hinirang')
          return jsonResponse(200, { ...historySet, saveAllowed: true });
        if (path === '/api/v1/auth/csrf')
          return jsonResponse(200, { token: 'csrf', headerName: 'X-XSRF-TOKEN', username: 'learner' });
        if (path === savePath && init?.method === 'POST') {
          posted = true;
          return jsonResponse(200, savedSet);
        }
        // Represents a different session whose membership is still empty after the first account's save.
        if (path === savePath) return jsonResponse(200, { saved: false });
        return jsonResponse(404);
      }),
    );
    renderApp(setPath);
    fireEvent.click(await screen.findByRole('button', { name: 'Save to Library' }));
    await waitFor(() => expect(posted).toBe(true));
    expect(await screen.findByRole('button', { name: 'Save to Library' })).toBeDefined();
    expect(screen.queryByText('Saved')).toBeNull();
  });

  it('checks the saved status again after it couldn’t load', async () => {
    const fetcher = api();
    const answerAfterFailure = fetcher.getMockImplementation()!;
    fetcher.mockImplementation(async (path, init) =>
      path === savePath ? jsonResponse(500) : answerAfterFailure(path, init),
    );
    renderApp(setPath);
    expect((await screen.findByRole('alert')).textContent).toBe('Saved status couldn’t load.');

    fetcher.mockImplementation(answerAfterFailure);
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));

    expect(await screen.findByRole('button', { name: 'Save to Library' })).toBeDefined();
  });

  it('offers sign-in, with focus, when Check again finds that the session ended', async () => {
    localStorage.setItem(SIGNED_IN_HINT_KEY, 'true');
    const fetcher = api();
    const answer = fetcher.getMockImplementation()!;
    let status = 500;
    fetcher.mockImplementation(async (path, init) => (path === savePath ? jsonResponse(status) : answer(path, init)));
    renderApp(setPath);
    const checkAgain = await screen.findByRole('button', { name: 'Check again' });

    status = 401;
    checkAgain.focus();
    fireEvent.click(checkAgain);

    const signIn = await screen.findByRole('link', { name: 'Sign in to save' });
    await waitFor(() => expect(document.activeElement).toBe(signIn));
  });

  it('keeps the save action for a remembered learner when the session check fails', async () => {
    localStorage.setItem(SIGNED_IN_HINT_KEY, 'true');
    const fetcher = api();
    const answer = fetcher.getMockImplementation()!;
    fetcher.mockImplementation(async (path, init) =>
      path === '/api/v1/auth/session' ? jsonResponse(500) : answer(path, init),
    );
    renderApp(setPath);
    await waitFor(() => expect(fetcher).toHaveBeenCalledWith('/api/v1/auth/session', expect.anything()));
    expect(await screen.findByRole('button', { name: 'Save to Library' })).toBeDefined();
  });

  it('loads already saved state without another write', async () => {
    const fetcher = api({ saved: true });
    renderApp(setPath);
    expect(await screen.findByRole('link', { name: 'Open Library' })).toBeDefined();
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([]);
  });

  it.each([
    { saved: true, role: 'link', name: 'Open Library', nextRole: 'button', nextName: 'Save to Library' },
    { saved: false, role: 'button', name: 'Save to Library', nextRole: 'link', nextName: 'Open Library' },
  ])('keeps $name on return while checking the same session', async ({ saved, role, name, nextRole, nextName }) => {
    const revisionKey = 'revue.session-revision';
    localStorage.setItem(revisionKey, 'first-session');
    const fetcher = api({ saved });
    const { router } = renderApp(setPath);
    await screen.findByRole(role, { name });
    await act(() => router.navigate('/help'));
    await screen.findByRole('heading', { name: /^Help$/ });

    const respond = fetcher.getMockImplementation()!;
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const refresh = vi.fn(() => pending);
    fetcher.mockImplementation((path, init) => (path === savePath ? refresh() : respond(path, init)));
    await act(() => router.navigate(-1));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    const visibleDuringRefresh = screen.getByRole(role, { name });
    if (!saved) expect(visibleDuringRefresh.getAttribute('aria-disabled')).toBe('true');
    await act(async () => {
      finish(jsonResponse(200, { saved }));
    });
    expect(screen.getByRole(role, { name })).toBe(visibleDuringRefresh);

    fetcher.mockImplementation((path, init) =>
      path === savePath ? Promise.resolve(jsonResponse(200, { saved: !saved })) : respond(path, init),
    );
    await act(async () => {
      localStorage.setItem(revisionKey, 'second-session');
      window.dispatchEvent(new StorageEvent('storage', { key: revisionKey, newValue: 'second-session' }));
    });
    expect(await screen.findByRole(nextRole, { name: nextName })).toBeDefined();
    expect(screen.queryByRole(role, { name })).toBeNull();
  });

  it('keeps the confirmed Save action in place while saved status refreshes', async () => {
    const fetcher = api();
    const { queryClient } = renderApp(setPath);
    const save = await screen.findByRole('button', { name: 'Save to Library' });
    const respond = fetcher.getMockImplementation()!;
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    fetcher.mockImplementation((path, init) => (path === savePath ? pending : respond(path, init)));

    const refresh = queryClient.invalidateQueries({ queryKey: libraryKeys.membership(savedSet.id) });
    await waitFor(() => expect(save.getAttribute('aria-disabled')).toBe('true'));
    expect(screen.getByRole('button', { name: 'Save to Library' })).toBe(save);
    fireEvent.click(save);
    expect(fetcher.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
    finish(jsonResponse(200, { saved: true }));
    await refresh;
    expect(await screen.findByRole('link', { name: 'Open Library' })).toBeDefined();
  });

  it('shows My decks while the saved shelf is still loading', async () => {
    const fetcher = api({ saved: true });
    const respond = fetcher.getMockImplementation()!;
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    fetcher.mockImplementation((url, init) => {
      if (url.startsWith('/api/v1/me/saved-sets?')) return pending;
      if (url === '/api/v1/decks')
        return Promise.resolve(jsonResponse(200, { items: [{ id: '8', title: 'Java notes', cardCount: 3 }] }));
      return respond(url, init);
    });
    renderApp('/library');
    const deck = await screen.findByRole('link', { name: 'Open Java notes' });
    expect(screen.getByRole('link', { name: 'Create a deck' })).toBeDefined();
    await act(async () => finish(jsonResponse(200, { items: [savedSet], nextCursor: null })));
    await screen.findByRole('group', { name: 'Library collections' });
    expect(screen.getByRole('link', { name: 'Open Java notes' })).toBe(deck);
  });

  it('opens the requested Saved shelf while My decks is still loading', async () => {
    const fetcher = api({ saved: true });
    const respond = fetcher.getMockImplementation()!;
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    fetcher.mockImplementation((url, init) => (url === '/api/v1/decks' ? pending : respond(url, init)));
    renderApp('/library?shelf=saved');
    const reviewer = await screen.findByRole('link', { name: `Open ${historySet.title}` });
    await act(async () => finish(jsonResponse(200, { items: [] })));
    expect(screen.getByRole('link', { name: `Open ${historySet.title}` })).toBe(reviewer);
  });

  it('offers Create a deck on My decks but not on the Saved shelf', async () => {
    const fetcher = api({ saved: true });
    const respond = fetcher.getMockImplementation()!;
    const decks = [
      { id: '8', title: 'Java notes', cardCount: 3 },
      { id: '9', title: 'SQL notes', cardCount: 4 },
    ];
    fetcher.mockImplementation((url, init) =>
      url === '/api/v1/decks' ? Promise.resolve(jsonResponse(200, { items: decks })) : respond(url, init),
    );
    renderApp('/library?shelf=saved');
    await screen.findByRole('link', { name: `Open ${historySet.title}` });
    const myDecks = await screen.findByRole('button', { name: /^My decks\s*2$/ });
    expect(screen.queryByRole('group', { name: 'Collection layout' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Create a deck' })).toBeNull();
    expect(screen.getByRole('searchbox', { name: 'Search reviewers' }).getAttribute('placeholder')).toBe('Search');
    fireEvent.click(myDecks);
    expect(await screen.findByRole('link', { name: 'Create a deck' })).toBeDefined();
    expect(screen.getByRole('searchbox', { name: 'Search decks' }).getAttribute('placeholder')).toBe('Search');
  });

  it('waits for the selected saved reviewer on a cold visit', async () => {
    const fetcher = api({ saved: true });
    const respond = fetcher.getMockImplementation()!;
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    fetcher.mockImplementation((url, init) => {
      if (url === `/api/v1/me/saved-sets/${savedSet.id}` || url.startsWith('/api/v1/me/saved-sets?')) return pending;
      if (url === '/api/v1/decks')
        return Promise.resolve(jsonResponse(200, { items: [{ id: '8', title: 'Java notes', cardCount: 3 }] }));
      return respond(url, init);
    });
    renderApp('/library?shelf=saved&set=1');
    await screen.findByText('Loading the saved reviewer…');
    expect(screen.queryByRole('link', { name: 'Open Java notes' })).toBeNull();
    finish(jsonResponse(200, savedSet));
    expect(await screen.findByRole('heading', { name: 'Watawat at Lupang Hinirang' })).toBeDefined();
  });

  it('shows deck creation and hides the saved sets section when no sets are saved', async () => {
    api();
    renderApp('/library');
    expect(await screen.findByRole('link', { name: 'Create a deck' })).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Saved reviewers' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Today' }).getAttribute('href')).toBe('/today');
  });

  it('reads the saved Library after mounting the verified account boundary', async () => {
    api({ saved: true });
    renderApp('/library');
    expect(await screen.findByRole('link', { name: `Open ${historySet.title}` })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Saved reviewers' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Library' }).getAttribute('aria-current')).toBe('page');
  });

  it('searches saved sets with the same clearable field as decks', async () => {
    api({
      saved: true,
      moreSaved: [{ ...savedSet, id: '2', setKey: 'totoo-ba-yan', title: 'Totoo Ba Yan?' }],
    });
    renderApp('/library?shelf=saved');
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Search reviewers' }), {
      target: { value: 'Nature' },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Clear reviewer search' }));

    const search = screen.getByRole('searchbox', { name: 'Search reviewers' });
    expect(search).toHaveProperty('value', '');
    expect(document.activeElement).toBe(search);
  });

  it('starts each saved reviewer search at the first match in the stack', async () => {
    api({
      saved: true,
      moreSaved: [{ ...savedSet, id: '2', setKey: 'totoo-ba-yan', title: 'Totoo Ba Yan?' }],
    });
    renderApp('/library?shelf=saved');
    await screen.findByRole('link', { name: 'Open Watawat at Lupang Hinirang' });
    const stack = screen
      .getAllByRole('region', { name: 'Saved reviewers' })
      .find((region) => region.getAttribute('aria-roledescription') === 'carousel')!;
    fireEvent.click(within(stack).getByRole('button', { name: /^Next reviewer: Totoo Ba Yan?/ }));
    expect(within(stack).getByRole('link', { name: 'Open Totoo Ba Yan?' })).toBeDefined();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search reviewers' }), { target: { value: 'watawat' } });

    expect(within(stack).getByRole('link', { name: 'Open Watawat at Lupang Hinirang' })).toBeDefined();
  });

  it('filters saved reviewers on every key and writes the search to the URL after a pause', async () => {
    api({
      saved: true,
      moreSaved: [{ ...savedSet, id: '2', setKey: 'totoo-ba-yan', title: 'Totoo Ba Yan?' }],
    });
    const { router } = renderApp('/library?shelf=saved');
    const field = await screen.findByRole('searchbox', { name: 'Search reviewers' });
    await screen.findByRole('link', { name: 'Open Watawat at Lupang Hinirang' });

    vi.useFakeTimers();
    try {
      fireEvent.change(field, { target: { value: 'Totoo' } });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(screen.getByRole('link', { name: 'Open Totoo Ba Yan?' }).getAttribute('href')).toContain('q=Totoo');
      expect(screen.queryByText('Watawat at Lupang Hinirang')).toBeNull();
      await act(() => vi.advanceTimersByTimeAsync(299));
      expect(router.state.location.search).toBe('?shelf=saved');
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(router.state.location.search).toBe('?shelf=saved&q=Totoo');

      fireEvent.click(screen.getByRole('button', { name: 'Clear reviewer search' }));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(router.state.location.search).toBe('?shelf=saved');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a reviewer search typed just before Next on the next page', async () => {
    const fetcher = api({ saved: true });
    const fallback = fetcher.getMockImplementation()!;
    fetcher.mockImplementation(async (path, init) => {
      if (path === '/api/v1/me/saved-sets?limit=50&paused=false')
        return jsonResponse(200, { items: [savedSet], nextCursor: 'p2' });
      if (path === '/api/v1/me/saved-sets?limit=50&after=p2&paused=false')
        return jsonResponse(200, {
          items: [{ ...savedSet, id: '2', setKey: 'totoo-ba-yan', title: 'Totoo Ba Yan?' }],
          nextCursor: null,
        });
      return fallback(path, init);
    });
    const { router } = renderApp('/library?shelf=saved');
    fireEvent.change(await screen.findByRole('searchbox', { name: /Search reviewers/ }), {
      target: { value: 'Totoo' },
    });
    const pages = await screen.findByRole('navigation', { name: 'Library pages' });
    fireEvent.click(within(pages).getByRole('button', { name: 'Next' }));

    expect(await screen.findByRole('link', { name: 'Open Totoo Ba Yan?' })).toBeDefined();
    expect(screen.getByRole('searchbox', { name: /Search reviewers/ })).toHaveProperty('value', 'Totoo');
    await waitFor(() => expect(router.state.location.search).toBe('?shelf=saved&after=p2&q=Totoo'));
  });

  it('opens the paged reviewer search from its button and closes it with Cancel', async () => {
    const fetcher = api({ saved: true });
    const fallback = fetcher.getMockImplementation()!;
    fetcher.mockImplementation(async (path, init) =>
      path === '/api/v1/me/saved-sets?limit=50&paused=false'
        ? jsonResponse(200, { items: [savedSet], nextCursor: 'p2' })
        : fallback(path, init),
    );
    const { router } = renderApp('/library?shelf=saved');
    const field = await screen.findByRole('searchbox', { name: 'Search reviewers on this page' });
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Search reviewers on this page' }));
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: 'Nature' } });
    await waitFor(() => expect(router.state.location.search).toBe('?shelf=saved&q=Nature'));
    const row = field.closest('.search-with-controls')!;
    expect(row.hasAttribute('data-open')).toBe(true);

    fireEvent.blur(field);
    expect(row.hasAttribute('data-open')).toBe(false);
    expect(field).toHaveProperty('value', 'Nature');
    fireEvent.focus(field);
    expect(row.hasAttribute('data-open')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(field).toHaveProperty('value', '');
    await waitFor(() => expect(router.state.location.search).toBe('?shelf=saved'));
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('waits for confirmed removal before updating Library', async () => {
    let finish!: (response: Response) => void;
    const fetcher = api({
      saved: true,
      remove: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    renderApp('/library?shelf=saved&set=1');
    fireEvent.click(await screen.findByRole('button', { name: 'Reviewer settings' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove from Library' }));
    expect(screen.getByText(/Your progress is kept/)).toBeDefined();
    expect(fetcher.mock.calls.filter(([path, init]) => path === actionsPath && init?.method === 'POST')).toHaveLength(
      0,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Remove$/ }));
    const removing = await screen.findByRole('button', { name: 'Removing…' });
    expect(removing.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Remove from Library' })).toBeDefined();
    expect(screen.getByRole('heading', { name: historySet.title })).toBeDefined();
    await waitFor(() => expect(finish).toBeDefined());
    finish(jsonResponse(204));
    expect(
      await screen.findByText(`Removed “${historySet.title}” from your Library. Your progress is kept.`),
    ).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Saved reviewers' })).toBeNull();
    expect(screen.queryByRole('heading', { name: historySet.title })).toBeNull();
    expect(fetcher).toHaveBeenCalledWith(
      actionsPath,
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'X-XSRF-TOKEN': 'csrf', 'X-Revue-Learner': 'learner' }),
      }),
    );
  });

  it('names the removal while the reviewer menu removes a reviewer', async () => {
    let finish!: (response: Response) => void;
    api({
      saved: true,
      remove: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    renderApp('/library?shelf=saved');
    fireEvent.click(await screen.findByRole('button', { name: `More actions for ${historySet.title}` }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove from Library' }));
    const confirmation = await screen.findByRole('dialog', { name: 'Remove from Library?' });
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Remove' }));
    const removing = await within(confirmation).findByRole('button', { name: 'Removing…' });
    expect(removing.getAttribute('aria-disabled')).toBe('true');
    expect(within(confirmation).getByRole('button', { name: 'Keep' }).getAttribute('aria-disabled')).toBe('true');
    await waitFor(() => expect(finish).toBeDefined());
    finish(jsonResponse(204));
    expect(await screen.findByText(/^Removed .* from your Library\. Your progress is kept\.$/)).toBeDefined();
  });

  it('updates saved membership without leaving the current tab after a background removal', async () => {
    let finish!: (response: Response) => void;
    const fetcher = api({
      saved: true,
      remove: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    const { queryClient, router } = renderApp('/library?shelf=saved&set=1');
    await screen.findByRole('heading', { name: historySet.title });
    queryClient.setQueryData(libraryKeys.savedKeys('learner'), [savedSet.setKey]);
    fireEvent.click(screen.getByRole('button', { name: 'Reviewer settings' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove from Library' }));
    fireEvent.click(screen.getByRole('button', { name: /^Remove$/ }));
    await waitFor(() => expect(finish).toBeDefined());

    fireEvent.click(screen.getByRole('link', { name: 'Account' }));
    await screen.findByRole('heading', { name: 'Your account' });
    await act(async () => {
      finish(jsonResponse(204));
    });
    await waitFor(() => expect(queryClient.getQueryData(libraryKeys.savedKeys('learner'))).toEqual([]));
    expect(router.state.location.pathname).toBe('/account');
    expect(screen.getByRole('heading', { name: 'Your account' })).toBeDefined();
    expect(fetcher.mock.calls.filter(([path, init]) => path === actionsPath && init?.method === 'POST')).toHaveLength(
      1,
    );
  });

  it('keeps the paged reviewer search row still when its clear button takes focus', async () => {
    const fetcher = api({ saved: true });
    const respond = fetcher.getMockImplementation()!;
    fetcher.mockImplementation(async (path, init) =>
      path === '/api/v1/me/saved-sets?limit=50&paused=false'
        ? jsonResponse(200, { items: [savedSet], nextCursor: 'p2' })
        : respond(path, init),
    );
    const { router } = renderApp('/library?shelf=saved&q=Philippine');
    const field = await screen.findByRole('searchbox', { name: 'Search reviewers on this page' });
    const row = field.closest('.search-with-controls')!;
    const clear = screen.getByRole('button', { name: 'Clear reviewer search' });

    fireEvent.focus(clear);
    expect(row.hasAttribute('data-open')).toBe(false);
    fireEvent.focus(field);
    expect(row.hasAttribute('data-open')).toBe(true);
    fireEvent.blur(field, { relatedTarget: clear });
    fireEvent.focus(clear);
    expect(row.hasAttribute('data-open')).toBe(true);
    fireEvent.click(clear);
    expect(field).toHaveProperty('value', '');
    await waitFor(() => expect(router.state.location.search).toBe('?shelf=saved'));
  });

  it('keeps focus on the status button when the chosen group has a single page', async () => {
    const fetcher = api({ saved: true });
    const respond = fetcher.getMockImplementation()!;
    const pausedSet = { ...savedSet, id: '2', title: 'Paused reviewer', reviewsPaused: true };
    const counts = { active: 60, paused: 1 };
    fetcher.mockImplementation(async (path, init) => {
      if (path === '/api/v1/me/saved-sets?limit=50&paused=false')
        return jsonResponse(200, { items: [savedSet], nextCursor: 'p2', counts });
      if (path === '/api/v1/me/saved-sets?limit=50&paused=true')
        return jsonResponse(200, { items: [pausedSet], nextCursor: null, counts });
      return respond(path, init);
    });
    renderApp('/library?shelf=saved');
    expect(await screen.findByRole('navigation', { name: 'Library pages' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Review status: Active' }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Show saved reviewers' })).getByRole('button', { name: /^Paused/ }),
    );

    await screen.findByRole('link', { name: 'Open Paused reviewer' });
    expect(screen.queryByRole('navigation', { name: 'Library pages' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Review status: Paused' }));
  });

  it('shows the other saved reviewers when the chosen group is empty', async () => {
    const fetcher = api({ saved: true });
    const respond = fetcher.getMockImplementation()!;
    const pausedSet = { ...savedSet, reviewsPaused: true };
    const counts = { active: 0, paused: 1 };
    fetcher.mockImplementation(async (path, init) => {
      if (path === '/api/v1/me/saved-sets?limit=50&paused=false')
        return jsonResponse(200, { items: [], nextCursor: null, counts });
      if (path === '/api/v1/me/saved-sets?limit=50&paused=true')
        return jsonResponse(200, { items: [pausedSet], nextCursor: null, counts });
      return respond(path, init);
    });
    renderApp('/library?shelf=saved');
    expect(await screen.findByText('Your saved reviewer is paused. Resume it to review it again.')).toBeDefined();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search reviewers' }), { target: { value: 'wat' } });
    expect(await screen.findByText('No active saved reviewers match “wat”.')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Clear search' })).toBeDefined();
    const showPaused = screen.getByRole('button', { name: 'Show paused reviewers' });
    showPaused.focus();
    fireEvent.click(showPaused);

    expect(await screen.findByRole('link', { name: `Open ${savedSet.title}` })).toBeDefined();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Library' })));
  });

  it('keeps a new status when the typed search reaches the URL before React shows it', async () => {
    api({ saved: true });
    const { router } = renderApp('/library?shelf=saved');
    const field = await screen.findByRole('searchbox', { name: 'Search reviewers' });
    vi.useFakeTimers();
    try {
      fireEvent.change(field, { target: { value: 'watawat' } });
      await act(async () => {
        void router.navigate('/library?shelf=saved&setStatus=paused');
        vi.advanceTimersByTime(300);
      });
      expect(router.state.location.search).toBe('?shelf=saved&setStatus=paused');
    } finally {
      vi.useRealTimers();
    }
  });

  it('writes the search after a page change that came while it waited', async () => {
    api({ saved: true });
    const { router } = renderApp('/library?shelf=saved');
    const field = await screen.findByRole('searchbox', { name: 'Search reviewers' });
    vi.useFakeTimers();
    try {
      fireEvent.change(field, { target: { value: 'watawat' } });
      await act(async () => {
        void router.navigate('/library?shelf=saved&after=2');
        vi.advanceTimersByTime(300);
      });
      expect(router.state.location.search).toBe('?shelf=saved&after=2');
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(router.state.location.search).toBe('?shelf=saved&after=2&q=watawat');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the Saved shelf and status menu available after a Paused read fails', async () => {
    const fetcher = api({ saved: true });
    const respond = fetcher.getMockImplementation()!;
    const active = '/api/v1/me/saved-sets?limit=50&paused=false';
    const paused = '/api/v1/me/saved-sets?limit=50&paused=true';
    const pausedSet = { ...savedSet, id: '2', title: 'Paused reviewer', reviewsPaused: true };
    const counts = { active: 1, paused: 1 };
    let attempts = 0;
    fetcher.mockImplementation(async (path, init) => {
      if (path === active) return jsonResponse(200, { items: [savedSet], nextCursor: null, counts });
      if (path === paused)
        return ++attempts < 3 ? jsonResponse(503) : jsonResponse(200, { items: [pausedSet], nextCursor: null, counts });
      return respond(path, init);
    });
    const { router } = renderApp('/library?shelf=saved');
    expect(await screen.findByRole('link', { name: `Open ${savedSet.title}` })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Review status: Active' }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Show saved reviewers' })).getByRole('button', { name: /^Paused/ }),
    );
    await screen.findByRole('alert');
    expect(router.state.location.search).toBe('?shelf=saved&setStatus=paused');
    expect(screen.getByRole('button', { name: /^Saved/, pressed: true })).toBeDefined();
    expect(screen.queryByText('No paused saved reviewers.')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Review status: Paused' }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Show saved reviewers' })).getByRole('button', { name: /^Active/ }),
    );
    await screen.findByRole('link', { name: `Open ${savedSet.title}` });
    fireEvent.click(screen.getByRole('button', { name: 'Review status: Active' }));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Show saved reviewers' })).getByRole('button', { name: /^Paused/ }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Retry saved reviewers' }));
    expect(await screen.findByRole('link', { name: 'Open Paused reviewer' })).toBeDefined();
  });

  it('warns before removing a retired set and supports cancelling', async () => {
    const fetcher = api({ saved: true, retired: true });
    renderApp('/library?shelf=saved&set=1');
    fireEvent.click(await screen.findByRole('button', { name: 'Reviewer settings' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove from Library' }));
    expect(screen.getByText(/you won’t be able to save it again/)).toBeDefined();
    expect(fetcher.mock.calls.filter(([path, init]) => path === actionsPath && init?.method === 'POST')).toHaveLength(
      0,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Keep$/ }));
    expect(screen.queryByText(/you won’t be able to save it again/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove from Library' }));
    fireEvent.click(screen.getByRole('button', { name: /^Remove$/ }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Saved reviewers' })).toBeNull());
  });

  it('finishes confirmed removal even when the following Library refresh stalls', async () => {
    let removed = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, init?: RequestInit) => {
        if (path === `/api/v1/me/saved-sets/${savedSet.id}`) return jsonResponse(200, savedSet);
        if (path === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
        if (path === '/api/v1/auth/csrf')
          return jsonResponse(200, { token: 'csrf', headerName: 'X-XSRF-TOKEN', username: 'learner' });
        if (path === actionsPath && init?.method === 'POST') {
          removed = true;
          return jsonResponse(204);
        }
        if (path === `${actionsPath}?ids=1`) return jsonResponse(200, removed ? [] : [{ id: savedSet.id }]);
        if (path === savePath) return jsonResponse(200, { saved: !removed });
        if (path === '/api/v1/decks') return jsonResponse(200, { items: [] });
        if (path === '/api/v1/me/saved-sets?limit=50&paused=false') {
          if (removed) return new Promise<Response>(() => {});
          return jsonResponse(200, { items: [savedSet], nextCursor: null });
        }
        return jsonResponse(404);
      }),
    );
    renderApp('/library?shelf=saved&set=1');
    fireEvent.click(await screen.findByRole('button', { name: 'Reviewer settings' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove from Library' }));
    fireEvent.click(screen.getByRole('button', { name: /^Remove$/ }));
    expect(
      await screen.findByText(`Removed “${historySet.title}” from your Library. Your progress is kept.`),
    ).toBeDefined();
    expect(screen.queryByRole('heading', { name: historySet.title })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Removing…' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Saved/, pressed: true })).toBeNull();
  });

  it('does not claim removal after a lost response and offers retry', async () => {
    const remove = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('connection lost'))
      .mockResolvedValueOnce(jsonResponse(204));
    api({ saved: true, remove });
    renderApp('/library?shelf=saved&set=1');
    fireEvent.click(await screen.findByRole('button', { name: 'Reviewer settings' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove from Library' }));
    fireEvent.click(screen.getByRole('button', { name: /^Remove$/ }));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'We couldn’t confirm removal. Please try again. Your progress is kept.',
    );
    expect(screen.getByRole('heading', { name: 'Remove from Library' })).toBeDefined();
    expect(screen.getByRole('heading', { name: historySet.title })).toBeDefined();
    expect(screen.queryByText(/^Removed “/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try removing again' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Saved reviewers' })).toBeNull());
  });

  it('does not claim removal when the account changes before checking the result', async () => {
    const fetcher = api({ saved: true, remove: async () => jsonResponse(409) });
    const respond = fetcher.getMockImplementation()!;
    fetcher.mockImplementation((path, init) => {
      if (path === `${actionsPath}?ids=1`) {
        expect(new Headers(init?.headers).get('X-Revue-Learner')).toBe('learner');
        return Promise.resolve(jsonResponse(401));
      }
      if (path === savePath && !init?.method) return Promise.resolve(jsonResponse(200, { saved: false }));
      return respond(path, init);
    });
    const { router } = renderApp('/library?shelf=saved&set=1');
    fireEvent.click(await screen.findByRole('button', { name: 'Reviewer settings' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove from Library' }));
    fireEvent.click(screen.getByRole('button', { name: /^Remove$/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/sign-in'));
    expect(screen.queryByText(/^Removed “/)).toBeNull();
  });
});
