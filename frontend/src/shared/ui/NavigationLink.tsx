import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Link, type LinkProps } from 'react-router';
import { LIBRARY_PATH } from '../navigation/paths';

export function NavigationLink({
  back = false,
  className = '',
  children,
  ...link
}: Readonly<LinkProps & { back?: boolean }>) {
  return (
    <Link {...link} className={`pressable header-link max-w-full ${className}`}>
      {back && <ChevronLeft aria-hidden="true" />}
      <span className="min-w-0 wrap-anywhere">{children}</span>
      {!back && <ChevronRight aria-hidden="true" />}
    </Link>
  );
}

type LibraryBackLinkProps = Omit<LinkProps, 'to' | 'children' | 'aria-label'> & { to?: LinkProps['to'] };

export function LibraryBackLink({
  to = LIBRARY_PATH,
  className = 'workspace-page-back -mt-2 -ml-2 mb-1',
  ...link
}: Readonly<LibraryBackLinkProps>) {
  return (
    <NavigationLink {...link} to={to} back aria-label="Back to Library" className={className}>
      Library
    </NavigationLink>
  );
}
