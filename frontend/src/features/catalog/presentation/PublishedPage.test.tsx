import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { historySet, natureSet } from '../../../test/fixtures';
import { jsonResponse, renderApp } from '../../../test/renderApp';
import { publicContentKeys } from '../application/publicContentQueries';

it('searches the subject index and restores both search scopes after navigation', async () => {
  const biology = { ...historySet, title: 'Cell Biology', subject: 'Biology', saveAllowed: true };
  const computing = { ...natureSet, title: 'Data structures', subject: 'Computing', saveAllowed: true };
  const fetcher = vi.fn(async (path: string) => {
    if (path === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
    if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
    if (path === '/api/v1/public-sets/catalog/subjects')
      return jsonResponse(
        200,
        [biology, computing].map(({ subject }) => ({ subject, topicCount: 1 })),
      );
    if (path === '/api/v1/public-sets?published=true&limit=100&subject=Computing&q=cell') return jsonResponse(200, []);
    if (
      path === '/api/v1/public-sets?published=true&limit=100&subject=Computing' ||
      path === '/api/v1/public-sets?published=true&limit=100&subject=Computing&q=data'
    )
      return jsonResponse(200, [computing]);
    if (path === '/api/v1/public-sets/totoo-ba-yan') return jsonResponse(200, computing);
    if (path === '/api/v1/me/saved-sets/keys') return jsonResponse(200, []);
    return jsonResponse(404);
  });
  vi.stubGlobal('fetch', fetcher);

  const { router } = renderApp('/published');
  await screen.findByRole('heading', { level: 1, name: 'Reviewers' });
  const carousel = await screen.findByRole('region', { name: 'Subjects' });
  const biologyLink = within(carousel).getByRole('link', { name: 'Open Biology' });
  const computingPreview = within(carousel).getByRole('button', { name: 'Next subject: Computing' });
  expect(within(biologyLink).getByText('1 topic')).toBeDefined();
  expect(within(computingPreview).getByText('1 topic')).toBeDefined();
  expect(within(carousel).queryByText('1 of 2')).toBeNull();
  expect(screen.queryByRole('button', { name: 'All subjects' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Browse' }).getAttribute('aria-current')).toBe('page');
  expect(fetcher.mock.calls.some(([path]) => path.includes('published=true'))).toBe(false);

  const subjectSearch = screen.getByRole('searchbox', { name: 'Search subjects' });
  fireEvent.change(subjectSearch, { target: { value: 'data' } });
  expect(screen.getByText('No subjects match your search.')).toBeDefined();
  fireEvent.change(subjectSearch, { target: { value: 'computing' } });
  fireEvent.click(screen.getByRole('link', { name: 'Open Computing' }));

  const topicSearch = screen.getByRole('searchbox', { name: 'Search topics' });
  expect(screen.getByRole('heading', { name: 'Computing', level: 1 })).toBeDefined();
  await screen.findByRole('link', { name: /Data structures/ });
  fireEvent.change(topicSearch, { target: { value: 'cell' } });
  expect(await screen.findByText('No topics match your search.')).toBeDefined();
  fireEvent.change(topicSearch, { target: { value: 'data' } });
  await waitFor(() => expect(router.state.location.search).toContain('q=data'));
  fireEvent.click(await screen.findByRole('link', { name: /Data structures/ }));
  expect(await screen.findByRole('link', { name: 'Try 5 cards' })).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect((await screen.findByRole<HTMLInputElement>('searchbox', { name: 'Search topics' })).value).toBe('data');
  expect(await screen.findByRole('link', { name: /Data structures/ })).toBeDefined();
  fireEvent.click(screen.getByRole('link', { name: /^Reviewers$/ }));
  expect(screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search subjects' }).value).toBe('computing');
});

it('returns to a visible topic without fetching unseen pages when the previous topic disappears', async () => {
  const original = { ...historySet, title: 'Original topic', subject: 'Biology', saveAllowed: true };
  const replacement = { ...natureSet, title: 'Remaining topic', subject: 'Biology', saveAllowed: true };
  const firstPage = '/api/v1/public-sets?published=true&limit=100&subject=Biology';
  let retired = false;
  const fetcher = vi.fn(async (path: string) => {
    if (path === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
    if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
    if (path === '/api/v1/public-sets/catalog/subjects')
      return jsonResponse(200, [{ subject: 'Biology', topicCount: 300 }]);
    if (path === '/api/v1/me/saved-sets/keys') return jsonResponse(200, []);
    if (path === '/api/v1/public-sets/watawat-at-lupang-hinirang') return jsonResponse(200, original);
    if (path.startsWith(firstPage) && !path.includes('after=')) {
      const items = Array.from({ length: 99 }, (_, i) => ({
        ...replacement,
        setKey: `topic-${i}`,
        title: `Topic ${i}`,
      }));
      const response = jsonResponse(200, [retired ? replacement : original, ...items]);
      response.headers.set('X-Next-Cursor', 'later');
      return response;
    }
    if (path.includes('after=later')) return jsonResponse(200, []);
    return jsonResponse(404);
  });
  vi.stubGlobal('fetch', fetcher);

  const { queryClient } = renderApp('/published?subject=Biology');
  fireEvent.click(await screen.findByRole('link', { name: 'Open Original topic' }));
  await screen.findByRole('link', { name: 'Try 5 cards' });
  retired = true;
  queryClient.removeQueries({ queryKey: publicContentKeys.topics });
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));

  const fallback = await screen.findByRole('link', { name: 'Open Remaining topic' });
  await waitFor(() => expect(document.activeElement).toBe(fallback));
  expect(fetcher.mock.calls.map(([path]) => path).filter((path) => path.startsWith('/api/v1/public-sets?'))).toEqual([
    firstPage,
    firstPage,
  ]);
});

const cellBiology = { ...historySet, title: 'Cell Biology', subject: 'Biology', saveAllowed: true };
const genetics = { ...natureSet, title: 'Genetics', subject: 'Biology', saveAllowed: true };
const biologyTopics = '/api/v1/public-sets?published=true&limit=100&subject=Biology';

function browseApi(topics: (path: string) => Response | undefined) {
  const fetcher = vi.fn(async (path: string) => {
    if (path === '/api/v1/me') return jsonResponse(200, { username: 'learner' });
    if (path === '/api/v1/auth/session') return jsonResponse(200, { signedIn: true });
    if (path === '/api/v1/public-sets/catalog/subjects')
      return jsonResponse(200, [
        { subject: 'Biology', topicCount: 2 },
        { subject: 'Computing', topicCount: 1 },
      ]);
    if (path === '/api/v1/me/saved-sets/keys') return jsonResponse(200, []);
    return topics(path) ?? jsonResponse(404);
  });
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

it('filters loaded topics on every key, without asking the server, and writes the search to the URL after a pause', async () => {
  const fetcher = browseApi((path) =>
    path === biologyTopics ? jsonResponse(200, [cellBiology, genetics]) : undefined,
  );
  const { router } = renderApp('/published?subject=Biology');
  await screen.findByRole('link', { name: /Cell Biology/ });
  const field = screen.getByRole('searchbox', { name: 'Search topics' });

  vi.useFakeTimers();
  try {
    fireEvent.change(field, { target: { value: 'GEN' } });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole('link', { name: /Genetics/ })).toBeDefined();
    expect(screen.queryByRole('link', { name: /Cell Biology/ })).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(299));
    expect(router.state.location.search).toBe('?subject=Biology');
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(router.state.location.search).toBe('?subject=Biology&q=GEN');
  } finally {
    vi.useRealTimers();
  }
  expect(fetcher.mock.calls.filter(([path]) => path.includes('q='))).toEqual([]);
});

it('starts each topic search at the first match without rebuilding the topic stack', async () => {
  const cellDivision = { ...cellBiology, setKey: 'cell-division', title: 'Cell division' };
  browseApi((path) => (path === biologyTopics ? jsonResponse(200, [cellBiology, genetics, cellDivision]) : undefined));
  renderApp('/published?subject=Biology');
  const stack = await screen.findByRole('region', { name: 'Topics' });
  fireEvent.click(within(stack).getByRole('button', { name: 'Next topic: Genetics' }));
  expect(within(stack).getByRole('link', { name: 'Open Genetics' })).toBeDefined();

  fireEvent.change(screen.getByRole('searchbox', { name: 'Search topics' }), { target: { value: 'e' } });

  expect(within(stack).getByRole('link', { name: 'Open Cell Biology' })).toBeDefined();
  expect(screen.getByRole('region', { name: 'Topics' })).toBe(stack);
});

it('asks the server once typing pauses when a subject has more topics than are loaded', async () => {
  const fetcher = browseApi((path) => {
    if (path === biologyTopics) {
      const more = Array.from({ length: 99 }, (_, i) => ({ ...cellBiology, setKey: `cell-${i}`, title: `Cell ${i}` }));
      const response = jsonResponse(200, [cellBiology, ...more]);
      response.headers.set('X-Next-Cursor', 'later');
      return response;
    }
    if (path === `${biologyTopics}&q=gen`) return jsonResponse(200, [genetics]);
  });
  renderApp('/published?subject=Biology');
  await screen.findByRole('link', { name: /Cell Biology/ });
  const field = screen.getByRole('searchbox', { name: 'Search topics' });

  vi.useFakeTimers();
  try {
    fireEvent.change(field, { target: { value: 'gen' } });
    await act(() => vi.advanceTimersByTimeAsync(299));
    expect(fetcher.mock.calls.some(([path]) => path.includes('q='))).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(1));
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(screen.getByRole('link', { name: /Genetics/ })).toBeDefined();
  } finally {
    vi.useRealTimers();
  }
  expect(fetcher.mock.calls.map(([path]) => path).filter((path) => path.includes('q='))).toEqual([
    `${biologyTopics}&q=gen`,
  ]);
});

it('keeps focus in the subject search while typing right after returning to the subjects', async () => {
  browseApi((path) =>
    path === '/api/v1/public-sets?published=true&limit=100&subject=Computing' ? jsonResponse(200, []) : undefined,
  );
  const { router } = renderApp('/published?subject=Computing');
  await screen.findByRole('heading', { level: 1, name: 'Computing' });
  fireEvent.click(screen.getByRole('link', { name: /^Reviewers$/ }));
  const computing = await screen.findByRole('link', { name: 'Open Computing' });
  await waitFor(() => expect(document.activeElement).toBe(computing));

  const field = screen.getByRole('searchbox', { name: 'Search subjects' });
  field.focus();
  fireEvent.change(field, { target: { value: 'o' } });
  fireEvent.change(field, { target: { value: 'om' } });
  expect(document.activeElement).toBe(field);
  await waitFor(() => expect(router.state.location.search).toBe('?q=om'));
  expect(document.activeElement).toBe(field);
});

it('restores focus to a subject opened right after typing when Back returns to the subjects', async () => {
  browseApi((path) =>
    path === '/api/v1/public-sets?published=true&limit=100&subject=Computing' ? jsonResponse(200, []) : undefined,
  );
  const { router } = renderApp('/published');
  await screen.findByRole('region', { name: 'Subjects' });
  const field = screen.getByRole('searchbox', { name: 'Search subjects' });
  fireEvent.change(field, { target: { value: 'comp' } });
  fireEvent.click(screen.getByRole('link', { name: 'Open Computing' }));
  await screen.findByRole('heading', { level: 1, name: 'Computing' });

  await act(() => router.navigate(-1));
  const computing = await screen.findByRole('link', { name: 'Open Computing' });
  await waitFor(() => expect(document.activeElement).toBe(computing));
});
