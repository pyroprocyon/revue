import { Search, X } from 'lucide-react';
import type { ComponentPropsWithRef } from 'react';
import { iconButtonSize } from './buttonStyles';
import { IconButton, roundIconButton } from './IconButton';

type SearchFieldProps = Omit<ComponentPropsWithRef<'input'>, 'type' | 'className' | 'aria-label'> & {
  label: string;
  clearLabel: string;
  onClear: () => void;
  containerClassName?: string;
};

export function SearchField({
  label,
  clearLabel,
  onClear,
  containerClassName = 'min-w-0 flex-1 basis-full',
  ...input
}: Readonly<SearchFieldProps>) {
  return (
    <div className={`relative ${containerClassName}`}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted"
      />
      <input
        {...input}
        type="search"
        aria-label={label}
        className="block min-h-target w-full min-w-0 rounded-full border border-field-edge bg-field py-2 pr-target pl-10 text-body text-ink placeholder:text-muted placeholder-shown:pr-3 [&::-webkit-search-cancel-button]:hidden"
      />
      {input.value && (
        <IconButton
          label={clearLabel}
          onClick={onClear}
          className={`${roundIconButton} absolute top-0 right-0 ${iconButtonSize} text-muted`}
        >
          <X aria-hidden="true" className="size-5" />
        </IconButton>
      )}
    </div>
  );
}
