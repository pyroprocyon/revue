import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ComponentPropsWithRef, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import { LIBRARY_PATH } from '../navigation/paths';

const navigationControl = 'pressable header-link max-w-full';

type NavigationContentProps = Readonly<{ back?: boolean; children?: ReactNode }>;

function NavigationContent({ back = false, children }: NavigationContentProps) {
  return (
    <>
      {back && <ChevronLeft aria-hidden="true" />}
      <span className="min-w-0 wrap-anywhere">{children}</span>
      {!back && <ChevronRight aria-hidden="true" />}
    </>
  );
}

export function NavigationLink({ back, className = '', children, ...link }: LinkProps & NavigationContentProps) {
  return (
    <Link {...link} className={`${navigationControl} ${className}`}>
      <NavigationContent back={back}>{children}</NavigationContent>
    </Link>
  );
}

export function NavigationButton({
  back,
  className = '',
  children,
  ...button
}: Omit<ComponentPropsWithRef<'button'>, 'type'> & NavigationContentProps) {
  return (
    <button {...button} type="button" className={`${navigationControl} ${className}`}>
      <NavigationContent back={back}>{children}</NavigationContent>
    </button>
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
