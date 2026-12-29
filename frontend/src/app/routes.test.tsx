import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderApp, stubFetch } from '../test/renderApp';

vi.mock('./App', () => ({
  App: () => {
    throw new Error('Layout failed');
  },
}));

describe('app routes', () => {
  it('replaces a crashed layout with a branded error page and no technical details, and counts it once', async () => {
    const reactLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fetchMock = stubFetch(204);
    document.head.insertAdjacentHTML('beforeend', '<meta name="revue-build" content="0123456789abcdef">');
    renderApp('/library');
    expect(await screen.findByRole('heading', { name: 'Something went wrong', level: 1 })).toBeDefined();
    expect(screen.getByText('This page stopped working.')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Go to the home page' }).getAttribute('href')).toBe('/');
    expect(screen.queryByText(/Layout failed/)).toBeNull();
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/api/v1/page-crashes']);
    reactLog.mockRestore();
  });
});
