import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { accountGroupGap } from './AccountGroup';

type PreferenceProps = {
  icon: LucideIcon;
  title: string;
  titleId: string;
  note: string;
  noteId: string;
  /** A row in a card, with the choices beside the title. Otherwise the choices stand alone under it. */
  asRow: boolean;
  children: ReactNode;
};

export function Preference({ icon: Icon, title, titleId, note, noteId, asRow, children }: Readonly<PreferenceProps>) {
  const Title = asRow ? 'h3' : 'h2';
  const layout = asRow ? 'preference-row' : accountGroupGap;
  return (
    <section aria-labelledby={titleId} className={`preference ${layout}`}>
      {asRow && <Icon aria-hidden="true" className="size-6 shrink-0 text-accent" />}
      <div className={asRow ? 'min-w-0 flex-1' : 'px-1'}>
        <Title id={titleId} className={asRow ? 'font-semibold' : 'text-body font-bold'}>
          {title}
        </Title>
        <p id={noteId} className="text-label text-pretty text-muted">
          {note}
        </p>
      </div>
      <div className={asRow ? 'w-80 flex-none' : ''}>{children}</div>
    </section>
  );
}
