import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ReviewSettings } from './ReviewSettings';

describe('Reviews switch', () => {
  it('shows the requested state while it saves and the saved state after a failed save', () => {
    const onToggle = vi.fn();
    const { rerender } = render(<ReviewSettings collection="deck" paused={false} onToggle={onToggle} />);
    const reviews = screen.getByRole('switch', { name: 'Reviews' });
    expect(reviews.getAttribute('aria-checked')).toBe('true');
    expect(reviews.getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByText('On. This deck’s due cards show up in Today.')).toBeDefined();

    fireEvent.click(reviews);
    expect(onToggle).toHaveBeenCalledTimes(1);
    rerender(<ReviewSettings collection="deck" paused={false} saving onToggle={onToggle} />);
    expect(reviews.getAttribute('aria-checked')).toBe('false');
    expect(reviews.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(reviews);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(<ReviewSettings collection="deck" paused={false} onToggle={onToggle} />);
    expect(reviews.getAttribute('aria-checked')).toBe('true');
  });

  it('keeps the saved state while another change saves after a failed pause', () => {
    const { rerender } = render(<ReviewSettings collection="reviewer" paused={false} onToggle={() => undefined} />);
    const reviews = screen.getByRole('switch', { name: 'Reviews' });
    fireEvent.click(reviews);
    rerender(<ReviewSettings collection="reviewer" paused={false} locked onToggle={() => undefined} />);
    expect(reviews.getAttribute('aria-checked')).toBe('true');
    expect(reviews.getAttribute('aria-disabled')).toBe('true');
  });

  it('describes a paused reviewer', () => {
    render(<ReviewSettings collection="reviewer" paused onToggle={() => undefined} />);
    expect(screen.getByRole('switch', { name: 'Reviews' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText('Paused. Your cards and study progress are kept.')).toBeDefined();
  });
});
