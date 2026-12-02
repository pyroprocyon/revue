import { ArrowRight } from 'lucide-react';
import type { Ref } from 'react';
import { Link } from 'react-router';
import { blueAccentButton, indigoGlassButton } from '../../../shared/ui/buttonStyles';

export const upNextLabel = 'Up next';

export function StudyTopicTitle({
  as: Heading = 'h3',
  id,
  title,
  className = '',
}: Readonly<{ as?: 'h2' | 'h3'; id?: string; title?: string | null; className?: string }>) {
  return (
    <Heading id={id} className={`text-section leading-tight font-bold tracking-tight wrap-anywhere ${className}`}>
      {title}
    </Heading>
  );
}

export function StudyTopicAction({
  to,
  descriptionId,
  action,
  linkRef,
  className,
  continuing = false,
  adaptiveArrow = false,
}: Readonly<{
  to: string;
  descriptionId: string;
  action: string;
  linkRef?: Ref<HTMLAnchorElement>;
  className: string;
  continuing?: boolean;
  adaptiveArrow?: boolean;
}>) {
  return (
    <Link
      to={to}
      ref={linkRef}
      aria-describedby={descriptionId}
      className={`${continuing ? indigoGlassButton : blueAccentButton} ${className}`}
    >
      <span className="min-w-0 wrap-anywhere">{action}</span>
      <ArrowRight
        aria-hidden="true"
        className={`size-5 shrink-0 ${adaptiveArrow ? 'hidden @min-[12rem]:block' : ''}`}
      />
    </Link>
  );
}
