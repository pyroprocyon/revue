import { ChevronDown } from 'lucide-react';

export const disclosureTarget = 'min-h-target cursor-pointer';
export const disclosureRow = `flex items-center ${disclosureTarget}`;
export const disclosureWithoutMarker = 'list-none [&::-webkit-details-marker]:hidden';

export function DisclosureChevron({ className = '', group }: Readonly<{ className?: string; group?: 'picker' }>) {
  const rotation = group === 'picker' ? 'group-open/picker:rotate-180' : 'group-open:rotate-180';
  return <ChevronDown aria-hidden="true" className={`size-4 shrink-0 ${rotation} ${className}`} />;
}
