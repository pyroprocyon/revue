import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  appearanceSettings,
  appearanceStartupScript,
  applyAppearance,
  saveAppearance,
  savedAppearance,
  subscribeToAppearance,
} from './appearance';

const { storageKey } = appearanceSettings;
let devicePrefersDark: (matches: boolean) => void;

function shownTheme() {
  return {
    theme: document.documentElement.dataset.theme,
    themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
  };
}

function storageChange(key: string) {
  dispatchEvent(new StorageEvent('storage', { key }));
}

beforeEach(() => {
  const listeners = new Set<() => void>();
  const query = {
    matches: false,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
  };
  vi.stubGlobal('matchMedia', (media: string) => {
    expect(media).toBe('(prefers-color-scheme: dark)');
    return query;
  });
  devicePrefersDark = (matches) => {
    query.matches = matches;
    for (const listener of listeners) listener();
  };
  document.head.insertAdjacentHTML('beforeend', '<meta name="theme-color" content="#ffffff">');
});

afterEach(() => {
  vi.restoreAllMocks();
  document.querySelector('meta[name="theme-color"]')?.remove();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.unsavedAppearance;
});

describe('applyAppearance', () => {
  it('follows the device when nothing is saved', () => {
    devicePrefersDark(true);
    applyAppearance(appearanceSettings);
    expect(shownTheme()).toEqual({ theme: 'dark', themeColor: '#070920' });

    devicePrefersDark(false);
    applyAppearance(appearanceSettings);
    expect(shownTheme()).toEqual({ theme: 'light', themeColor: '#ffffff' });
  });

  it('keeps a saved choice over the device', () => {
    devicePrefersDark(true);
    localStorage.setItem(storageKey, 'light');
    applyAppearance(appearanceSettings);
    expect(shownTheme().theme).toBe('light');

    devicePrefersDark(false);
    localStorage.setItem(storageKey, 'dark');
    applyAppearance(appearanceSettings);
    expect(shownTheme().theme).toBe('dark');
  });

  it('follows the device when storage cannot be read', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    devicePrefersDark(true);
    applyAppearance(appearanceSettings);
    expect(shownTheme().theme).toBe('dark');
    expect(savedAppearance()).toBe('system');
  });

  it('colours the browser bar like the top of the backdrop', () => {
    const theme = readFileSync('src/theme.css', 'utf8');
    expect(theme).toContain('--page-framing-top: var(--oc-white);');
    expect(theme).toContain(`--oc-white: ${appearanceSettings.themeColors.light};`);
    expect(theme).toContain(`--page-framing-top: ${appearanceSettings.themeColors.dark};`);
  });
});

describe('appearance startup script', () => {
  it('runs from its source text and follows later device and saved changes', () => {
    runInThisContext(appearanceStartupScript());
    expect(shownTheme().theme).toBe('light');

    devicePrefersDark(true);
    expect(shownTheme()).toEqual({ theme: 'dark', themeColor: '#070920' });

    localStorage.setItem(storageKey, 'light');
    storageChange('another.key');
    expect(shownTheme().theme).toBe('dark');
    storageChange(storageKey);
    expect(shownTheme().theme).toBe('light');
  });
});

describe('saveAppearance', () => {
  it('saves light or dark, forgets the choice for system and tells subscribers', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToAppearance(listener);

    saveAppearance('dark');
    expect(localStorage.getItem(storageKey)).toBe('dark');
    expect(savedAppearance()).toBe('dark');
    expect(shownTheme().theme).toBe('dark');

    devicePrefersDark(false);
    saveAppearance('system');
    expect(localStorage.getItem(storageKey)).toBeNull();
    expect(savedAppearance()).toBe('system');
    expect(shownTheme().theme).toBe('light');
    expect(listener).toHaveBeenCalledTimes(2);

    storageChange(storageKey);
    expect(listener).toHaveBeenCalledTimes(3);
    unsubscribe();
    saveAppearance('light');
    storageChange(storageKey);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('keeps a choice that cannot be saved until the page reloads, even when the device changes', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    expect(() => saveAppearance('dark')).not.toThrow();
    expect(savedAppearance()).toBe('dark');
    expect(shownTheme()).toEqual({ theme: 'dark', themeColor: '#070920' });
    devicePrefersDark(false);
    applyAppearance(appearanceSettings);
    expect(shownTheme().theme).toBe('dark');

    saveAppearance('system');
    expect(savedAppearance()).toBe('system');
    expect(shownTheme().theme).toBe('light');
    devicePrefersDark(true);
    applyAppearance(appearanceSettings);
    expect(shownTheme().theme).toBe('dark');
  });
});
