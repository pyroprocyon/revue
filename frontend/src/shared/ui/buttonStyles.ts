// Shared button looks. `pressable` (index.css) adds the hover, focus and pressed states.

// Inter's lowercase letters sit about 1 px below the middle of a centered line (measured December 8, 2026), so pill and segmented labels sit 1 px higher.
export const pillPaddingY = 'pt-[calc(0.5rem-1px)] pb-[calc(0.5rem+1px)]';
export const segmentPaddingY = 'pt-[calc(0.375rem-1px)] pb-[calc(0.375rem+1px)]';

const buttonBase = `pressable inline-flex min-h-target items-center justify-center rounded-full ${pillPaddingY} gap-2 px-[min(1.25rem,20px)] text-center text-body font-semibold disabled:cursor-not-allowed`;

export const indigoGlassFill =
  'glass-accent-control bg-accent-fill text-on-accent [--glass-accent-color:var(--color-accent-fill)]';
export const indigoGlassButton = `${buttonBase} ${indigoGlassFill}`;

export const blueAccentButton = `${buttonBase} text-on-saved-set glass-accent-control bg-saved-set-fill`;

export const neutralGlassSurface = 'neutral-glass-control';
export const secondaryButton = `${buttonBase} ${neutralGlassSurface} text-ink`;
export const accentSecondaryButton = `${buttonBase} ${neutralGlassSurface} text-accent`;
export const iconButtonSize = 'size-target min-w-target shrink-0 p-0!';
export const textButton =
  'pressable inline-flex min-h-target shrink-0 items-center justify-center gap-2 rounded-full px-2 text-label font-semibold text-accent disabled:text-muted';

const outlineButton = `${buttonBase} max-w-full border wrap-anywhere`;
export const glassOutlineSurface = 'glass-outline-control';
export const glassIconButton = `${glassOutlineSurface} size-target-fixed shrink-0 border text-accent-strong`;
export const quietGlassOutline = '[--glass-outline-elevation:0_0_0_transparent]';

export const neutralGlassOutlineButton = `${outlineButton} ${glassOutlineSurface} text-ink`;
// The fainter wash keeps the red label above 4.5:1 while hovered, focused or pressed in light mode.
export const destructiveGlassOutlineButton = `${outlineButton} ${glassOutlineSurface} [--glass-edge-color:var(--color-destructive)] [--glass-outline-soft:var(--color-highlight-soft)] [--glass-outline-strength:20%] text-destructive`;
export const indigoGlassOutlineButton = `${outlineButton} ${glassOutlineSurface} [--glass-edge-color:var(--color-accent)] [--glass-outline-soft:var(--color-accent-soft)] text-accent-strong`;

export const pairedButton = 'min-w-fit flex-[1_1_7rem] px-3!';

export const confirmationChoiceButton = 'min-w-[min(7.5rem,100%)] px-3!';
export const keepChoiceButton = `${neutralGlassOutlineButton} ${confirmationChoiceButton}`;
export const destructiveChoiceButton = `${destructiveGlassOutlineButton} ${confirmationChoiceButton}`;

export const textLink =
  'rounded-inset font-semibold text-link underline decoration-1 decoration-link/50 underline-offset-[0.24em] visited:text-link hover:decoration-link focus-visible:decoration-link [--focus-ring-color:var(--color-link)] focus-visible:focus-ring';

export const textLinkTarget =
  'inline-grid min-h-target min-w-target max-w-full place-items-center px-2 align-middle wrap-anywhere';
