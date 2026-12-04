import type { ReactNode } from 'react';

type StudyCompletionPanelProps = Readonly<
  {
    className: string;
    summary: ReactNode;
    children?: ReactNode;
    actions?: ReactNode;
  } & ({ as?: 'section'; labelledBy?: string } | { as: 'div'; labelledBy?: never })
>;

export function StudyCompletionPanel({
  as,
  className,
  summary,
  children,
  actions,
  labelledBy,
}: StudyCompletionPanelProps) {
  const content = (
    <>
      {summary}
      {children}
      {actions}
    </>
  );
  if (as === 'div') return <div className={className}>{content}</div>;
  return (
    <section className={className} aria-labelledby={labelledBy}>
      {content}
    </section>
  );
}
