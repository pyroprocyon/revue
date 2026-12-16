import type { LucideIcon } from 'lucide-react';
import type { ReactNode, Ref } from 'react';

type MessageCardProps = {
  as?: 'div' | 'li' | 'section';
  icon: LucideIcon;
  tone?: 'accent' | 'problem';
  title: string;
  heading?: 'h1' | 'h2' | 'p';
  headingRef?: Ref<HTMLHeadingElement>;
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
};

const TILE_TONES = { accent: 'bg-accent-soft text-accent', problem: 'bg-highlight-soft text-destructive' };

export function MessageCard({
  as: Card = 'div',
  icon: Icon,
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
      <span className={`mb-4 rounded-control p-[12px] ${TILE_TONES[tone]}`}>
        <Icon aria-hidden="true" className="size-[min(1.5rem,24px)]" />
      </span>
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
