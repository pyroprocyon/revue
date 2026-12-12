import {
  glassOutlineSurface,
  iconButtonSize,
  neutralGlassSurface,
  pillPaddingY,
} from '../../../shared/ui/buttonStyles';

export const cardListTools = 'flex min-w-0 flex-wrap items-start gap-2';
const deckTool = 'pressable rounded-full text-accent';
export const deckToolGlass = `${neutralGlassSurface} ${deckTool}`;
export const cardToolButton = `${glassOutlineSurface} ${deckTool} grid ${iconButtonSize} place-items-center border`;

export function CardSelectButton({
  onSelect,
  compact = false,
  disabled,
}: Readonly<{
  onSelect: (trigger: HTMLButtonElement) => void;
  compact?: boolean;
  disabled?: boolean;
}>) {
  return (
    <button
      type="button"
      aria-label="Select cards"
      aria-haspopup="dialog"
      disabled={disabled}
      onClick={(event) => onSelect(event.currentTarget)}
      className={`${deckToolGlass} min-h-target px-3 ${pillPaddingY} text-label font-semibold disabled:text-muted ${compact ? 'min-w-11 shrink-0' : 'min-w-20'}`}
    >
      Select
    </button>
  );
}
