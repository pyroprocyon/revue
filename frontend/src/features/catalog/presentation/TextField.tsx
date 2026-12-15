import { useId } from 'react';
import { FieldHint, FieldLayout } from '../../../shared/ui/FieldLayout';
import { TextareaMirror } from '../../../shared/ui/TextareaMirror';
import { FieldWarning } from '../../../shared/ui/InlineWarning';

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
  readOnly?: boolean;
};

const fieldStyle = 'text-entry-field block min-h-target py-2 placeholder:text-muted sm:py-3';
const fieldSpacing = 'mt-1 sm:mt-2';
export const textFieldStyle = `${fieldStyle} ${fieldSpacing} px-3`;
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
  readOnly,
}: Readonly<TextFieldProps>) {
  const fieldId = useId();
  const noteId = useId();
  const descriptionId = useId();
  const limitId = useId();
  const errorId = useId();
  const showsErrorAbove = errorPlacement === 'above';
  const topSpacing = error && showsErrorAbove ? 'mt-field-warning' : fieldSpacing;
  const controlStyle = `${fieldStyle} ${topSpacing} ${growWithText ? 'px-[min(0.75rem,12px)]' : 'px-3'} ${error ? invalidFieldStyle : ''}`;
  const nearLimit = value.length >= maxLength * NEAR_LIMIT_SHARE;
  const describedBy = [error && errorId, note && noteId, description && descriptionId, nearLimit && limitId]
    .filter(Boolean)
    .join(' ');
  const errorMessage = error && (
    <FieldWarning id={errorId} className={showsErrorAbove ? 'mt-1.5' : undefined}>
      {error}
    </FieldWarning>
  );
  const shared = {
    id: fieldId,
    value,
    maxLength,
    required: !optional,
    readOnly,
    placeholder,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy || undefined,
  };
  return (
    <FieldLayout
      htmlFor={fieldId}
      label={label}
      labelLayout="row"
      note={
        note && (
          <FieldHint as="span" id={noteId}>
            {note}
          </FieldHint>
        )
      }
    >
      {showsErrorAbove && errorMessage}
      {rows === undefined ? (
        <input {...shared} type="text" className={controlStyle} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)]">
          {growWithText && (
            <TextareaMirror
              generated
              text={value || placeholder || ''}
              className={`${controlStyle} invisible col-start-1 row-start-1 whitespace-pre-wrap wrap-anywhere after:content-[attr(data-text)]`}
            />
          )}
          <textarea
            {...shared}
            rows={rows}
            className={`${controlStyle} col-start-1 row-start-1 ${growWithText ? 'resize-none overflow-y-hidden' : 'resize-y'}`}
            onChange={(event) => onChange(event.target.value)}
          />
        </div>
      )}
      {!showsErrorAbove && errorMessage}
      {description && (
        <FieldHint id={descriptionId} className="mt-2">
          {description}
        </FieldHint>
      )}
      {nearLimit && (
        <FieldHint id={limitId} className="mt-1">
          {value.length.toLocaleString('en-US')} of {maxLength.toLocaleString('en-US')} characters
          {nearLimitNote && `. ${nearLimitNote}`}
        </FieldHint>
      )}
    </FieldLayout>
  );
}
