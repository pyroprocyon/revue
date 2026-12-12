import { ChevronLeft, ChevronRight } from 'lucide-react';
import { glassOutlineSurface, quietGlassOutline } from './buttonStyles';

type PageControlsProps = {
  label: string;
  className?: string;
  onPrevious?: () => void;
  onNext?: () => void;
};

const pageButton =
  'pressable inline-flex min-h-target min-w-target items-center justify-center gap-1.5 px-2 text-support font-semibold text-accent sm:px-3 disabled:cursor-default disabled:opacity-40';

export function PageControls({ label, className = '', onPrevious, onNext }: Readonly<PageControlsProps>) {
  return (
    <nav
      aria-label={label}
      className={`${glassOutlineSurface} ${quietGlassOutline} inline-flex shrink-0 rounded-full border ${className}`}
    >
      <button type="button" className={`${pageButton} rounded-s-full`} onClick={onPrevious} disabled={!onPrevious}>
        <ChevronLeft aria-hidden="true" className="size-4 shrink-0" />
        <span className="max-sm:sr-only">Previous</span>
      </button>
      <button
        type="button"
        className={`${pageButton} rounded-e-full border-s border-line`}
        onClick={onNext}
        disabled={!onNext}
      >
        <span className="max-sm:sr-only">Next</span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
      </button>
    </nav>
  );
}
