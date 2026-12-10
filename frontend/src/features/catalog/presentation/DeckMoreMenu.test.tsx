import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DeckMoreMenu } from './DeckMoreMenu';

const settings = { id: 'deck-settings', open: false, onToggle: vi.fn() };

it('switches to due cards and returns focus to the menu button', () => {
  const onChange = vi.fn();
  render(<DeckMoreMenu filter={{ dueOnly: false, onChange }} dueCards={4} settings={settings} />);
  const trigger = screen.getByRole('button', { name: 'More actions' });

  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('button', { name: 'Due only 4' }));

  expect(onChange).toHaveBeenCalledExactlyOnceWith(true);
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(trigger);
});

it('names the active due filter on the closed menu button', () => {
  render(<DeckMoreMenu filter={{ dueOnly: true, onChange: vi.fn() }} dueCards={4} settings={settings} />);

  expect(screen.getByRole('button', { name: 'More actions, showing due cards only' }).isConnected).toBe(true);
});

it('starts card selection from the menu button so focus can return there', () => {
  const onSelectCards = vi.fn();
  render(<DeckMoreMenu dueCards={0} onSelectCards={onSelectCards} settings={settings} />);
  const trigger = screen.getByRole('button', { name: 'More actions' });

  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('button', { name: 'Select cards' }));

  expect(onSelectCards).toHaveBeenCalledExactlyOnceWith(trigger);
});

it('closes on Escape and keeps the settings button reference on the menu button', () => {
  const settingsButton = { current: null as HTMLButtonElement | null };
  render(<DeckMoreMenu dueCards={0} onSelectCards={vi.fn()} settings={settings} settingsButton={settingsButton} />);
  const trigger = screen.getByRole('button', { name: 'More actions' });

  fireEvent.click(trigger);
  fireEvent.keyDown(screen.getByRole('button', { name: 'Deck settings' }), { key: 'Escape' });

  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(trigger);
  expect(settingsButton.current).toBe(trigger);
});
