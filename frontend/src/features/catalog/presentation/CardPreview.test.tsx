import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DeckCard } from '../application/decks';
import { CardPreview } from './CardPreview';

function deckCard(source: string | null): DeckCard {
  return {
    id: 'card-1',
    question: 'Who wrote Noli Me Tangere?',
    answer: 'José Rizal',
    explanation: null,
    memoryHook: null,
    source,
    contentVersion: 1,
  };
}

describe('CardPreview', () => {
  it('links a source that is a web address', () => {
    render(<CardPreview card={deckCard('www.wikipedia.org')} questionId="question" />);

    expect(screen.getByRole('link', { name: /^www\.wikipedia\.org/ }).getAttribute('href')).toBe(
      'https://www.wikipedia.org',
    );
  });

  it('shows a written citation as text', () => {
    render(<CardPreview card={deckCard('Grade 6 Araling Panlipunan book, page 45')} questionId="question" />);

    expect(screen.getByText('Grade 6 Araling Panlipunan book, page 45')).toBeDefined();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
