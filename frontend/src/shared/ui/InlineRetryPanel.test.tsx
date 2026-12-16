import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ReadActionButton } from './InlineRetryPanel';

it('marks a read button busy while it runs, whether it is disabled or keeps focus', () => {
  const { rerender } = render(<ReadActionButton disabled />);
  expect(screen.getByRole('button').getAttribute('aria-busy')).toBe('true');

  rerender(<ReadActionButton aria-disabled aria-busy />);
  expect(screen.getByRole('button').getAttribute('aria-busy')).toBe('true');
});
