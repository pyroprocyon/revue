import { Clock } from 'lucide-react';

export function DeckUndoWindow({ id }: Readonly<{ id: string }>) {
  return (
    <p id={id} className="deck-undo-window">
      <Clock aria-hidden="true" className="size-3.5 shrink-0" />
      Undo is available for one minute.
    </p>
  );
}
