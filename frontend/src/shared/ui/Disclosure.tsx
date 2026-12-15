import { ChevronDown } from 'lucide-react';

export const disclosureTarget = 'min-h-target cursor-pointer';
export const disclosureRow = `flex items-center ${disclosureTarget}`;
export const disclosureWithoutMarker = 'list-none [&::-webkit-details-marker]:hidden';

export function DisclosureChevron({ className = '' }: Readonly<{ className?: string }>) {
  return <ChevronDown aria-hidden="true" className={`size-4 shrink-0 group-open:rotate-180 ${className}`} />;
}
