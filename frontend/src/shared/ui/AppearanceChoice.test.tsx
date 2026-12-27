import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appearanceSettings } from './appearance';
import { AppearanceChoice } from './AppearanceChoice';

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {} }));
});

function radioChecked(radio: HTMLElement) {
  return (radio as HTMLInputElement).checked;
}

function renderTwoChoices() {
  return render(
    <>
      <p id="menu-title">Appearance</p>
      <AppearanceChoice labelledBy="menu-title" layout="stacked" />
      <p id="panel-title">Appearance</p>
      <AppearanceChoice labelledBy="panel-title" layout="list" />
    </>,
  );
}

describe('AppearanceChoice', () => {
  it('starts on System and keeps every copy of the choice in step', () => {
    renderTwoChoices();
    const [menu, panel] = screen.getAllByRole('group', { name: 'Appearance' });
    expect(radioChecked(within(menu!).getByRole('radio', { name: 'System' }))).toBe(true);

    fireEvent.click(within(menu!).getByRole('radio', { name: 'Dark' }));
    expect(radioChecked(within(panel!).getByRole('radio', { name: 'Dark' }))).toBe(true);
    expect(localStorage.getItem(appearanceSettings.storageKey)).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');

    fireEvent.click(within(panel!).getByRole('radio', { name: 'System' }));
    expect(radioChecked(within(menu!).getByRole('radio', { name: 'System' }))).toBe(true);
    expect(localStorage.getItem(appearanceSettings.storageKey)).toBeNull();
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('shows a choice saved on this device', () => {
    localStorage.setItem(appearanceSettings.storageKey, 'light');
    render(
      <>
        <p id="title">Appearance</p>
        <AppearanceChoice labelledBy="title" layout="pictures" />
      </>,
    );
    expect(radioChecked(screen.getByRole('radio', { name: 'Light' }))).toBe(true);
  });
});
