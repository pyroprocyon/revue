import { ArrowRight } from 'lucide-react';
import type { Ref } from 'react';
import { Link } from 'react-router';
import { useOpening } from './earlyTap';
import { indigoGlassButton } from '../../../shared/ui/buttonStyles';

export const upNextLabel = 'Up next';

export function StudyTopicTitle({
  as: Heading = 'h3',
  id,
  title,
  className = '',
}: Readonly<{ as?: 'h2' | 'h3'; id?: string; title?: string | null; className?: string }>) {
  return (
    <Heading id={id} className={`text-section font-bold tracking-tight wrap-anywhere ${className}`}>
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
  adaptiveArrow = false,
}: Readonly<{
  to: string;
  descriptionId: string;
  action: string;
  linkRef?: Ref<HTMLAnchorElement>;
  className: string;
  adaptiveArrow?: boolean;
}>) {
  const opening = useOpening(to);
  return (
    <Link to={to} ref={linkRef} aria-describedby={descriptionId} className={`${indigoGlassButton} ${className}`}>
      <span className="min-w-0 wrap-anywhere">{opening ? 'Opening…' : action}</span>
      {!opening && (
        <ArrowRight
          aria-hidden="true"
          className={`size-[min(1.25rem,20px)] shrink-0 ${adaptiveArrow ? 'hidden @min-[12rem]:block' : ''}`}
        />
      )}
    </Link>
  );
}
