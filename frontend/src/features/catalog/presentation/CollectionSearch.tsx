import { useRef, type RefObject } from 'react';
import { SearchField } from '../../../shared/ui/SearchField';

type CollectionSearchProps = {
  label: string;
  placeholder: string;
  clearLabel: string;
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  inputRef?: RefObject<HTMLInputElement | null>;
};

export function CollectionSearch({
  label,
  placeholder,
  clearLabel,
  value,
  onChange,
  onClear,
  inputRef,
}: Readonly<CollectionSearchProps>) {
  const ownInput = useRef<HTMLInputElement>(null);
  const input = inputRef ?? ownInput;
  return (
    <SearchField
      ref={input}
      label={label}
      placeholder={placeholder}
      clearLabel={clearLabel}
      containerClassName="mb-3 w-full"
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
