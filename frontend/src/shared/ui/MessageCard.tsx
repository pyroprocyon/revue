import type { LucideIcon } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { IconTile, type IconTileTone } from './IconTile';

type MessageCardProps = {
  as?: 'div' | 'li' | 'section';
  icon: LucideIcon;
  tone?: IconTileTone;
  title: string;
  heading?: 'h1' | 'h2' | 'p';
  headingRef?: Ref<HTMLHeadingElement>;
  topic?: string | null;
  children?: ReactNode;
  details?: ReactNode;
  actions?: ReactNode;
  fillsColumn?: boolean;
  className?: string;
};

export function MessageCard({
  as: Card = 'div',
  icon,
  tone = 'accent',
  title,
  heading: Heading = 'h2',
  headingRef,
  topic,
  children,
  details,
  actions,
  fillsColumn = false,
  className = '',
}: Readonly<MessageCardProps>) {
  return (
    <Card
      className={`@container mx-auto w-full ${fillsColumn ? '' : 'max-w-[30rem]'} rounded-card pearl-card px-5 py-[min(1.75rem,28px)] text-center wrap-anywhere short-phone:py-4 ${className}`}
    >
      <IconTile icon={icon} tone={tone} />
      <div role={tone === 'problem' && !headingRef ? 'alert' : undefined}>
        {topic && <p className="mb-1 text-label font-semibold text-accent">{topic}</p>}
        <Heading
          ref={headingRef}
          tabIndex={headingRef ? -1 : undefined}
          className="text-section font-bold text-balance text-ink outline-none"
        >
          {title}
        </Heading>
        {children && <p className="mx-auto mt-1 max-w-[26rem] text-body text-balance text-muted">{children}</p>}
      </div>
      {details}
      {actions && <div className="message-actions mt-5 short-phone:mt-4">{actions}</div>}
    </Card>
  );
}
