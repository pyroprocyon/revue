import type { ReactNode } from 'react';

export function InlineConfirmationHeading({
  as: Heading = 'h3',
  titleId,
  title,
  descriptionId,
  descriptionClassName = 'mt-1 text-support',
  children,
}: Readonly<{
  as?: 'h2' | 'h3';
  titleId: string;
  title: string;
  descriptionId?: string;
  descriptionClassName?: string;
  children: ReactNode;
}>) {
  return (
    <>
      <Heading id={titleId} className="text-label font-bold">
        {title}
      </Heading>
      <p id={descriptionId} className={`${descriptionClassName} text-muted`}>
        {children}
      </p>
    </>
  );
}

export function InlineConfirmationActions({
  className = '',
  endAligned = false,
  children,
}: Readonly<{ className?: string; endAligned?: boolean; children: ReactNode }>) {
  return (
    <div className={`confirmation-actions flex flex-wrap gap-2 ${endAligned ? 'justify-end' : ''} ${className}`}>
      {children}
    </div>
  );
}
