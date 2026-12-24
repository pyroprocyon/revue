import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { historySet, natureSet } from '../test/fixtures';
import { jsonResponse, renderApp, stubFetch } from '../test/renderApp';
import { shouldWaitForSession, saveSignedInHint } from '../shared/navigation/signedInHint';

describe('App', () => {
  it.each(['signed-in', 'guest', 'unavailable'])(
    'waits before choosing the homepage for a %s session in a browser that was signed in before',
    async (session) => {
      saveSignedInHint(true);
      let finish!: (response: Response) => void;
      const pending = new Promise<Response>((resolve) => {
        finish = resolve;
      });
      vi.stubGlobal(
        'fetch',
        vi.fn(async (path: string) => {
          if (path === '/api/v1/auth/session') return pending;
          if (path === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
          if (path.split('?')[0] === '/api/v1/cards/due')
            return jsonResponse(200, {
              totalCards: 0,
              availableCards: 0,
              dueCards: 0,
              newCards: 0,
              nextReviewDate: null,
              cards: [],
            });
          return jsonResponse(200, []);
        }),
      );
      renderApp('/');
      expect(screen.queryByRole('heading', { name: 'Get that ‘I know this’ feeling.' })).toBeNull();
      expect(screen.queryByRole('status')).toBeNull();
      expect(await screen.findByRole('status')).toHaveProperty('textContent', 'Checking your session…');
      expect(screen.queryByRole('heading', { name: 'Get that ‘I know this’ feeling.' })).toBeNull();

      await act(async () =>
        finish(
          session === 'unavailable' ? jsonResponse(500) : jsonResponse(200, { signedIn: session === 'signed-in' }),
        ),
      );
      expect(
        await screen.findByRole('heading', {
          name: session === 'signed-in' ? 'Your review' : 'Get that ‘I know this’ feeling.',
        }),
      ).toBeDefined();
      // Only a confirmed guest answer clears the hint; a failed check keeps it.
      expect(shouldWaitForSession()).toBe(session !== 'guest');
    },
  );

  it('opens Join at the short invitation route and preserves only the validated return destination', async () => {
    stubFetch(404);
    const { router } = renderApp('/i?returnTo=%2Flibrary&invite=ignored#old-code');
    expect(await screen.findByRole('textbox', { name: 'Invite code' })).toBeDefined();
    expect(router.state.location).toMatchObject({ pathname: '/join', search: '?returnTo=%2Flibrary', hash: '' });
    expect(screen.queryByRole('textbox', { name: /^Username/ })).toBeNull();
  });

  it('clears the signup password and its problem when switching to sign-in', async () => {
    const fetcher = stubFetch(204);
    renderApp('/register');
    fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'student' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: crypto.randomUUID() } });
    fetcher.mockRejectedValue(new TypeError('Failed to fetch'));
    fireEvent.click(await screen.findByRole('button', { name: 'Create account' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('link', { name: 'Sign in' }));
    await screen.findByRole('heading', { name: 'Welcome back' });
    expect(screen.queryByRole('alert')).toBeNull();
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('');
  });

  it('moves focus to a policy page title, but leaves a section link on its own target', async () => {
    stubFetch(404);
    const page = renderApp('/privacy');
    const title = await screen.findByRole('heading', { name: 'Privacy notice' });
    expect(document.activeElement).toBe(title);
    page.unmount();

    // jsdom has no scrollIntoView, which the app calls for a section link.
    Element.prototype.scrollIntoView = vi.fn();
    try {
      renderApp('/terms#help-and-corrections');
      const terms = await screen.findByRole('heading', { level: 1 });
      expect(document.activeElement).not.toBe(terms);
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });

  it('leads the home page with the headline and the way into the sets', async () => {
    stubFetch(200, [historySet, natureSet]);
    renderApp('/');

    expect(await screen.findByRole('heading', { level: 1, name: 'Get that ‘I know this’ feeling.' })).toBeDefined();
    expect(screen.getByText('From Tuesday’s quiz to finals week, remember more.')).toBeDefined();
    expect(screen.getByRole('heading', { level: 2, name: 'Walk into class holding Aces.' })).toBeDefined();
    expect(screen.getByText('40 of 60 are Aces')).toBeDefined();
    expect(screen.queryByText(/\b(?:free|plus)\b/i)).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Help and policies' })).toBeNull();
    const start = screen.getByRole('link', { name: 'Start studying' });
    expect(start.getAttribute('href')).toBe('/sets');
    expect(start.nextElementSibling?.textContent).toBe('Try 5 cards. No account needed.');
    expect(screen.queryByRole('link', { name: 'Reviewers', hidden: true })).toBeNull();
    fireEvent.click(start);
    expect(await screen.findByRole('heading', { name: 'Reviewers' })).toBeDefined();
  });

  it('keeps one backdrop on screen while a public page opens and loads', async () => {
    stubFetch(200, [historySet, natureSet]);
    renderApp('/');
    await screen.findByRole('heading', { level: 1, name: 'Get that ‘I know this’ feeling.' });
    const backdrops = () => document.querySelectorAll('.page-framing');
    const [backdrop] = backdrops();

    fireEvent.click(screen.getByRole('link', { name: 'Start studying' }));
    expect(backdrops()).toHaveLength(1);
    expect(backdrops()[0]).toBe(backdrop);
    await screen.findByRole('heading', { name: 'Reviewers' });
    expect(backdrops()).toHaveLength(1);
    expect(backdrops()[0]).toBe(backdrop);
  });

  it('opens the invite form from home and lets visitors continue browsing', async () => {
    stubFetch(200, [historySet, natureSet]);
    renderApp('/');

    // CSS chooses the phone or desktop action group in a real browser.
    fireEvent.click((await screen.findAllByRole('link', { name: 'Create account' }))[0]);
    expect(await screen.findByRole('heading', { name: 'Join Revue' })).toBeDefined();
    expect(screen.getByLabelText('Invite code')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Create account' })).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'Browse reviewers' }));
    expect(await screen.findByRole('heading', { name: 'Reviewers' })).toBeDefined();
  });

  it('lets returning learners sign in from a direct visit to Join', async () => {
    const fetchMock = stubFetch(404);
    renderApp('/join');

    expect(await screen.findByRole('heading', { name: 'Join Revue' })).toBeDefined();
    fireEvent.click(screen.getByRole('link', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeDefined();
    expect(fetchMock.mock.calls.map(([path]) => path).toSorted()).toEqual([
      '/api/v1/auth/session',
      '/api/v1/auth/signup',
    ]);
  });

  it('loads the list of sets in the background, so Start studying opens without waiting', async () => {
    const fetchMock = stubFetch(200, [historySet, natureSet]);

    renderApp('/');

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/v1/public-sets/catalog/groups', expect.anything()),
    );
  });

  it('opens the study guide and lets visitors continue browsing', async () => {
    stubFetch(200, [historySet, natureSet]);
    renderApp('/');

    const studyNav = await screen.findByRole('navigation', { name: 'Study', hidden: true });
    const guideLink = within(studyNav).getByText('How it works');
    fireEvent.click(guideLink);

    expect(await screen.findByRole('heading', { level: 1, name: 'How spaced repetition works' })).toBeDefined();
    expect(screen.getByText('Answer from memory.')).toBeDefined();
    fireEvent.click(screen.getByRole('link', { name: 'Browse reviewers' }));
    expect(await screen.findByRole('heading', { name: 'Reviewers' })).toBeDefined();
  });

  it('lets a visitor turn a sample card to its answer and back with the focus on the side that shows', async () => {
    stubFetch(200, [historySet, natureSet]);
    renderApp('/');

    const samples = await screen.findByRole('list', { name: 'Sample questions. Turn a card to check your answer.' });
    const cards = within(samples).getAllByRole('listitem');
    expect(cards).toHaveLength(7);
    const card = cards.find((item) => within(item).queryByText('Law of demand'))!;
    const [question, answer] = [...card.querySelectorAll('button')];
    expect(question.textContent).toContain('Anong law yan?');
    const hiddenSides = () => [question, answer].filter((side) => side.hasAttribute('inert'));
    expect(hiddenSides()).toEqual([answer]);

    fireEvent.click(question);
    expect(hiddenSides()).toEqual([question]);
    expect(document.activeElement).toBe(answer);

    fireEvent.click(answer);
    expect(hiddenSides()).toEqual([answer]);
    expect(document.activeElement).toBe(question);
  });

  it('shows a not-found page for an unknown route', async () => {
    stubFetch(404);
    renderApp('/no-such-page');

    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeDefined();
    expect((await screen.findByRole('link', { name: 'Go to the home page' })).getAttribute('href')).toBe('/');
  });
});
