import { useId, type ReactNode, type Ref } from 'react';
import { FieldHint, FieldLayout } from './FieldLayout';
import { TextareaMirror } from './TextareaMirror';
import { FieldWarning } from './InlineWarning';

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
  inputRef?: Ref<HTMLInputElement>;
  /** An action on the same line as a one-line field. */
  besideInput?: ReactNode;
};

const fieldStyle = 'text-entry-field block py-2 placeholder:text-muted sm:py-3';
const fieldSpacing = 'mt-1 sm:mt-2';
export const textFieldStyle = `${fieldStyle} ${fieldSpacing}`;
export const invalidFieldStyle = 'border-destructive bg-highlight-soft/40';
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
  inputRef,
  besideInput,
}: Readonly<TextFieldProps>) {
  const fieldId = useId();
  const noteId = useId();
  const descriptionId = useId();
  const limitId = useId();
  const errorId = useId();
  const showsErrorAbove = errorPlacement === 'above';
  const topSpacing = error && showsErrorAbove ? 'mt-3' : fieldSpacing;
  const boxStyle = `${fieldStyle} ${error ? invalidFieldStyle : ''}`;
  const controlStyle = `${boxStyle} ${topSpacing}`;
  const nearLimit = value.length >= maxLength * NEAR_LIMIT_SHARE;
  const describedBy = [error && errorId, note && noteId, description && descriptionId, nearLimit && limitId]
    .filter(Boolean)
    .join(' ');
  const errorMessage = error && (
    <FieldWarning id={errorId} className={showsErrorAbove ? 'mt-2' : undefined}>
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
  const input = (
    <input
      {...shared}
      ref={inputRef}
      type="text"
      className={besideInput === undefined ? controlStyle : `${boxStyle} min-w-0 flex-1`}
      onChange={(event) => onChange(event.target.value)}
    />
  );
  const singleLineInput =
    besideInput === undefined ? (
      input
    ) : (
      <div className={`flex items-center ${topSpacing}`}>
        {input}
        {besideInput}
      </div>
    );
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
        singleLineInput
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
