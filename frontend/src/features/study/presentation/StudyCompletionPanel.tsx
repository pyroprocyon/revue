import type { ReactNode, Ref } from 'react';

type StudyCompletionPanelProps = Readonly<
  {
    className: string;
    summary: ReactNode;
    children?: ReactNode;
    actions?: ReactNode;
  } & ({ as?: 'section'; labelledBy?: string; ref?: Ref<HTMLElement> } | { as: 'div'; labelledBy?: never; ref?: never })
>;

export function StudyCompletionPanel({
  as,
  className,
  summary,
  children,
  actions,
  labelledBy,
  ref,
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
    <section ref={ref} className={className} aria-labelledby={labelledBy}>
      {content}
    </section>
  );
}
