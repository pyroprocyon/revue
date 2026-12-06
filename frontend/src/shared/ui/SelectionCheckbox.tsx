import { Check } from 'lucide-react';

type SelectionCheckboxProps = {
  id?: string;
  label?: string;
  checked: boolean;
  mixed?: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
};

export function SelectionCheckbox({ id, label, checked, mixed, disabled, onChange }: Readonly<SelectionCheckboxProps>) {
  return (
    <span className="grid size-[min(1.25rem,20px)] shrink-0">
      <input
        id={id}
        aria-label={label}
        type="checkbox"
        className="selection-checkbox-input col-start-1 row-start-1 z-1 m-0 size-full cursor-pointer accent-accent"
        checked={checked}
        disabled={disabled}
        ref={
          mixed === undefined
            ? undefined
            : (input) => {
                if (input) input.indeterminate = mixed;
              }
        }
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      <span aria-hidden="true" className="selection-checkbox-mark col-start-1 row-start-1 hidden">
        {checked && !mixed && <Check strokeWidth={3.3} className="size-[min(1rem,16px)]" />}
      </span>
    </span>
  );
}
