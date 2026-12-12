import { Ellipsis } from 'lucide-react';
import { iconButtonSize } from '../../../shared/ui/buttonStyles';
import { IconButton, roundIconButton } from '../../../shared/ui/IconButton';

export function CardActionButton({
  question,
  onOpen,
}: Readonly<{
  question: string;
  onOpen: (trigger: HTMLButtonElement) => void;
}>) {
  return (
    <IconButton
      label={`More actions for ${question.trim() || 'card without a question'}`}
      aria-haspopup="dialog"
      onClick={(event) => onOpen(event.currentTarget)}
      className={`card-action-more ${roundIconButton} relative ${iconButtonSize} text-accent-strong`}
    >
      <Ellipsis aria-hidden="true" className="size-4" />
    </IconButton>
  );
}

export const selectCardsButton =
  'pressable min-h-target rounded-full px-2 text-start text-support font-semibold text-accent-strong';
