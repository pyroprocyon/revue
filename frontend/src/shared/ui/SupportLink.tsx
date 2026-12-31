import type { ReactNode } from 'react';
import { textLink } from './buttonStyles';

const SUPPORT_EMAIL = 'revuetayo@gmail.com';

export function SupportLink({
  children = SUPPORT_EMAIL,
  className = '',
  subject,
}: Readonly<{ children?: ReactNode; className?: string; subject?: string }>) {
  const query = subject ? `?subject=${encodeURIComponent(subject)}` : '';
  return (
    <a href={`mailto:${SUPPORT_EMAIL}${query}`} className={`${textLink} wrap-anywhere ${className}`}>
      {children}
    </a>
  );
}
