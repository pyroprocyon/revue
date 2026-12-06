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
  equalWidth = false,
  children,
}: Readonly<{ className?: string; equalWidth?: boolean; children: ReactNode }>) {
  const layout = equalWidth ? 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))]' : 'flex flex-wrap';
  return <div className={`confirmation-actions ${layout} gap-2 ${className}`}>{children}</div>;
}
