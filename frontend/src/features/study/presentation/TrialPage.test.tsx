import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { TrialPage } from './TrialPage';
import { PublicSessionContext, type PublicSessionStatus } from '../../../shared/navigation/publicSession';
import { publicContentKeys } from '../../catalog/application/publicContentQueries';
import { cloudflareRefusal } from '../../../test/networkLimits';
import { SIGNED_IN_HINT_KEY } from '../../../shared/navigation/signedInHint';
import { historyCards, historySet } from '../../../test/fixtures';
import { doubleTap } from '../../../test/doubleTap';
import { jsonResponse, renderApp, stubApi, stubFetch } from '../../../test/renderApp';

const recallHintText = /Say the answer to yourself/;

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

/** Rating buttons are named by their label and meaning, such as "Good: Right after a pause". */
function rate(label: string) {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${label}: `) }));
}

function showAnswerAndRate(label: string) {
  click('Show answer');
  rate(label);
}

function trialLinkNames() {
  const actions = screen.getByRole('link', { name: 'Browse reviewers' }).parentElement!;
  return within(actions)
    .getAllByRole('link')
    .map((link) => link.textContent);
}

async function openTrial() {
  const fetchMock = stubFetch(200, historyCards);
  renderApp('/sets/watawat-at-lupang-hinirang/try');
  await screen.findByRole('heading', { name: 'Question 1?' });
  return fetchMock;
}

describe('Five-card trial', () => {
  it('starts on the front of the first card, with the answer hidden', async () => {
    await openTrial();

    expect(screen.getByText('Card 1 of 5')).toBeDefined();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Question 1?' }));
    expect(screen.queryByRole('heading', { name: 'Answer 1.' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Source|Card details)$/ })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Rate your answer' })).toBeNull();
    const checkAnswer = screen.getByRole('button', { name: 'Show answer', description: recallHintText });
    expect(screen.getByRole('heading', { name: 'Question 1?', description: recallHintText })).toBeDefined();
    expect(within(checkAnswer.closest('.review-dock')!).getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Flip card' })).toBeNull();
  });

  it('flips to the answer, its note and source, and the four ratings', async () => {
    await openTrial();

    click('Show answer');

    const answer = screen.getByRole('heading', { name: 'Answer 1.' });
    expect(document.activeElement).toBe(answer);
    expect(screen.queryByRole('heading', { name: 'Question 1?' })).toBeNull();
    click('Card details');
    const details = within(screen.getByRole('dialog', { name: 'Card details' }));
    expect(details.getByText('Note 1.')).toBeDefined();
    expect(details.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
      'Explanation',
      'Source',
    ]);
    expect(details.getByText('Grade 6 book, page 45')).toBeDefined();
    click('Close card details');
    expect(screen.getByText('Published by Revue')).toBeDefined();
    const ratings = within(screen.getByRole('group', { name: 'Rate your answer' }));
    expect(ratings.getAllByRole('button')).toEqual([
      ratings.getByRole('button', { name: /^Missed: Wrong or guessed/ }),
      ratings.getByRole('button', { name: /^Hard: Right with effort/ }),
      ratings.getByRole('button', { name: /^Good: Right after a pause/ }),
      ratings.getByRole('button', { name: /^Easy: Right away/ }),
    ]);
  });

  it('shows the source and author credit when a shared card has no explanation', async () => {
    await openTrial();
    showAnswerAndRate('Good');

    click('Show answer');

    expect(screen.getByRole('heading', { name: 'Answer 2.' })).toBeDefined();
    click('Card details');
    expect(
      within(screen.getByRole('dialog', { name: 'Card details' })).getByText('Source: Class notes, page 2'),
    ).toBeDefined();
    expect(screen.getByText('Published by Revue')).toBeDefined();
    expect(screen.queryByText(/^Note/)).toBeNull();
  });

  it('links a source that has a web address', async () => {
    await openTrial();
    showAnswerAndRate('Good');
    showAnswerAndRate('Good');

    click('Show answer');

    click('Card details');
    expect(screen.getByRole('link', { name: /^Class handout/ }).getAttribute('href')).toBe(
      'https://example.com/handout-3',
    );
  });

  it('flips back to reread the question, and the ratings stay available', async () => {
    await openTrial();
    click('Show answer');

    click('Back to question');

    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Question 1?' }));
    expect(screen.getByRole('group', { name: 'Rate your answer' })).toBeDefined();

    fireEvent.click(screen.getByRole('heading', { name: 'Question 1?' }));
    expect(screen.queryByRole('heading', { name: 'Answer 1.' })).toBeNull();
    expect(screen.queryByText(recallHintText)).toBeNull();

    click('Back to answer');

    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Answer 1.' }));
    expect(screen.getByRole('group', { name: 'Rate your answer' })).toBeDefined();
  });

  it('keeps the answer hidden when the question or card surface is tapped', async () => {
    await openTrial();
    const question = screen.getByRole('heading', { name: 'Question 1?' });

    fireEvent.click(question);

    expect(screen.queryByRole('heading', { name: 'Answer 1.' })).toBeNull();
    fireEvent.click(question.closest('section')!);
    expect(screen.queryByRole('heading', { name: 'Answer 1.' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Rate your answer' })).toBeNull();
  });

  it('moves straight to the next card after a rating', async () => {
    await openTrial();

    showAnswerAndRate('Missed');

    expect(screen.getByText('Card 2 of 5')).toBeDefined();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Question 2?' }));
    expect(screen.queryByRole('heading', { name: 'Answer 2.' })).toBeNull();
    expect(screen.getByText(recallHintText)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Show answer' })).toBeDefined();
  });

  it('keeps the next answer hidden after a double tap on a rating', async () => {
    await openTrial();
    click('Show answer');
    await doubleTap(screen.getByRole('button', { name: /^Good: / }), () =>
      screen.getByRole('button', { name: 'Show answer' }),
    );

    expect(screen.getByText('Card 2 of 5')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Show answer' })).toBeDefined();
  });

  it('keeps the current answer and earlier ratings when a background refresh fails and recovers', async () => {
    const fetchMock = stubFetch(200, historyCards);
    const { queryClient } = renderApp('/sets/watawat-at-lupang-hinirang/try');
    const queryKey = publicContentKeys.trial('watawat-at-lupang-hinirang');
    await screen.findByRole('heading', { name: 'Question 1?' });
    showAnswerAndRate('Missed');
    click('Show answer');

    fetchMock.mockResolvedValue(jsonResponse(503));
    act(() => {
      void queryClient.refetchQueries({ queryKey });
    });
    await waitFor(() => expect(queryClient.getQueryState(queryKey)?.status).toBe('error'));

    expect(screen.getByText('Card 2 of 5')).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Answer 2.' })).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'We couldn’t load this page' })).toBeNull();

    fetchMock.mockResolvedValue(jsonResponse(200, historyCards));
    act(() => {
      void queryClient.refetchQueries({ queryKey });
    });
    await waitFor(() => expect(queryClient.getQueryState(queryKey)?.status).toBe('success'));

    expect(screen.getByText('Card 2 of 5')).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Answer 2.' })).toBeDefined();
    rate('Easy');
    for (let card = 3; card <= 5; card++) {
      showAnswerAndRate('Good');
    }
    expect(screen.getByRole('heading', { name: 'You practiced 5 cards.' })).toBeDefined();
    expect(within(screen.getByRole('list', { name: 'Tomorrow' })).getByText('Question 1?')).toBeDefined();
    expect(within(screen.getByRole('list', { name: 'In a week or more' })).getByText('Question 2?')).toBeDefined();
  });

  it.each([
    ['the server is busy', () => jsonResponse(503)],
    ['Cloudflare refuses it', () => cloudflareRefusal()],
  ])('offers a retry when %s and the cards don’t load', async (_, refusal) => {
    const fetchMock = stubFetch(503);
    fetchMock.mockImplementation(async (path) =>
      path === '/api/v1/auth/session' ? jsonResponse(200, { signedIn: false }) : refusal(),
    );
    renderApp('/sets/watawat-at-lupang-hinirang/try');
    await screen.findByRole('heading', { name: 'We couldn’t load this page' });

    fetchMock.mockResolvedValue(jsonResponse(200, historyCards));
    click('Try again');

    expect(await screen.findByRole('heading', { name: 'Question 1?' })).toBeDefined();
    expect(screen.getByText('Card 1 of 5')).toBeDefined();
  });

  it('goes back to the set it came from', async () => {
    stubApi({
      '/api/v1/public-sets/watawat-at-lupang-hinirang': historySet,
      '/api/v1/public-sets/watawat-at-lupang-hinirang/demo-cards': historyCards,
    });
    renderApp(['/sets/watawat-at-lupang-hinirang', '/sets/watawat-at-lupang-hinirang/try']);
    await screen.findByRole('heading', { name: 'Question 1?' });

    click('Exit trial');

    expect(await screen.findByRole('heading', { level: 1, name: 'Watawat at Lupang Hinirang' })).toBeDefined();
  });

  it('opens the set when Back is pressed on a trial opened directly', async () => {
    stubApi({
      '/api/v1/public-sets/watawat-at-lupang-hinirang': historySet,
      '/api/v1/public-sets/watawat-at-lupang-hinirang/demo-cards': historyCards,
    });
    renderApp('/sets/watawat-at-lupang-hinirang/try');
    await screen.findByRole('heading', { name: 'Question 1?' });

    click('Exit trial');

    expect(await screen.findByRole('heading', { level: 1, name: 'Watawat at Lupang Hinirang' })).toBeDefined();
  });

  it('ends with when each card would come back, says nothing was saved, and sends only the two step counts', async () => {
    const fetchMock = await openTrial();
    const initialRequests = fetchMock.mock.calls.length;

    for (const label of ['Easy', 'Good', 'Hard', 'Missed', 'Good']) {
      showAnswerAndRate(label);
    }

    const heading = screen.getByRole('heading', { level: 1, name: 'You practiced 5 cards.' });
    expect(document.activeElement).toBe(heading);
    const answered = Array.from(document.querySelectorAll('.answered-cards > li'));
    expect(answered.map((card) => card.querySelectorAll(String.raw`.fill-\(--rating-ink\)`).length)).toEqual([
      4, 3, 2, 1, 3,
    ]);
    expect(screen.getByRole('heading', { name: 'Example schedule' })).toBeDefined();
    expect(screen.getByText('Tomorrow').closest('details')?.open).toBe(true);
    expect(screen.getByText('In a few days').closest('details')?.open).toBe(false);
    fireEvent.click(screen.getByText('In a few days'));
    fireEvent.click(screen.getByText('In a week or more'));
    expect(Array.from(document.querySelectorAll('summary [id]'), (label) => label.textContent)).toEqual([
      'Tomorrow',
      'In a few days',
      'In a week or more',
    ]);
    const sooner = within(screen.getByRole('list', { name: 'Tomorrow' })).getAllByRole('listitem');
    expect(sooner.map((row) => row.textContent)).toEqual(['Question 3?Hard', 'Question 4?Missed']);
    const later = within(screen.getByRole('list', { name: 'In a few days' })).getAllByRole('listitem');
    expect(later.map((row) => row.textContent)).toEqual(['Question 2?Good', 'Question 5?Good']);
    const longest = within(screen.getByRole('list', { name: 'In a week or more' })).getAllByRole('listitem');
    expect(longest.map((row) => row.textContent)).toEqual(['Question 1?Easy']);
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    expect(screen.getByText('1 card')).toBeDefined();
    expect(screen.getByText(/This practice wasn’t saved./)).toBeDefined();
    expect(screen.queryByText('Keep reviewing these cards')).toBeNull();
    expect(screen.getByRole('link', { name: 'Browse reviewers' }).getAttribute('href')).toBe('/sets');
    expect(screen.getByRole('link', { name: 'View topic details' }).getAttribute('href')).toBe(
      '/sets/watawat-at-lupang-hinirang',
    );
    expect(trialLinkNames()).toEqual(['View topic details', 'Browse reviewers']);
    const laterRequests = fetchMock.mock.calls.slice(initialRequests) as unknown as [string, RequestInit][];
    expect(laterRequests.map(([path, { body }]) => `${path} ${String(body as URLSearchParams)}`)).toEqual([
      '/api/v1/step-counts step=trial_start&reviewer=watawat-at-lupang-hinirang&from=',
      '/api/v1/step-counts step=trial_finish&reviewer=watawat-at-lupang-hinirang&from=',
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/public-sets/watawat-at-lupang-hinirang/demo-cards',
      expect.anything(),
    );
  });

  it('shows one timing group and no empty earlier groups when every card was Easy', async () => {
    await openTrial();

    for (let card = 0; card < 5; card++) {
      showAnswerAndRate('Easy');
    }

    expect(Array.from(document.querySelectorAll('summary [id]'), (label) => label.textContent)).toEqual([
      'In a week or more',
    ]);
    expect(screen.getAllByText('In a week or more')).toHaveLength(1);
    expect(screen.getByText('5 cards')).toBeDefined();
    expect(within(screen.getByRole('list', { name: 'In a week or more' })).getAllByRole('listitem')).toHaveLength(5);
    expect(screen.queryByRole('heading', { name: 'Tomorrow' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'In a few days' })).toBeNull();
  });

  it('says the trial is unavailable when the server has no trial cards', async () => {
    stubFetch(404);

    renderApp('/sets/watawat-at-lupang-hinirang/try');

    expect(await screen.findByRole('heading', { name: 'The 5-card trial isn’t available right now' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'View topic details' }).getAttribute('href')).toBe(
      '/sets/watawat-at-lupang-hinirang',
    );
    expect(trialLinkNames()).toEqual(['Browse reviewers', 'View topic details']);
  });
  it('keeps the starting questions, answers, credit and ratings when refreshed cards change', async () => {
    const fetchMock = stubFetch(200, historyCards);
    const view = renderApp('/sets/watawat-at-lupang-hinirang/try');
    const queryKey = publicContentKeys.trial('watawat-at-lupang-hinirang');
    await screen.findByRole('heading', { name: 'Question 1?' });
    showAnswerAndRate('Missed');
    click('Show answer');

    const replacement = {
      ...historyCards,
      publisherName: 'Another publisher',
      cards: historyCards.cards
        .map((card) => ({
          ...card,
          key: `replacement-${card.key}`,
          question: `New ${card.question}`,
          answer: `New ${card.answer}`,
        }))
        .reverse(),
    };
    fetchMock.mockImplementation(async () => jsonResponse(200, replacement));
    act(() => {
      void view.queryClient.refetchQueries({ queryKey });
    });
    await waitFor(() => expect(view.queryClient.getQueryData(queryKey)).toMatchObject({ value: replacement }));

    expect(screen.getByRole('heading', { name: 'Answer 2.' })).toBeDefined();
    expect(screen.getByText('Published by Revue')).toBeDefined();
    rate('Easy');
    for (let card = 3; card <= 5; card++) showAnswerAndRate('Good');
    expect(within(screen.getByRole('list', { name: 'Tomorrow' })).getByText('Question 1?')).toBeDefined();
    expect(within(screen.getByRole('list', { name: 'In a week or more' })).getByText('Question 2?')).toBeDefined();
    expect(screen.queryByText('New Question 5?')).toBeNull();

    view.unmount();
    renderApp('/sets/watawat-at-lupang-hinirang/try');
    expect(await screen.findByRole('heading', { name: 'New Question 5?' })).toBeDefined();
    expect(screen.getByText('Card 1 of 5')).toBeDefined();
  });

  it('ends an active trial when a refresh says its content is unavailable', async () => {
    const fetchMock = stubFetch(200, historyCards);
    const { queryClient } = renderApp('/sets/watawat-at-lupang-hinirang/try');
    await screen.findByRole('heading', { name: 'Question 1?' });
    showAnswerAndRate('Good');
    fetchMock.mockResolvedValue(jsonResponse(404));
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: publicContentKeys.trial('watawat-at-lupang-hinirang') });
    });
    expect(await screen.findByRole('heading', { name: 'The 5-card trial isn’t available right now' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Show answer' })).toBeNull();
  });

  it('keeps the finish links in place when the session check ends after the trial', async () => {
    const reader = { trialCards: async () => historyCards };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(publicContentKeys.trial('watawat-at-lupang-hinirang'), {
      value: historyCards,
      started: 0,
      finished: 0,
    });
    const trialWithSession = (session: PublicSessionStatus) => (
      <QueryClientProvider client={queryClient}>
        <PublicSessionContext value={session}>
          <MemoryRouter initialEntries={['/sets/watawat-at-lupang-hinirang/try']}>
            <Routes>
              <Route path="/sets/:setKey/try" element={<TrialPage reader={reader} SaveOffer={() => null} />} />
            </Routes>
          </MemoryRouter>
        </PublicSessionContext>
      </QueryClientProvider>
    );
    const view = render(trialWithSession('checking'));
    await screen.findByRole('heading', { name: 'Question 1?' });
    for (let card = 0; card < 5; card++) showAnswerAndRate('Good');
    expect(trialLinkNames()).toEqual(['View topic details', 'Browse reviewers']);

    view.rerender(trialWithSession('signed-in'));
    expect(trialLinkNames()).toEqual(['View topic details', 'Browse reviewers']);
  });

  it('uses its supplied reader without a catalog provider and starts fresh when the set changes', async () => {
    const otherCards = {
      ...historyCards,
      cards: historyCards.cards.map((card) => ({ ...card, question: `Other ${card.question}` })),
    };
    const reader = { trialCards: async (key: string) => (key === 'other-set' ? otherCards : historyCards) };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(publicContentKeys.trial('watawat-at-lupang-hinirang'), {
      value: historyCards,
      started: 0,
      finished: 0,
    });
    queryClient.setQueryData(publicContentKeys.trial('other-set'), { value: otherCards, started: 0, finished: 0 });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/sets/watawat-at-lupang-hinirang/try']}>
          <Link to="/sets/other-set/try">Next trial</Link>
          <Routes>
            <Route path="/sets/:setKey/try" element={<TrialPage reader={reader} SaveOffer={() => null} />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByRole('heading', { name: 'Question 1?' });
    showAnswerAndRate('Missed');
    fireEvent.click(screen.getByRole('link', { name: 'Next trial' }));
    expect(await screen.findByRole('heading', { name: 'Other Question 1?' })).toBeDefined();
    expect(screen.getByText('Card 1 of 5')).toBeDefined();
  });
});

describe('the save offer after a trial', () => {
  const savePath = `/api/v1/sets/${Number.parseInt(historySet.shareCode, 36)}/save`;
  const reviewerPage = '/sets/watawat-at-lupang-hinirang';

  function signInFromAnotherTab() {
    act(() => {
      localStorage.setItem('revue.session-revision', 'other-tab-signed-in');
      window.dispatchEvent(new StorageEvent('storage', { key: 'revue.session-revision' }));
    });
  }

  type Learner = {
    signedIn: boolean;
    saved?: boolean;
    saveAnswer?: () => Response;
    sessionAnswer?: () => Response;
    pageState?: unknown;
  };

  async function finishSavableTrial({
    signedIn,
    saved = false,
    saveAnswer = () => jsonResponse(200, {}),
    sessionAnswer = () => jsonResponse(200, { signedIn }),
    pageState,
  }: Learner) {
    if (signedIn) localStorage.setItem(SIGNED_IN_HINT_KEY, 'true');
    const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === '/api/v1/auth/session') return sessionAnswer();
      if (path === '/api/v1/auth/csrf')
        return jsonResponse(200, { token: 'csrf', headerName: 'X-XSRF-TOKEN', username: 'learner' });
      if (path.endsWith('/demo-cards')) return jsonResponse(200, { ...historyCards, saveAllowed: true });
      if (path !== savePath) return jsonResponse(404);
      if (init?.method !== 'POST') return jsonResponse(200, { saved });
      const answer = saveAnswer();
      saved = answer.ok;
      return answer;
    });
    vi.stubGlobal('fetch', fetcher);
    renderApp(`${reviewerPage}/try`, pageState);
    await screen.findByRole('heading', { name: 'Question 1?' });
    for (let card = 0; card < 5; card++) showAnswerAndRate('Good');
    return fetcher;
  }

  it('sends a signed-out visitor to Create account and back, and keeps the other links quiet', async () => {
    const fetcher = await finishSavableTrial({ signedIn: false });

    const offer = screen.getByRole('region', { name: 'Keep reviewing these cards' });
    expect(offer.textContent).toContain('Save this reviewer with a free account. Each card comes back when it’s due.');
    const save = within(offer).getByRole('link', { name: 'Save this reviewer' });
    expect(save.getAttribute('href')).toBe('/register?returnTo=%2Fsets%2Fwatawat-at-lupang-hinirang');
    expect(offer.nextElementSibling).toBe(screen.getByRole('region', { name: 'Example schedule' }));
    const browse = screen.getByRole('link', { name: 'Browse reviewers' });
    expect(browse.className).toBe(screen.getByRole('link', { name: 'View topic details' }).className);
    expect(fetcher.mock.calls.filter(([path]) => path === savePath)).toEqual([]);
  });

  it('saves for a signed-in learner, then opens the Library', async () => {
    await finishSavableTrial({ signedIn: true });

    fireEvent.click(await screen.findByRole('button', { name: 'Save to Library' }));

    const offer = await screen.findByRole('region', { name: 'You can keep reviewing' });
    expect(offer.textContent).toContain('Saved to your Library. Its cards start as new in Today.');
    expect(within(offer).getByRole('link', { name: 'Open Library' }).getAttribute('href')).toBe(
      '/library?shelf=saved&set=1',
    );
  });

  it('tells a learner who already saved it that its cards are in Today', async () => {
    await finishSavableTrial({ signedIn: true, saved: true });
    expect(await screen.findByRole('region', { name: 'You can keep reviewing' })).toBeDefined();
  });

  it('keeps Browse reviewers quiet for a learner who came from Browse', async () => {
    await finishSavableTrial({ signedIn: true, pageState: { fromPublished: true } });
    const browse = screen.getByRole('button', { name: 'Browse reviewers' });
    expect(browse.className).toBe(screen.getByRole('button', { name: 'View topic details' }).className);
  });

  it('says only that the reviewer is gone when it can no longer be saved', async () => {
    await finishSavableTrial({ signedIn: true, saveAnswer: () => jsonResponse(404) });

    fireEvent.click(await screen.findByRole('button', { name: 'Save to Library' }));

    const problem = await screen.findByText('This reviewer is no longer available to save.');
    expect(problem.closest('section')!.textContent).not.toContain('Save this reviewer');
  });

  it('drops a failed save when another tab changes the account', async () => {
    await finishSavableTrial({ signedIn: true, saveAnswer: () => jsonResponse(500) });
    fireEvent.click(await screen.findByRole('button', { name: 'Save to Library' }));
    await screen.findByRole('button', { name: 'Try saving again' });

    signInFromAnotherTab();

    expect(await screen.findByRole('button', { name: 'Save to Library' })).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('recognizes a remembered learner when the session check fails', async () => {
    await finishSavableTrial({ signedIn: true, saved: true, sessionAnswer: () => jsonResponse(500) });
    expect(await screen.findByRole('link', { name: 'Open Library' })).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Save this reviewer' })).toBeNull();
  });

  it('still offers an account to a signed-out visitor whose browser blocks storage', async () => {
    const blocked = () => {
      throw new DOMException('Storage blocked', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });
    const fetcher = await finishSavableTrial({ signedIn: false });
    expect(await screen.findByRole('link', { name: 'Save this reviewer' })).toBeDefined();
    expect(fetcher.mock.calls.filter(([path]) => path === savePath)).toEqual([]);
  });

  it('lets the visitor save here after signing in from another tab', async () => {
    let signedIn = false;
    await finishSavableTrial({ signedIn, sessionAnswer: () => jsonResponse(200, { signedIn }) });
    expect(screen.getByRole('link', { name: 'Save this reviewer' })).toBeDefined();

    signedIn = true;
    signInFromAnotherTab();

    expect(await screen.findByRole('button', { name: 'Save to Library' })).toBeDefined();
  });

  it('offers only a sign-in after the server refuses a save because the session ended', async () => {
    await finishSavableTrial({ signedIn: true, saveAnswer: () => jsonResponse(401) });

    fireEvent.click(await screen.findByRole('button', { name: 'Save to Library' }));

    const signIn = await screen.findByRole('link', { name: 'Sign in to save' });
    expect(signIn.getAttribute('href')).toBe('/sign-in?returnTo=%2Fsets%2Fwatawat-at-lupang-hinirang');
    expect(screen.queryByRole('link', { name: 'Save this reviewer' })).toBeNull();
  });
});
