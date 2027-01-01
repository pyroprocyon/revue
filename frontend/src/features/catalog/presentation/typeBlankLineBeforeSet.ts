import type { ClipboardEvent } from 'react';
import { withPastedSetApart } from '../application/pastedBlocks';

/**
 * Types the blank line before the browser pastes a second set, so Undo and Redo keep working. Some phone keyboards paste
 * without this event, so the box also calls `withPastedSetApart` on each change.
 */
export function typeBlankLineBeforeSet({ currentTarget: field, clipboardData }: ClipboardEvent<HTMLTextAreaElement>) {
  const before = field.value;
  if (field.selectionStart !== before.length) return;
  const joined = before + clipboardData.getData('text/plain').replaceAll('\r\n', '\n');
  if (withPastedSetApart(before, joined) === joined) return;
  document.execCommand('insertText', false, '\n\n'); // NOSONAR S1874: no other call keeps Undo working.
}
