import { Clock } from 'lucide-react';

export function DeckUndoWindow({ id, many = false }: Readonly<{ id: string; many?: boolean }>) {
  return (
    <p id={id} className="deck-undo-window">
      <Clock aria-hidden="true" className="size-3.5 shrink-0" />
      You can restore {many ? 'these' : 'this'} from Recently deleted for 24 hours.
    </p>
  );
}
