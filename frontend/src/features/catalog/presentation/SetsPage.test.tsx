import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { historySet, reviewerGroups } from '../../../test/fixtures';
import { jsonResponse, renderApp, stubFetch } from '../../../test/renderApp';

const GROUPS = '/api/v1/public-sets/catalog/groups';

function stubCatalog(answer: () => Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => (path === GROUPS ? answer() : jsonResponse(200, { signedIn: false }))),
  );
}

describe('Set list', () => {
  it('lists every reviewer under its group without pagination even on an older bookmarked page', async () => {
    const budget = { ...historySet, setKey: 'kasya-ba', title: 'Kasya Ba?' };
    stubCatalog(() => jsonResponse(200, [...reviewerGroups, { title: 'Practical Math', reviewers: [budget] }]));
    renderApp('/sets?after=old-cursor');

    expect(await screen.findByRole('heading', { level: 1, name: 'Reviewers' })).toBeDefined();
    expect(screen.getByText('Try a five-card practice session.')).toBeDefined();
    await screen.findByText(historySet.title);
    const links = within(screen.getByRole('region', { name: 'Start here' })).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/sets/watawat-at-lupang-hinirang',
      '/sets/totoo-ba-yan',
    ]);
    const budgetLink = within(screen.getByRole('region', { name: 'Practical Math' })).getByRole('link');
    expect(budgetLink.getAttribute('href')).toBe('/sets/kasya-ba');
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    expect(links[0].textContent).toContain('Five moments from Mactan to Malolos.');
  });

  it('shows no group title when there is only one group', async () => {
    stubCatalog(() => jsonResponse(200, reviewerGroups));

    renderApp('/sets');

    expect(await screen.findByText(historySet.title)).toBeDefined();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
  });

  it('loads the list after a busy catalog answer without a click', async () => {
    const answers = [jsonResponse(503), jsonResponse(200, reviewerGroups)];
    stubCatalog(() => answers.shift() ?? jsonResponse(500));

    renderApp('/sets');

    expect(await screen.findByText(historySet.title)).toBeDefined();
    expect(answers).toHaveLength(0);
  });

  it('offers Try again at once after any other failure', async () => {
    const catalogAnswer = vi.fn(() => jsonResponse(500));
    stubCatalog(catalogAnswer);

    renderApp('/sets');

    expect(await screen.findByRole('button', { name: 'Try again' })).toBeDefined();
    expect(catalogAnswer).toHaveBeenCalledTimes(1);
  });

  it('says so when no set is available and asks a visitor to sign in to make a deck', async () => {
    stubFetch(200, []);

    renderApp('/sets');

    expect(await screen.findByRole('heading', { name: 'No reviewers are available right now' })).toBeDefined();
    expect(await screen.findByText('Sign in to create your own deck in Library.')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/sign-in?returnTo=%2Flibrary');
  });

  it('points a signed-in learner to Library when no set is available', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) => (path === GROUPS ? jsonResponse(200, []) : jsonResponse(200, { signedIn: true }))),
    );

    renderApp('/sets');

    expect(await screen.findByText('Create a deck in Library to study your own cards.')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Create a deck' }).getAttribute('href')).toBe('/library/decks/new');
  });
});
