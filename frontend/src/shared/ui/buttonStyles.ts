// Shared button looks. `pressable` (index.css) adds the hover, focus and pressed states.
const buttonBase =
  'pressable inline-flex min-h-12 items-center justify-center gap-2 rounded-control px-5 py-2 text-center text-body font-semibold disabled:cursor-not-allowed';

const indigoFill = 'bg-accent text-on-accent disabled:bg-subtle disabled:text-muted';
export const indigoGlassFill = `${indigoFill} glass-accent-control [--glass-accent-color:var(--color-accent)]`;
export const indigoGlassButton = `${buttonBase} ${indigoGlassFill}`;

const reviewerButton = `${buttonBase} text-on-saved-set disabled:bg-subtle disabled:text-muted`;
export const blueAccentButton = `${reviewerButton} glass-accent-control bg-saved-set`;
export const topicAccentButton = `${reviewerButton} glass-accent-control bg-topic [--glass-accent-color:var(--color-topic)]`;

export const neutralGlassSurface = 'neutral-glass-control';
export const secondaryButton = `${buttonBase} ${neutralGlassSurface} text-ink`;

const outlineButton =
  'pressable inline-flex min-h-12 max-w-full items-center justify-center gap-2 rounded-control border px-4 py-2 text-center text-label wrap-anywhere';
const flatOutlineButton = `${outlineButton} ${neutralGlassSurface} shadow-none`;

export const neutralOutlineButton = `${flatOutlineButton} border-line font-semibold text-ink`;

export const destructiveOutlineButton = `${flatOutlineButton} border-destructive-edge font-bold text-destructive`;

const glassOutlineSurface = `${neutralGlassSurface} glass-outline-control`;
const tintedGlassOutlineSurface = `${glassOutlineSurface} [--neutral-glass-strength:7%]`;

export const neutralGlassOutlineButton = `${outlineButton} ${glassOutlineSurface} font-semibold text-ink`;
export const destructiveGlassOutlineButton = `${outlineButton} ${tintedGlassOutlineSurface} [--glass-edge-color:var(--color-destructive-edge)] [--neutral-glass-color:var(--color-destructive)] font-bold text-destructive`;
export const blueGlassOutlineButton = `${outlineButton} ${tintedGlassOutlineSurface} [--glass-edge-color:var(--color-saved-set)] [--neutral-glass-color:var(--color-saved-set)] font-semibold text-saved-set`;
export const indigoGlassOutlineSurface = `${tintedGlassOutlineSurface} [--glass-edge-color:var(--color-accent)] [--neutral-glass-color:var(--color-accent-strong)] text-accent-strong`;

export const inlineConfirmationButton = 'min-w-0 flex-[1_1_7rem] max-sm:px-3';

const accountControl =
  'pressable inline-flex min-h-12 min-w-12 items-center justify-center rounded-control py-2 text-center font-semibold';

export const accountLink = `${accountControl} px-3 text-label text-accent`;

// The phone pair shares available width. Desktop buttons fit their labels.
const accountButton = `${accountControl} flex-1 basis-32 border px-2 text-base/5 lg:flex-none lg:px-4`;
export const accountOutlinedButton = `${accountButton} ${neutralGlassSurface} border-accent/30 text-accent shadow-none`;
export const accountTonalButton = `${accountButton} tonal-control-gradient border-transparent bg-accent-soft text-accent-strong`;

// A small pill that labels a card, such as "Sample card" or "Shared set". Not a control.
export const chip = 'inline-flex rounded-full bg-accent-soft px-3 py-1 text-label font-semibold text-accent-strong';

export const textLink =
  'rounded-inset font-semibold text-link underline decoration-1 decoration-link/50 underline-offset-[0.24em] visited:text-link hover:decoration-link focus-visible:decoration-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link';

export const textLinkTarget =
  'inline-grid min-h-12 min-w-12 max-w-full place-items-center px-2 align-middle wrap-anywhere';
