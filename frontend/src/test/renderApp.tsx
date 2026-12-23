import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryHistory, parsePath } from 'history';
import { vi } from 'vitest';
import { App } from '../app/App';
import { createQueryClient } from '../shared/cache/queryClient';
import { WorkspaceRouter } from '../shared/navigation/WorkspaceRouter';

/**
 * Renders the whole app at a browser route, without retries, so a failed request fails at once.
 * Pass several paths to start with browser history; the last one is the open page. Pass the state its history entry
 * holds to open the page as a reload does.
 */
export function renderApp(paths: string | string[], state?: unknown) {
  const history = typeof paths === 'string' ? [paths] : paths;
  const queryClient = createQueryClient({ retry: false });
  const initialEntries = history.map((path, index) => ({
    ...parsePath(path),
    ...(index === 0 && { key: 'default' }),
    ...(index === history.length - 1 && { state }),
  }));
  const navigation = createMemoryHistory({ initialEntries });
  const router = {
    get state() {
      return { location: navigation.location };
    },
    navigate(to: string | number): Promise<void> {
      if (typeof to === 'number') navigation.go(to);
      else navigation.push(to);
      return Promise.resolve();
    },
  };
  const view = render(
    <QueryClientProvider client={queryClient}>
      <WorkspaceRouter history={navigation}>
        <App />
      </WorkspaceRouter>
    </QueryClientProvider>,
  );
  return { ...view, queryClient, router };
}

/** Stubs a signed-out session and supplies the given response for other requests. */
export function stubFetch(status: number, body?: unknown) {
  const fetchMock = vi.fn(async (path: string) =>
    path === '/api/v1/auth/session' ? jsonResponse(200, { signedIn: false }) : jsonResponse(status, body),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** Replaces fetch so each API path answers with its own JSON body; any other path gets 404. */
export function stubApi(bodiesByPath: Record<string, unknown>) {
  const fetchMock = vi.fn(async (path: string) =>
    path in bodiesByPath ? jsonResponse(200, bodiesByPath[path]) : jsonResponse(404),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export function requestBodyText(init: RequestInit | undefined): string {
  if (typeof init?.body !== 'string') throw new Error('Expected a text request body');
  return init.body;
}

export function requestBodyJson(init: RequestInit | undefined): unknown {
  return JSON.parse(requestBodyText(init));
}

export function jsonResponse(status: number, body?: unknown): Response {
  const text = body === undefined ? null : JSON.stringify(body);
  return new Response(text, { status, headers: { 'Content-Type': 'application/json' } });
}
