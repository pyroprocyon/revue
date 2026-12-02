import type { ReactNode } from 'react';

type FieldLayoutProps = {
  htmlFor: string;
  label: ReactNode;
  labelLayout?: 'inline' | 'stacked' | 'row';
  note?: ReactNode;
  className?: string;
  children: ReactNode;
};

export function FieldLayout({
  htmlFor,
  label,
  labelLayout = 'inline',
  note,
  className,
  children,
}: Readonly<FieldLayoutProps>) {
  const labelStyle = labelLayout === 'stacked' ? 'mb-2 block text-label font-semibold' : 'text-label font-semibold';
  const fieldLabel = (
    <label htmlFor={htmlFor} className={labelStyle}>
      {label}
    </label>
  );
  return (
    <div className={className}>
      {labelLayout === 'row' ? (
        <div className="flex flex-wrap items-baseline gap-x-2">
          {fieldLabel}
          {note}
        </div>
      ) : (
        fieldLabel
      )}
      {children}
    </div>
  );
}

type FieldHintProps = {
  as?: 'p' | 'span';
  id?: string;
  className?: string;
  children: ReactNode;
};

export function FieldHint({ as: Element = 'p', id, className = '', children }: Readonly<FieldHintProps>) {
  return (
    <Element id={id} className={`text-support text-muted ${className}`}>
      {children}
    </Element>
  );
}
