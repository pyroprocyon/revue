import { glassOutlineSurface, iconButtonSize, accentSecondaryButton } from '../../../shared/ui/buttonStyles';

export const cardListQuestion = 'line-clamp-2 text-body font-medium whitespace-pre-line wrap-anywhere';
export const cardListTools = 'flex min-w-0 flex-wrap items-start gap-2';
export const cardToolButton = `${glassOutlineSurface} pressable grid ${iconButtonSize} place-items-center rounded-full border text-accent-strong`;

export function CardSelectButton({
  onSelect,
  disabled,
}: Readonly<{
  onSelect: (trigger: HTMLButtonElement) => void;
  disabled?: boolean;
}>) {
  return (
    <button
      type="button"
      aria-label="Select cards"
      aria-haspopup="dialog"
      disabled={disabled}
      onClick={(event) => onSelect(event.currentTarget)}
      className={`${accentSecondaryButton} shrink-0 px-3!`}
    >
      Select
    </button>
  );
}
