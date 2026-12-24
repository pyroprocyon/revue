import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { renderApp, stubApi } from '../test/renderApp';

const aces = {
  today: '2026-12-23',
  count: 0,
  cardsStarted: 64,
  daysStudied: 9,
  firstAceExpected: true,
  milestones: [],
  jokersCaught: 0,
  bestJoker: null,
  longestMemory: null,
};

it('switches between Wins and Account under one title, and keeps focus on the switch', async () => {
  stubApi({
    '/api/v1/auth/session': { signedIn: true },
    '/api/v1/me': { username: 'learner' },
    '/api/v1/me/aces': aces,
  });
  const { router } = renderApp('/you');
  await screen.findByText('64 cards started');
  const title = screen.getByRole('heading', { level: 1, name: 'You' });
  const views = within(screen.getByRole('navigation', { name: 'You' }));
  const tab = () =>
    within(screen.getByRole('navigation', { name: 'Your workspace' })).getByRole('link', { name: 'You' });
  expect(views.getByRole('link', { name: 'Wins' }).getAttribute('aria-current')).toBe('page');
  expect(tab().getAttribute('aria-current')).toBe('page');

  const account = views.getByRole('link', { name: 'Account' });
  account.focus();
  fireEvent.click(account);
  await screen.findByRole('heading', { name: 'Your account' });
  expect(router.state.location.pathname).toBe('/account');
  expect(screen.getByRole('heading', { level: 1, name: 'You' })).toBe(title);
  expect(document.activeElement).toBe(account);
  expect(account.getAttribute('aria-current')).toBe('page');
  expect(tab().getAttribute('aria-current')).toBe('page');
  expect(screen.queryByText('64 cards started')).toBeNull();

  fireEvent.click(tab());
  await screen.findByText('64 cards started');
  expect(router.state.location.pathname).toBe('/you');
});

it('does not add a second history entry when Account is pressed again', async () => {
  stubApi({ '/api/v1/auth/session': { signedIn: true }, '/api/v1/me': { username: 'learner' } });
  const { router } = renderApp(['/library', '/account#recovery-email']);
  await screen.findByRole('heading', { name: 'Your account' });
  fireEvent.click(within(screen.getByRole('navigation', { name: 'You' })).getByRole('link', { name: 'Account' }));
  await waitFor(() => expect(router.state.location.hash).toBe(''));
  await router.navigate(-1);
  await waitFor(() => expect(router.state.location.pathname).toBe('/library'));
});
