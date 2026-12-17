import { useRef, type RefObject } from 'react';
import { SearchField } from '../../../shared/ui/SearchField';
import { useNavigationRail } from '../../../shared/ui/useNavigationRail';

type CollectionSearchProps = {
  label: string;
  placeholder?: string;
  clearLabel: string;
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  inputRef?: RefObject<HTMLInputElement | null>;
};

export function CollectionSearch({
  label,
  placeholder: ownPlaceholder,
  clearLabel,
  value,
  onChange,
  onClear,
  inputRef,
}: Readonly<CollectionSearchProps>) {
  const hasRail = useNavigationRail();
  const placeholder = ownPlaceholder ?? (hasRail ? label : 'Search');
  const ownInput = useRef<HTMLInputElement>(null);
  const input = inputRef ?? ownInput;
  return (
    <SearchField
      ref={input}
      label={label}
      placeholder={placeholder}
      clearLabel={clearLabel}
      containerClassName="collection-search mb-3 w-full"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onClear={() => {
        if (onClear) onClear();
        else onChange('');
        input.current?.focus();
      }}
    />
  );
}
