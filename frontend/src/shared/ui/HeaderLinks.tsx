import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { ACCOUNT_PATH, TODAY_PATH, HOME_PATH, PUBLISHED_PATH, SETS_PATH, signInPath } from '../navigation/paths';
import { usePublicSession } from '../navigation/publicSession';
import { useGoBack } from '../navigation/useGoBack';
import { BrandMark } from './BrandMark';
import { NavigationButton } from './NavigationLink';

/** The Revue mark and name link to the home of the current area. */
export function HomeLink({ to, compact = false }: Readonly<{ to?: string; compact?: boolean }>) {
  const session = usePublicSession();
  const destination = session === 'signed-in' ? TODAY_PATH : HOME_PATH;
  return (
    <Link
      to={to ?? destination}
      data-home-link
      className={`pressable -ml-2 inline-flex min-h-target items-center gap-2 rounded-full px-2 text-[1.5rem] font-extrabold tracking-tight ${compact ? 'workspace-home-link' : 'lg:text-[2.1875rem]'}`}
    >
      <BrandMark className={`size-8 ${compact ? '' : 'lg:size-10'}`} />
      <span>Revue</span>
    </Link>
  );
}

export function ReviewerCatalogLink({
  className = 'pressable header-link -mr-2 ml-auto',
  guestLabel = 'All reviewers',
}: Readonly<{ className?: string; guestLabel?: string }>) {
  const session = usePublicSession();
  if (session === 'checking') return null;
  const signedIn = session === 'signed-in';
  return (
    <Link to={signedIn ? PUBLISHED_PATH : SETS_PATH} className={className}>
      {signedIn ? 'Browse' : guestLabel}
    </Link>
  );
}

type BackButtonProps = {
  label: string;
  fallbackPath: string;
  className?: string;
};

export function BackButton({ label, fallbackPath, className = '' }: Readonly<BackButtonProps>) {
  const goBack = useGoBack(fallbackPath);
  return (
    <NavigationButton back onClick={goBack} className={`-ml-2 ${className}`}>
      {label}
    </NavigationButton>
  );
}

export function AccountHeaderLink({
  className = 'pressable header-link -mr-2 ml-auto',
  leading,
}: Readonly<{ className?: string; leading?: ReactNode }>) {
  const location = useLocation();
  const session = usePublicSession();
  if (session === 'checking') return null;
  if (session === 'signed-in')
    return (
      <Link to={ACCOUNT_PATH} className={className}>
        {leading}
        Account
      </Link>
    );
  return (
    <Link to={signInPath(location.pathname)} className={className}>
      {leading}
      Sign in
    </Link>
  );
}
