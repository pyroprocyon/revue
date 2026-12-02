import { neutralGlassSurface } from '../../../shared/ui/buttonStyles';

export const cardListTools = 'flex min-w-0 flex-wrap items-start gap-2';
export const deckTool = 'pressable rounded-full text-accent';
export const deckToolGlass = `${neutralGlassSurface} ${deckTool}`;

export function CardSelectButton({
  onSelect,
  wide = false,
  disabled,
}: Readonly<{
  onSelect: (trigger: HTMLButtonElement) => void;
  wide?: boolean;
  disabled?: boolean;
}>) {
  return (
    <button
      type="button"
      aria-label="Select cards"
      aria-haspopup="dialog"
      disabled={disabled}
      onClick={(event) => onSelect(event.currentTarget)}
      className={`${deckToolGlass} min-h-12 px-3 text-label font-semibold disabled:text-muted ${wide ? 'shrink-0' : 'min-w-20'}`}
    >
      Select
    </button>
  );
}
