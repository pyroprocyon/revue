import { act, render, screen } from '@testing-library/react';
import { createMemoryHistory } from 'history';
import { Route, Routes } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { APP_BUILD_HEADER, noteServerBuild } from '../http/appBuild';
import { watchForAppUpdates } from './appUpdate';
import { WorkspaceRouter } from './WorkspaceRouter';

const stopWatching: (() => void)[] = [];

afterEach(() => {
  stopWatching.splice(0).forEach((stop) => stop());
  document.head.querySelector('meta[name="revue-build"]')?.remove();
  sessionStorage.clear();
});

it('shows the reload status instead of the next page once moving to it starts an update reload', () => {
  const pageBuild = document.createElement('meta');
  pageBuild.name = 'revue-build';
  pageBuild.content = 'aaaaaaaaaaaaaaaa';
  document.head.append(pageBuild);
  const history = createMemoryHistory({ initialEntries: ['/today'] });
  const reload = vi.fn();
  stopWatching.push(watchForAppUpdates(history, reload));
  const nextPageRenders = vi.fn();
  function NextPage() {
    nextPageRenders();
    return <h1>Library</h1>;
  }
  render(
    <WorkspaceRouter history={history}>
      <Routes>
        <Route path="/today" element={<h1>Today</h1>} />
        <Route path="/library" element={<NextPage />} />
      </Routes>
    </WorkspaceRouter>,
  );
  window.dispatchEvent(new Event('pointerdown'));
  noteServerBuild(new Response(null, { headers: { [APP_BUILD_HEADER]: 'bbbbbbbbbbbbbbbb' } }));

  act(() => history.push('/library'));

  expect(reload).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Reloading this page…')).toBeDefined();
  expect(nextPageRenders).not.toHaveBeenCalled();
});
