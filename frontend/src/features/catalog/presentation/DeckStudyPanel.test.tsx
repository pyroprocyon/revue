import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import { DeckStudyPanel } from './DeckToolbar';

const deck = { id: '7', title: 'Cell biology', cardCount: 12, archived: false };
const settings = { id: 'deck-settings', open: false, onToggle: vi.fn() };

function renderPanel(props: Partial<ComponentProps<typeof DeckStudyPanel>>) {
  render(
    <MemoryRouter>
      <DeckStudyPanel
        deck={deck}
        progress={{ dueCards: 4, newCards: 0, nextReviewDate: null }}
        settings={settings}
        settingsButton={{ current: null }}
        {...props}
      />
    </MemoryRouter>,
  );
}

it('offers review, adding, pasting and deck settings on a personal deck', () => {
  const onAdd = vi.fn();
  renderPanel({ onAdd });

  expect(screen.getByRole('link', { name: 'Review 4 due' }).getAttribute('href')).toBe('/review/deck-7');
  fireEvent.click(screen.getByRole('button', { name: 'Add card' }));
  expect(onAdd).toHaveBeenCalledOnce();
  expect(screen.getByRole('link', { name: 'Paste cards' }).getAttribute('href')).toBe('/library/decks/7/paste');
  const settingsButton = screen.getByRole('button', { name: 'Deck settings' });
  expect(settingsButton.getAttribute('aria-controls')).toBe('deck-settings');
  expect(settingsButton.getAttribute('aria-expanded')).toBe('false');
});

it('shows one Add card when a caught-up deck has nothing to study', () => {
  renderPanel({ onAdd: vi.fn(), progress: { dueCards: 0, newCards: 0, nextReviewDate: '2026-12-12' } });

  expect(screen.getAllByRole('button', { name: 'Add card' })).toHaveLength(1);
  expect(screen.queryByRole('link', { name: /Review|Start/ })).toBeNull();
});

it('offers About instead of adding cards on a saved reviewer', () => {
  const onToggle = vi.fn();
  renderPanel({
    savedReviewer: true,
    progress: { dueCards: 0, newCards: 5, newCardsLeftToday: 5, nextReviewDate: null },
    settings: { ...settings, label: 'Reviewer settings' },
    about: { id: 'about', open: true, onToggle },
  });

  expect(screen.getByRole('link', { name: 'Start review: Cell biology' })).toBeDefined();
  const about = screen.getByRole('button', { name: 'About this reviewer' });
  expect(about.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(about);
  expect(onToggle).toHaveBeenCalledOnce();
  expect(screen.getByRole('button', { name: 'Reviewer settings' })).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Add card' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Paste cards' })).toBeNull();
});
