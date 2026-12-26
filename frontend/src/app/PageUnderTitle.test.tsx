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

const tab = (name: string) =>
  within(screen.getByRole('navigation', { name: 'Your workspace' })).getByRole('link', { name });
const press = (name: string) => {
  tab(name).focus();
  fireEvent.click(tab(name));
};
const currentTabs = () =>
  within(screen.getByRole('navigation', { name: 'Your workspace' }))
    .getAllByRole('link')
    .filter((link) => link.getAttribute('aria-current') === 'page')
    .map((link) => link.textContent);

it('opens Wins and Account from their own tabs, each under its own title', async () => {
  stubApi({
    '/api/v1/auth/session': { signedIn: true },
    '/api/v1/me': { username: 'learner' },
    '/api/v1/me/aces': aces,
  });
  const { router } = renderApp('/wins');
  await screen.findByText('64 cards started');
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Wins');
  expect(currentTabs()).toEqual(['Wins']);

  press('Account');
  await screen.findByRole('button', { name: 'Sign out' });
  expect(router.state.location.pathname).toBe('/account');
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Account' }));
  expect(currentTabs()).toEqual(['Account']);
  expect(screen.queryByText('64 cards started')).toBeNull();

  press('Wins');
  await screen.findByText('64 cards started');
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Wins' }));
});

it('opens Wins from the address that You had', async () => {
  stubApi({
    '/api/v1/auth/session': { signedIn: true },
    '/api/v1/me': { username: 'learner' },
    '/api/v1/me/aces': aces,
  });
  const { router } = renderApp('/you');
  await screen.findByText('64 cards started');
  expect(router.state.location.pathname).toBe('/wins');
});

it('does not add a second history entry when the Account tab is pressed again', async () => {
  stubApi({ '/api/v1/auth/session': { signedIn: true }, '/api/v1/me': { username: 'learner' } });
  const { router } = renderApp(['/library', '/account#recovery-email']);
  await screen.findByRole('heading', { name: 'Your account' });
  fireEvent.click(tab('Account'));
  await waitFor(() => expect(router.state.location.hash).toBe(''));
  await router.navigate(-1);
  await waitFor(() => expect(router.state.location.pathname).toBe('/library'));
});
