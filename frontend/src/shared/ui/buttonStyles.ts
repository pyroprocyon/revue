// Shared button looks. `pressable` (index.css) adds the hover, focus and pressed states.

// Inter's lowercase letters sit about 1 px below the middle of a centered line (measured December 8, 2026), so pill and segmented labels sit 1 px higher.
export const pillPaddingY = 'pt-[calc(0.5rem-1px)] pb-[calc(0.5rem+1px)]';
export const segmentPaddingY = 'pt-[calc(0.375rem-1px)] pb-[calc(0.375rem+1px)]';
export const compactSegmentPaddingY = 'pt-[calc(0.25rem-1px)] pb-[calc(0.25rem+1px)]';

const buttonBase = `pressable inline-flex min-h-target items-center justify-center gap-2 rounded-full px-5 ${pillPaddingY} text-center text-body font-semibold disabled:cursor-not-allowed`;

const unavailableFill = 'disabled:bg-subtle disabled:text-muted aria-disabled:bg-subtle aria-disabled:text-muted';
const indigoFill = `bg-accent-fill text-on-accent ${unavailableFill}`;
export const indigoGlassFill = `${indigoFill} glass-accent-control [--glass-accent-color:var(--color-accent-fill)]`;
export const accentGlassButton = `${buttonBase} ${indigoGlassFill}`;
export const indigoGlassButton = accentGlassButton;

const reviewerButton = `${buttonBase} text-on-saved-set ${unavailableFill}`;
export const blueAccentButton = `${reviewerButton} glass-accent-control bg-saved-set-fill`;
export const topicAccentButton = `${reviewerButton} glass-accent-control bg-topic-fill [--glass-accent-color:var(--color-topic-fill)]`;

export const neutralGlassSurface = 'neutral-glass-control';
export const secondaryButton = `${buttonBase} ${neutralGlassSurface} text-ink`;
export const iconButtonSize = 'size-target min-w-target shrink-0 p-0!';
export const centeredTextAction =
  'pressable flex min-h-target w-full items-center justify-center rounded-full text-label font-semibold text-accent';

const outlineButton = `pressable inline-flex min-h-target max-w-full items-center justify-center gap-2 rounded-full border px-4 ${pillPaddingY} text-center text-label wrap-anywhere`;
export const glassOutlineSurface = 'glass-outline-control';
export const quietGlassOutline = '[--glass-outline-elevation:0_0_0_transparent]';
const accentOutlineSurface = `${glassOutlineSurface} [--glass-edge-color:var(--color-accent)] [--glass-outline-soft:var(--color-accent-soft)]`;

export const neutralGlassOutlineButton = `${outlineButton} ${glassOutlineSurface} font-semibold text-ink`;
export const destructiveGlassOutlineButton = `${outlineButton} ${glassOutlineSurface} destructive-glass-outline [--glass-edge-color:var(--color-destructive)] [--glass-outline-soft:var(--color-highlight-soft)] font-bold text-destructive`;
export const savedSetGlassOutlineSurface = `${glassOutlineSurface} [--glass-edge-color:var(--color-saved-set)] [--glass-outline-soft:var(--color-saved-set-soft)] text-saved-set`;
export const blueGlassOutlineButton = `${outlineButton} ${savedSetGlassOutlineSurface} font-semibold`;
export const indigoGlassOutlineSurface = `${accentOutlineSurface} text-accent-strong`;

export const neutralOutlineButton = `${neutralGlassOutlineButton} ${quietGlassOutline}`;
export const destructiveOutlineButton = `${destructiveGlassOutlineButton} ${quietGlassOutline}`;

export const inlineConfirmationButton = 'min-w-0 flex-[1_1_7rem] max-sm:px-3';

export const confirmationChoiceButton = 'min-w-[min(7.5rem,100%)] max-sm:px-3';
export const keepChoiceButton = `${neutralGlassOutlineButton} ${confirmationChoiceButton}`;
export const destructiveChoiceButton = `${destructiveGlassOutlineButton} ${confirmationChoiceButton}`;

const accountControl = `pressable inline-flex min-h-target min-w-target items-center justify-center rounded-full ${pillPaddingY} text-center font-semibold`;

export const accountLink = `${accountControl} px-3 text-label text-accent`;

// The phone pair shares available width. Desktop buttons fit their labels.
const accountButton = `${accountControl} flex-1 basis-32 border px-2 text-base/5 lg:flex-none lg:px-4`;
export const accountOutlinedButton = `${accountButton} ${accentOutlineSurface} ${quietGlassOutline} text-accent`;
export const blueAccountOutlinedButton = `${accountButton} ${savedSetGlassOutlineSurface} ${quietGlassOutline}`;

export const textLink =
  'rounded-inset font-semibold text-link underline decoration-1 decoration-link/50 underline-offset-[0.24em] visited:text-link hover:decoration-link focus-visible:decoration-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link';

export const textLinkTarget =
  'inline-grid min-h-target min-w-target max-w-full place-items-center px-2 align-middle wrap-anywhere';
