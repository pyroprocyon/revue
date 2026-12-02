import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DeckSearch } from './DeckSearch';

it('keeps new search text typed before the cleared route settles', () => {
  const onClear = vi.fn();
  const onSearch = vi.fn();
  const { rerender } = render(<DeckSearch term="islands" onClear={onClear} onSearch={onSearch} />);
  const input = screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search cards' });

  fireEvent.click(screen.getByRole('button', { name: 'Clear card search' }));
  expect(onClear).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(input);
  fireEvent.change(input, { target: { value: 'monsoon' } });
  rerender(<DeckSearch term="" onClear={onClear} onSearch={onSearch} />);

  expect(input.value).toBe('monsoon');
  fireEvent.submit(screen.getByRole('search', { name: 'Search this deck' }));
  expect(onSearch).toHaveBeenCalledExactlyOnceWith('monsoon');
});
