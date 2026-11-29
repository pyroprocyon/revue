import type { ReactNode, Ref } from 'react';

type PasteDockProps = {
  ref?: Ref<HTMLDivElement>;
  inPane: boolean;
  problem?: ReactNode;
  children: ReactNode;
};

export function PasteDock({ ref, inPane, problem, children }: Readonly<PasteDockProps>) {
  return (
    <div ref={ref} data-in-pane={inPane || undefined} className="paste-dock">
      {problem}
      {children}
    </div>
  );
}
