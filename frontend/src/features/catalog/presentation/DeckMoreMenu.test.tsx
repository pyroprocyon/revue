import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DeckMoreMenu } from './DeckMoreMenu';

const settings = { id: 'deck-settings', open: false, onToggle: vi.fn() };

it('starts card selection from the menu button so focus can return there', () => {
  const onSelectCards = vi.fn();
  render(<DeckMoreMenu onSelectCards={onSelectCards} settings={settings} />);
  const trigger = screen.getByRole('button', { name: 'More actions' });

  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('button', { name: 'Select cards' }));

  expect(onSelectCards).toHaveBeenCalledExactlyOnceWith(trigger);
});

it('closes on Escape and keeps the settings button reference on the menu button', () => {
  const settingsButton = { current: null as HTMLButtonElement | null };
  render(<DeckMoreMenu onSelectCards={vi.fn()} settings={settings} settingsButton={settingsButton} />);
  const trigger = screen.getByRole('button', { name: 'More actions' });

  fireEvent.click(trigger);
  fireEvent.keyDown(screen.getByRole('button', { name: 'Deck settings' }), { key: 'Escape' });

  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(trigger);
  expect(settingsButton.current).toBe(trigger);
});
