import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { InstallRevue, useInstallSetup } from './InstallRevue';

function InstallRow({ inCard = true }: Readonly<{ inCard?: boolean }>) {
  const [open, setOpen] = useState(false);
  const setup = useInstallSetup();
  // Account shows the row in another part of the page at another width, which builds it again as a new key does.
  return (
    <InstallRevue
      key={String(inCard)}
      setup={setup}
      inCard={inCard}
      open={open}
      unavailable={false}
      onOpenChange={setOpen}
    />
  );
}

it('lets a visitor choose their phone and switch between setup instructions', () => {
  render(<InstallRow />);
  fireEvent.click(screen.getByRole('button', { name: 'Install Revue' }));
  const iphone = screen.getByRole('button', { name: 'iPhone' });
  const android = screen.getByRole('button', { name: 'Android' });

  fireEvent.click(iphone);
  expect(iphone.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText('Open as Web App')).toBeTruthy();
  fireEvent.click(android);
  expect(iphone.getAttribute('aria-pressed')).toBe('false');
  expect(android.getAttribute('aria-pressed')).toBe('true');
  expect(screen.queryByText('Open as Web App')).toBeNull();
  expect(screen.getByText('Install and create shortcut')).toBeTruthy();
});

it('keeps the chosen phone and the focus when a new width moves the row', () => {
  const { rerender } = render(<InstallRow />);
  const row = () => screen.getByRole('button', { name: 'Install Revue' });
  fireEvent.click(row());
  const android = screen.getByRole('button', { name: 'Android' });
  fireEvent.click(android);
  android.focus();

  rerender(<InstallRow inCard={false} />);
  expect(android.isConnected).toBe(false);
  expect(screen.getByRole('button', { name: 'Android' }).getAttribute('aria-pressed')).toBe('true');
  expect(document.activeElement).toBe(row());

  row().blur();
  rerender(<InstallRow />);
  expect(document.activeElement).toBe(document.body);
});

it('takes over the focus that a paused page holds back for a control in the old row', () => {
  const requestFocus = vi.fn();
  const page = (inCard: boolean) => (
    <FocusRequestContext value={requestFocus}>
      <InstallRow inCard={inCard} />
    </FocusRequestContext>
  );
  const { rerender } = render(page(true));
  const row = () => screen.getByRole('button', { name: 'Install Revue' });
  fireEvent.click(row());
  const android = screen.getByRole('button', { name: 'Android' });

  rerender(page(false));
  expect(requestFocus).toHaveBeenCalledWith(row(), android);
  expect(requestFocus).not.toHaveBeenCalledWith(row());
});
