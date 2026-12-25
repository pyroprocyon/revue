export const APPEARANCES = ['system', 'light', 'dark'] as const;
export type Appearance = (typeof APPEARANCES)[number];
export const APPEARANCE_LABELS: Record<Appearance, string> = { system: 'System', light: 'Light', dark: 'Dark' };

export type AppearanceSettings = {
  storageKey: string;
  darkQuery: string;
  themeColors: Record<'light' | 'dark', string>;
};

export const appearanceSettings: AppearanceSettings = {
  storageKey: 'revue.appearance',
  darkQuery: '(prefers-color-scheme: dark)',
  themeColors: { light: '#ffffff', dark: '#141416' },
};

/**
 * The build copies this and {@link watchAppearance} into the page head as source text, so they may use only their
 * arguments and browser globals.
 */
export function applyAppearance({ storageKey, darkQuery, themeColors }: AppearanceSettings) {
  const root = document.documentElement;
  let saved = root.dataset.unsavedAppearance ?? null;
  if (saved === null) {
    try {
      saved = localStorage.getItem(storageKey);
    } catch {
      // Browsers that block site data throw here, and the device's appearance still applies.
    }
  }
  const theme = saved === 'dark' || (saved !== 'light' && matchMedia(darkQuery).matches) ? 'dark' : 'light';
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColors[theme]);
}

/** Shows a page in dark whatever the learner chose, until {@link applyAppearance} runs again. */
export function showDarkAppearance() {
  document.documentElement.dataset.theme = 'dark';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', appearanceSettings.themeColors.dark);
}

export function watchAppearance(settings: AppearanceSettings, apply: typeof applyAppearance) {
  apply(settings);
  matchMedia(settings.darkQuery).addEventListener('change', () => apply(settings));
  addEventListener('storage', (event) => {
    if (event.key === settings.storageKey) apply(settings);
  });
}

export function appearanceStartupScript() {
  return `(${watchAppearance.toString()})(${JSON.stringify(appearanceSettings)},${applyAppearance.toString()});`;
}

export function savedAppearance(): Appearance {
  let saved = document.documentElement.dataset.unsavedAppearance ?? null;
  if (saved === null) {
    try {
      saved = localStorage.getItem(appearanceSettings.storageKey);
    } catch {
      return 'system';
    }
  }
  return saved === 'light' || saved === 'dark' ? saved : 'system';
}

const listeners = new Set<() => void>();

export function saveAppearance(appearance: Appearance) {
  const root = document.documentElement;
  try {
    if (appearance === 'system') localStorage.removeItem(appearanceSettings.storageKey);
    else localStorage.setItem(appearanceSettings.storageKey, appearance);
    delete root.dataset.unsavedAppearance;
  } catch {
    // Browsers that block site data throw here, so the choice lasts until the page reloads.
    root.dataset.unsavedAppearance = appearance;
  }
  applyAppearance(appearanceSettings);
  for (const listener of listeners) listener();
}

export function subscribeToAppearance(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === appearanceSettings.storageKey) listener();
  };
  listeners.add(listener);
  addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    removeEventListener('storage', onStorage);
  };
}
