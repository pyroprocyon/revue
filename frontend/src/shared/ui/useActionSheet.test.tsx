import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { DeckActionModal } from './DeckActionModal';
import { ReadActionButton } from './InlineRetryPanel';
import { savesInside } from './useActionSheet';

it('keeps a dialog open for a running save but not for a read that retries', () => {
  const dialog = render(<ReadActionButton disabled onClick={() => {}} />);
  expect(savesInside(dialog.container)).toBe(false);

  dialog.rerender(<button type="button" aria-busy />);
  expect(savesInside(dialog.container)).toBe(true);
});

function RelabelledSheet({ onRemove }: Readonly<{ onRemove: () => void }>) {
  const [checked, setChecked] = useState(false);
  return (
    <DeckActionModal headingId="heading" view="confirm" onBack={() => {}}>
      <h2 id="heading">Remove reviewer?</h2>
      <button type="button" onClick={checked ? onRemove : () => setChecked(true)}>
        {checked ? 'Remove' : 'Check Library'}
      </button>
    </DeckActionModal>
  );
}

function DeleteSheet({ onDelete }: Readonly<{ onDelete: () => void }>) {
  const [asking, setAsking] = useState(false);
  return (
    <DeckActionModal headingId="heading" view="settings" onBack={() => {}}>
      <h2 id="heading">Deck settings</h2>
      {asking ? (
        <button key="delete" type="button" onClick={onDelete}>
          Delete
        </button>
      ) : (
        <button key="ask" type="button" onClick={() => setAsking(true)}>
          Delete deck
        </button>
      )}
    </DeckActionModal>
  );
}

function press(pointerType: string, detail: number, clientX = 0) {
  const button = screen.getByRole('button');
  fireEvent.pointerDown(button, { pointerType });
  fireEvent(
    button,
    new PointerEvent('click', { bubbles: true, cancelable: true, detail, clientX, pointerType: 'mouse' }),
  );
}

// Playwright's WebKit reports a mouse click with a count of 1 for both halves of a double tap.
it.each([
  { press: 'a double tap', pointerType: 'touch', clicks: [1, 1], deletes: 0 },
  { press: 'a double click', pointerType: 'mouse', clicks: [1, 2], deletes: 0 },
  { press: 'two separate clicks', pointerType: 'mouse', clicks: [1, 1], deletes: 1 },
  { press: 'two presses of Enter', pointerType: 'mouse', clicks: [0, 0], deletes: 1 },
])('$press on a button that its first press replaces deletes $deletes times', ({ pointerType, clicks, deletes }) => {
  const onDelete = vi.fn();
  render(<DeleteSheet onDelete={onDelete} />);
  for (const detail of clicks) press(pointerType, detail);
  expect(onDelete).toHaveBeenCalledTimes(deletes);
});

it('ignores the second half of a double tap when the first half gave the same button a new action', () => {
  const onRemove = vi.fn();
  render(<RelabelledSheet onRemove={onRemove} />);
  // The hook remembers the last tap across sheets, so this one starts away from the taps in the tests above.
  const clientX = 200;
  press('touch', 1, clientX);
  expect(screen.getByRole('button', { name: 'Remove' })).toBeDefined();
  press('touch', 1, clientX);
  expect(onRemove).not.toHaveBeenCalled();
});
