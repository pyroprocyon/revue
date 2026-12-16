import { Ellipsis } from 'lucide-react';
import { IconButton } from '../../../shared/ui/IconButton';

export function CollectionMoreButton({
  title,
  onOpen,
}: Readonly<{
  title: string;
  onOpen: (button: HTMLButtonElement) => void;
}>) {
  return (
    <IconButton
      label={`More actions for ${title}`}
      aria-haspopup="dialog"
      data-deck-more=""
      className="deck-more-actions absolute text-accent-strong"
      onClick={(event) => onOpen(event.currentTarget)}
    >
      <Ellipsis aria-hidden="true" />
    </IconButton>
  );
}
