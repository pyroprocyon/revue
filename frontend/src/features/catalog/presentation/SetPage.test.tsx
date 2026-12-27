import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { historyCards, historySet, natureSet, reviewerGroups } from '../../../test/fixtures';
import { jsonResponse, renderApp, stubFetch } from '../../../test/renderApp';
import { publicContentKeys } from '../application/publicContentQueries';

const SET_PAGE = '/sets/watawat-at-lupang-hinirang';
const SET_API = '/api/v1/public-sets/watawat-at-lupang-hinirang';

// jsdom has no clipboard or share sheet, so tests add them to navigator and remove them after.
function addToNavigator(property: 'clipboard' | 'share', value: unknown) {
  Object.defineProperty(navigator, property, { value, configurable: true });
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
  Reflect.deleteProperty(navigator, 'share');
});

const GROUPS_API = '/api/v1/public-sets/catalog/groups';
const otherHistorySet = { ...natureSet, setKey: 'rizal', title: 'Rizal', subject: 'History' };

function stubScreen(hasRoom: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: hasRoom && query.includes('min-height'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

function stubReviewer(groupsResponse: () => Response) {
  const fetchMock = vi.fn(async (path: string) => {
    if (path === GROUPS_API) return groupsResponse();
    if (path === `${SET_API}/demo-cards`) return jsonResponse(200, historyCards);
    return jsonResponse(200, { ...historySet, subject: 'History' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('Set preview', () => {
  it('opens a short share link and preserves the intended trial destination', async () => {
    const fetchMock = stubFetch(200, { ...historySet, shareCode: '1' });
    renderApp('/s/1');
    await screen.findByRole('heading', { level: 1, name: 'Watawat at Lupang Hinirang' });
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/public-sets/share/1/summary', expect.anything());
    expect(screen.getByRole('link', { name: /Try 5 cards/ }).getAttribute('href')).toBe(
      '/sets/watawat-at-lupang-hinirang/try',
    );
  });

  it('shows unavailable for an unknown short share code', async () => {
    stubFetch(404);
    renderApp('/s/unknown');
    expect(await screen.findByRole('heading', { name: 'This reviewer isn’t available right now' })).toBeDefined();
  });

  it('shows the set, its publisher and checking status, and the way into its trial', async () => {
    const fetchMock = stubFetch(200, historySet);

    renderApp(SET_PAGE);

    expect(await screen.findByRole('heading', { level: 1, name: 'Watawat at Lupang Hinirang' })).toBeDefined();
    expect(screen.getByText('Five moments from Mactan to Malolos.')).toBeDefined();
    expect(screen.getByText('Practice only')).toBeDefined();
    expect(screen.getByText('Published by Revue')).toBeDefined();
    expect(screen.queryByText('Not yet checked')).toBeNull();
    expect(screen.getByText('5 cards')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Try 5 cards' }).getAttribute('href')).toBe(`${SET_PAGE}/try`);
    expect(screen.getByRole('link', { name: 'All reviewers' }).getAttribute('href')).toBe('/sets');
    expect(fetchMock).toHaveBeenCalledWith(SET_API, expect.anything());
  });

  it('opens at once from the set list, before its own request answers', async () => {
    // The set's own request never answers here, so only the list's copy can fill the page.
    vi.stubGlobal(
      'fetch',
      vi.fn((path: string) =>
        path === '/api/v1/public-sets/catalog/groups'
          ? Promise.resolve(jsonResponse(200, reviewerGroups))
          : new Promise(() => {}),
      ),
    );
    renderApp('/sets');

    fireEvent.click(await screen.findByRole('link', { name: /^Watawat at Lupang Hinirang/ }));

    expect(screen.getByRole('heading', { level: 1, name: 'Watawat at Lupang Hinirang' })).toBeDefined();
    expect(screen.queryByText('Loading the reviewer…')).toBeNull();
    expect(screen.queryByRole('region', { name: /^More/ })).toBeNull();
  });

  it('turns off the trial and says why when fewer than five cards are available', async () => {
    const fetchMock = stubFetch(200, { ...historySet, cardCount: 4, trialAvailable: false });

    renderApp(SET_PAGE);

    const tryButton = await screen.findByRole('button', { name: 'Try 5 cards' });
    expect((tryButton as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('link', { name: 'Try 5 cards' })).toBeNull();
    expect(screen.getByText('The trial needs 5 cards, and this reviewer has 4 cards right now.')).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalledWith(`${SET_API}/demo-cards`, expect.anything());
  });

  it('shows the second trial question and groups the trial and Library actions', async () => {
    const fetchMock = vi.fn(async (path: string) => {
      if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
      if (path === `${SET_API}/demo-cards`) return jsonResponse(200, historyCards);
      if (path === '/api/v1/sets/1/save') return jsonResponse(200, { saved: false });
      return jsonResponse(200, { ...historySet, saveAllowed: true });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderApp(SET_PAGE);

    expect(await screen.findByText(historyCards.cards[1]!.question)).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Sample question' })).toBeDefined();
    expect(screen.queryByText(historyCards.cards[1]!.answer)).toBeNull();
    expect(screen.queryByText(historyCards.cards[0]!.question)).toBeNull();
    expect(screen.getByRole('link', { name: 'Try 5 cards' }).getAttribute('href')).toBe(`${SET_PAGE}/try`);
    const actions = within(screen.getByRole('group', { name: 'Reviewer actions' }));
    expect(await actions.findByRole('button', { name: 'Save to Library' })).toBeDefined();
    expect(screen.queryByText('Practice only')).toBeNull();
    expect(screen.queryByText('Trial progress and ratings aren’t saved.')).toBeNull();
    expect(actions.getByRole('link', { name: 'Try 5 cards' }).hasAttribute('aria-describedby')).toBe(false);
  });

  it('shows the sample question the summary picked from the later trial cards', async () => {
    const picked = historyCards.cards[3]!;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) =>
        path === `${SET_API}/demo-cards`
          ? jsonResponse(200, historyCards)
          : jsonResponse(200, { ...historySet, sampleQuestion: picked.question }),
      ),
    );
    renderApp(SET_PAGE);

    expect(await screen.findByText(picked.question)).toBeDefined();
    expect(screen.queryByText(historyCards.cards[0]!.question)).toBeNull();
    expect(screen.queryByText(historyCards.cards[1]!.question)).toBeNull();
  });

  it.each(['updated', 'unavailable'] as const)('reconciles the summary when the trial is %s', async (state) => {
    let finishTrial!: (response: Response) => void;
    const trial = new Promise<Response>((resolve) => {
      finishTrial = resolve;
    });
    const summaryQuestion = 'The old first question?';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) =>
        path === `${SET_API}/demo-cards`
          ? trial
          : jsonResponse(200, { ...historySet, sampleQuestion: summaryQuestion }),
      ),
    );
    renderApp(SET_PAGE);

    expect(await screen.findByText(summaryQuestion)).toBeDefined();
    finishTrial(state === 'updated' ? jsonResponse(200, historyCards) : jsonResponse(404));
    if (state === 'updated') {
      expect(await screen.findByText(historyCards.cards[1]!.question)).toBeDefined();
    } else {
      const tryButton = await screen.findByRole('button', { name: 'Try 5 cards' });
      expect((tryButton as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getByText('This trial is unavailable right now.')).toBeDefined();
    }
    expect(screen.queryByText(summaryQuestion)).toBeNull();
  });

  it.each(['old cards', 'an older withdrawal'])(
    'uses a newer summary while the trial cache contains %s',
    async (cached) => {
      let completeTrial!: (response: Response) => void;
      const trial = new Promise<Response>((resolve) => {
        completeTrial = resolve;
      });
      const question = 'The new first question?';
      vi.stubGlobal(
        'fetch',
        vi.fn(async (path: string) => {
          if (path === `${SET_API}/demo-cards`) return trial;
          if (path === SET_API) return jsonResponse(200, { ...historySet, sampleQuestion: question });
          return jsonResponse(200, { signedIn: false });
        }),
      );
      const { queryClient, router } = renderApp('/help');
      queryClient.setQueryData(publicContentKeys.trial(historySet.setKey), {
        value: cached === 'old cards' ? historyCards : null,
        started: 0,
        finished: 0,
      });
      await act(() => router.navigate(SET_PAGE));

      expect(await screen.findByText(question)).toBeDefined();
      const tryLink = screen.getByRole('link', { name: 'Try 5 cards' });
      fireEvent.click(tryLink);
      expect(await screen.findByRole('button', { name: 'Exit trial' })).toBeDefined();
      expect(screen.queryByRole('button', { name: 'Show answer' })).toBeNull();
      expect(screen.queryByText(/trial isn’t available right now/)).toBeNull();

      const cards = [{ ...historyCards.cards[0]!, question }, ...historyCards.cards.slice(1)];
      completeTrial(jsonResponse(200, { ...historyCards, cards }));
      expect(await screen.findByRole('heading', { name: question })).toBeDefined();
    },
  );

  it('offers other reviewers on the same subject where the screen has room', async () => {
    stubScreen(true);
    stubReviewer(() => jsonResponse(200, [{ title: 'History', reviewers: [historySet, natureSet, otherHistorySet] }]));
    renderApp(SET_PAGE);

    const more = within(await screen.findByRole('region', { name: 'More in History' }));
    expect(more.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/sets/rizal']);
  });

  it('asks for the other reviewers only after the trial check answers', async () => {
    stubScreen(true);
    let answerTrial!: () => void;
    const fetchMock = stubReviewer(() => jsonResponse(200, reviewerGroups));
    const answer = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (path: string) => {
      if (path === `${SET_API}/demo-cards`) await new Promise<void>((resolve) => (answerTrial = resolve));
      return answer(path);
    });
    renderApp(SET_PAGE);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(`${SET_API}/demo-cards`, expect.anything()));
    expect(fetchMock).not.toHaveBeenCalledWith(GROUPS_API, expect.anything());
    answerTrial();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(GROUPS_API, expect.anything()));
  });

  it('opens another reviewer as a new page', async () => {
    stubScreen(true);
    stubReviewer(() => jsonResponse(200, [{ title: 'History', reviewers: [historySet, otherHistorySet] }]));
    renderApp(SET_PAGE);

    const main = await screen.findByRole('main');
    fireEvent.click(await screen.findByRole('link', { name: /^Rizal/ }));

    await waitFor(() => expect(main.isConnected).toBe(false));
    expect(screen.getByRole('main')).toBeDefined();
  });

  it('leaves the other reviewers out, unrequested, on a phone', async () => {
    stubScreen(false);
    const fetchMock = stubReviewer(() => jsonResponse(200, reviewerGroups));
    renderApp(SET_PAGE);

    await screen.findByText(historyCards.cards[1]!.question);
    expect(screen.queryByRole('region', { name: /^More/ })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalledWith(GROUPS_API, expect.anything());
  });

  it('keeps the trial usable when the other reviewers cannot load', async () => {
    stubScreen(true);
    stubReviewer(() => jsonResponse(500));
    const { queryClient } = renderApp(SET_PAGE);

    await waitFor(() => expect(queryClient.getQueryState(publicContentKeys.groups)?.status).toBe('error'));
    expect(await screen.findByRole('link', { name: 'Try 5 cards' })).toBeDefined();
    expect(screen.queryByRole('region', { name: /^More/ })).toBeNull();
  });

  it('retries the sample when the catalog is busy', async () => {
    let attempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) => {
        if (path !== `${SET_API}/demo-cards`) return jsonResponse(200, historySet);
        return ++attempts === 1 ? jsonResponse(503) : jsonResponse(200, historyCards);
      }),
    );
    renderApp(SET_PAGE);

    expect(await screen.findByText(historyCards.cards[1]!.question)).toBeDefined();
    expect(attempts).toBe(2);
  });

  it('keeps the trial link available when the sample request fails', async () => {
    const trialPath = `${SET_API}/demo-cards`;
    const fetchMock = vi.fn(async (path: string) =>
      path === trialPath ? jsonResponse(500) : jsonResponse(200, historySet),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderApp(SET_PAGE);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(trialPath, expect.anything()));
    expect(screen.getByRole('link', { name: 'Try 5 cards' })).toBeDefined();
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Sample question' })).toBeNull());
  });

  it('says the set is unavailable when the server does not offer it, and points to the others', async () => {
    stubFetch(404);

    renderApp(SET_PAGE);

    expect(await screen.findByRole('heading', { name: 'This reviewer isn’t available right now' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'See all reviewers' }).getAttribute('href')).toBe('/sets');
    expect(screen.queryByText('Try 5 cards')).toBeNull();
  });

  it('offers a retry after a failed load, and the retry shows the set', async () => {
    let setAttempts = 0;
    const fetchMock = vi.fn(async (path: string) => {
      if (path === SET_API && ++setAttempts === 1) return jsonResponse(500);
      return path === SET_API ? jsonResponse(200, historySet) : jsonResponse(401);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderApp(SET_PAGE);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Watawat at Lupang Hinirang' })).toBeDefined();
    const setCalls = fetchMock.mock.calls.filter(([path]) => path === SET_API);
    expect(setCalls).toHaveLength(2);
  });

  it('copies the public link, which carries nothing about the visitor', async () => {
    stubFetch(200, historySet);
    const writeText = vi.fn(async () => {});
    addToNavigator('clipboard', { writeText });

    renderApp(SET_PAGE);
    const copy = await screen.findByRole('button', { name: 'Copy link' });
    vi.useFakeTimers();
    try {
      copy.focus();
      await act(async () => {
        fireEvent.click(copy);
      });
      expect(screen.getByRole('button', { name: 'Copied. Copy link again' })).toBe(copy);
      expect(screen.getByText('Link copied.').className).toBe('sr-only');
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/s/1?from=share`);

      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(screen.getByRole('button', { name: 'Copy link' })).toBe(copy);
      expect(document.activeElement).toBe(copy);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the link to copy by hand when browser copy is unavailable', async () => {
    stubFetch(200, historySet);

    renderApp(SET_PAGE);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy link' }));

    expect(
      await screen.findByText(`Couldn’t copy the link. Here it is: ${window.location.origin}/s/1?from=share`),
    ).toBeDefined();
  });

  it('offers the share sheet only where the browser has one', async () => {
    stubFetch(200, historySet);
    renderApp(SET_PAGE);
    await screen.findByRole('button', { name: 'Copy link' });
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
  });

  it('shares the public link through the share sheet', async () => {
    stubFetch(200, historySet);
    const share = vi.fn(async () => {});
    addToNavigator('share', share);

    renderApp(SET_PAGE);
    fireEvent.click(await screen.findByRole('button', { name: 'Share' }));

    expect(share).toHaveBeenCalledWith({
      title: 'Watawat at Lupang Hinirang',
      url: `${window.location.origin}/s/1?from=share`,
    });
  });
});
