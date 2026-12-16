import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DeckMoreMenu } from './DeckMoreMenu';

function openMenu(onSelectCards = vi.fn()) {
  const settingsButton = { current: null as HTMLButtonElement | null };
  render(
    <DeckMoreMenu
      title="Cell Biology"
      detail="3 cards"
      onFocusPractice={vi.fn()}
      onSelectCards={onSelectCards}
      onOpenSettings={vi.fn()}
      settingsButton={settingsButton}
    />,
  );
  const trigger = screen.getByRole('button', { name: 'More actions' });
  fireEvent.click(trigger);
  return { trigger, settingsButton, sheet: screen.getByRole('dialog', { name: 'Cell Biology' }) };
}

it('names the deck, explains each action and starts card selection from the menu button', () => {
  const onSelectCards = vi.fn();
  const { trigger, sheet } = openMenu(onSelectCards);
  expect(within(sheet).getByText('3 cards')).toBeDefined();
  expect(within(sheet).getByText('Practice only. Your schedule won’t change.')).toBeDefined();
  expect(within(sheet).getByText('Name, reviews and delete')).toBeDefined();

  fireEvent.click(within(sheet).getByRole('button', { name: 'Select cards' }));

  expect(onSelectCards).toHaveBeenCalledExactlyOnceWith(trigger);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('returns focus to the menu button, which is also the settings button, when it closes', async () => {
  const { trigger, settingsButton, sheet } = openMenu();

  fireEvent.click(within(sheet).getByRole('button', { name: 'Close more actions' }));

  expect(screen.queryByRole('dialog')).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(trigger));
  expect(settingsButton.current).toBe(trigger);
});
