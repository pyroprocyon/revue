// Shared button looks. `pressable` (index.css) adds the hover, focus and pressed states.

// Inter's lowercase letters sit about 1 px below the middle of a centered line (measured December 8, 2026), so pill and segmented labels sit 1 px higher.
export const pillPaddingY = 'pt-[calc(0.5rem-1px)] pb-[calc(0.5rem+1px)]';
export const segmentPaddingY = 'pt-[calc(0.375rem-1px)] pb-[calc(0.375rem+1px)]';

const capsule = `pressable inline-flex min-h-target items-center justify-center rounded-full ${pillPaddingY} text-center`;
const buttonBase = `${capsule} gap-2 px-[min(1.25rem,20px)] text-body font-semibold disabled:cursor-not-allowed`;

export const indigoGlassFill =
  'glass-accent-control bg-accent-fill text-on-accent [--glass-accent-color:var(--color-accent-fill)]';
export const indigoGlassButton = `${buttonBase} ${indigoGlassFill}`;

export const blueAccentButton = `${buttonBase} text-on-saved-set glass-accent-control bg-saved-set-fill`;

export const neutralGlassSurface = 'neutral-glass-control';
export const secondaryButton = `${buttonBase} ${neutralGlassSurface} text-ink`;
export const accentSecondaryButton = `${buttonBase} ${neutralGlassSurface} text-accent`;
export const iconButtonSize = 'size-target min-w-target shrink-0 p-0!';
export const textButton =
  'pressable inline-flex min-h-target shrink-0 items-center justify-center gap-1.5 rounded-full px-2 text-label font-semibold text-accent disabled:text-muted';
export const centeredTextAction =
  'pressable flex min-h-target w-full items-center justify-center rounded-full text-label font-semibold text-accent';

const outlineButton = `${buttonBase} max-w-full border wrap-anywhere`;
export const glassOutlineSurface = 'glass-outline-control';
export const glassIconButton = `${glassOutlineSurface} size-target-fixed shrink-0 border text-accent-strong`;
export const quietGlassOutline = '[--glass-outline-elevation:0_0_0_transparent]';
const accentOutlineSurface = `${glassOutlineSurface} [--glass-edge-color:var(--color-accent)] [--glass-outline-soft:var(--color-accent-soft)]`;

export const neutralGlassOutlineButton = `${outlineButton} ${glassOutlineSurface} text-ink`;
export const destructiveGlassOutlineButton = `${outlineButton} ${glassOutlineSurface} destructive-glass-outline [--glass-edge-color:var(--color-destructive)] [--glass-outline-soft:var(--color-highlight-soft)] text-destructive`;
const savedSetGlassOutlineSurface = `${glassOutlineSurface} [--glass-edge-color:var(--color-saved-set)] [--glass-outline-soft:var(--color-saved-set-soft)] text-saved-set`;
export const blueGlassOutlineButton = `${outlineButton} ${savedSetGlassOutlineSurface}`;
const indigoGlassOutlineSurface = `${accentOutlineSurface} text-accent-strong`;
export const indigoGlassOutlineButton = `${outlineButton} ${indigoGlassOutlineSurface}`;

export const neutralOutlineButton = `${neutralGlassOutlineButton} ${quietGlassOutline}`;
export const destructiveOutlineButton = `${destructiveGlassOutlineButton} ${quietGlassOutline}`;

export const pairedButton = 'min-w-fit flex-[1_1_7rem] px-3!';

export const confirmationChoiceButton = 'min-w-[min(7.5rem,100%)] px-3!';
export const keepChoiceButton = `${neutralGlassOutlineButton} ${confirmationChoiceButton}`;
export const destructiveChoiceButton = `${destructiveGlassOutlineButton} ${confirmationChoiceButton}`;

export const accountLink = `${capsule} min-w-target px-3 text-label font-semibold text-accent`;

// The phone pair shares available width. Desktop buttons fit their labels.
export const accountOutlinedButton = `${buttonBase} min-w-target flex-1 basis-32 border lg:flex-none ${accentOutlineSurface} ${quietGlassOutline} text-accent`;

export const textLink =
  'rounded-inset font-semibold text-link underline decoration-1 decoration-link/50 underline-offset-[0.24em] visited:text-link hover:decoration-link focus-visible:decoration-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link';

export const textLinkTarget =
  'inline-grid min-h-target min-w-target max-w-full place-items-center px-2 align-middle wrap-anywhere';
