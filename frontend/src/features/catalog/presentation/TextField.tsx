import { CircleAlert } from 'lucide-react';
import { useId } from 'react';

type TextFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  rows?: number;
  growWithText?: boolean;
  optional?: boolean;
  note?: string;
  description?: string;
  nearLimitNote?: string;
  placeholder?: string;
  error?: string | null;
  errorPlacement?: 'above' | 'below';
};

const fieldStyle =
  'mt-1 block min-h-12 w-full rounded-control border border-field-edge bg-field py-2 text-body text-ink placeholder:text-muted sm:mt-2 sm:py-3';
export const textFieldStyle = `${fieldStyle} px-3`;
const invalidFieldStyle = 'border-missed bg-highlight-soft/40';
const NEAR_LIMIT_SHARE = 0.9;

export function TextField({
  label,
  value,
  onChange,
  maxLength,
  rows,
  growWithText = false,
  optional,
  note,
  description,
  nearLimitNote,
  placeholder,
  error,
  errorPlacement = 'below',
}: Readonly<TextFieldProps>) {
  const fieldId = useId();
  const noteId = useId();
  const descriptionId = useId();
  const limitId = useId();
  const errorId = useId();
  const controlStyle = `${fieldStyle} ${growWithText ? 'px-[min(0.75rem,12px)]' : 'px-3'} ${error ? invalidFieldStyle : ''}`;
  const nearLimit = value.length >= maxLength * NEAR_LIMIT_SHARE;
  const describedBy = [error && errorId, note && noteId, description && descriptionId, nearLimit && limitId]
    .filter(Boolean)
    .join(' ');
  const showsErrorAbove = errorPlacement === 'above';
  const errorMessage = error && (
    <p
      id={errorId}
      className={`mt-1.5 text-support font-semibold text-missed ${showsErrorAbove ? '' : 'flex items-start gap-1.5'}`}
    >
      <CircleAlert
        aria-hidden="true"
        className={`size-4 ${showsErrorAbove ? 'me-1.5 inline-block align-text-bottom' : 'mt-[0.2em] shrink-0'}`}
      />
      {error}
    </p>
  );
  const shared = {
    id: fieldId,
    value,
    maxLength,
    required: !optional,
    placeholder,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy || undefined,
  };
  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <label htmlFor={fieldId} className="text-label font-semibold">
          {label}
        </label>
        {note && (
          <span id={noteId} className="text-support text-muted">
            {note}
          </span>
        )}
      </div>
      {showsErrorAbove && errorMessage}
      {rows === undefined ? (
        <input {...shared} type="text" className={controlStyle} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)]">
          {growWithText && (
            <span
              aria-hidden="true"
              data-text={(value || placeholder || '') + '\u200b'}
              className={`${controlStyle} invisible col-start-1 row-start-1 whitespace-pre-wrap wrap-anywhere after:content-[attr(data-text)]`}
            />
          )}
          <textarea
            {...shared}
            rows={rows}
            className={`${controlStyle} col-start-1 row-start-1 ${growWithText ? 'resize-none' : 'resize-y'}`}
            onChange={(event) => onChange(event.target.value)}
          />
        </div>
      )}
      {!showsErrorAbove && errorMessage}
      {description && (
        <p id={descriptionId} className="mt-2 text-support text-muted">
          {description}
        </p>
      )}
      {nearLimit && (
        <p id={limitId} className="mt-1 text-support text-muted">
          {value.length.toLocaleString('en-US')} of {maxLength.toLocaleString('en-US')} characters
          {nearLimitNote && `. ${nearLimitNote}`}
        </p>
      )}
    </div>
  );
}
