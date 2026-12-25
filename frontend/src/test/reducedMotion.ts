import { vi } from 'vitest';

/** jsdom draws no animations, so tests see each screen at once, as a visitor who asked for less motion does. */
export function stubReducedMotion() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('prefers-reduced-motion'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}
