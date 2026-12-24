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
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
};

export function MessageCard({
  as: Card = 'div',
  icon,
  tone = 'accent',
  title,
  heading: Heading = 'h2',
  headingRef,
  children,
  actions,
  className = '',
}: Readonly<MessageCardProps>) {
  return (
    <Card
      className={`mx-auto grid w-full max-w-[30rem] justify-items-center rounded-card pearl-card px-5 py-[min(1.75rem,28px)] text-center wrap-anywhere ${className}`}
    >
      <IconTile icon={icon} tone={tone} />
      <div role={tone === 'problem' && !headingRef ? 'alert' : undefined}>
        <Heading
          ref={headingRef}
          tabIndex={headingRef ? -1 : undefined}
          className="text-section font-bold text-balance text-ink outline-none"
        >
          {title}
        </Heading>
        {children && <p className="mt-1 text-body text-balance text-muted">{children}</p>}
      </div>
      {actions && <div className="mt-5 flex max-w-full flex-wrap justify-center gap-3">{actions}</div>}
    </Card>
  );
}
