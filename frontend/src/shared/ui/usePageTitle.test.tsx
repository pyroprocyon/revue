import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { usePageTitle } from './usePageTitle';

describe('page title', () => {
  beforeEach(() => {
    document.title = 'Watawat at Lupang Hinirang · Revue';
  });

  it("keeps the server's title until the page knows its name", () => {
    renderHook(usePageTitle, { initialProps: undefined as string | undefined });
    expect(document.title).toBe('Watawat at Lupang Hinirang · Revue');
  });

  it('names the tab after the open page and gives it back to the app when the page closes', () => {
    const { rerender, unmount } = renderHook(usePageTitle, { initialProps: 'Reviewers' as string | undefined });
    expect(document.title).toBe('Reviewers · Revue');

    rerender('Totoo Ba Yan?');
    expect(document.title).toBe('Totoo Ba Yan? · Revue');

    rerender(undefined);
    expect(document.title).toBe('Revue');

    unmount();
    expect(document.title).toBe('Revue');
  });

  it("drops the server's title when a page that never learned its name closes", () => {
    const { unmount } = renderHook(usePageTitle, { initialProps: undefined as string | undefined });

    unmount();
    expect(document.title).toBe('Revue');
  });
});
