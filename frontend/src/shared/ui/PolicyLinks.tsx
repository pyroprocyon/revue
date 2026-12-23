import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { PRIVACY_PATH, TERMS_PATH } from '../navigation/paths';
import { NewTabNote } from './NewTabNote';
import { SupportLink } from './SupportLink';
import { textLink, textLinkTarget } from './buttonStyles';

type PolicyLinksProps = { newTab?: boolean; showPrivacy?: boolean; showSupport?: boolean };

export function PolicyLinks({ newTab = false, showPrivacy = true, showSupport = true }: Readonly<PolicyLinksProps>) {
  return (
    <nav
      aria-label="Help and policies"
      className="mt-6 flex flex-wrap justify-center gap-x-2 text-label text-muted dark:[--color-link:var(--color-ink)]"
    >
      {showPrivacy && (
        <PolicyLink to={PRIVACY_PATH} newTab={newTab}>
          Privacy
        </PolicyLink>
      )}
      <PolicyLink to={TERMS_PATH} newTab={newTab}>
        Terms
      </PolicyLink>
      {showSupport && <SupportLink className={textLinkTarget}>Support</SupportLink>}
    </nav>
  );
}

function PolicyLink({ to, newTab, children }: Readonly<{ to: string; newTab: boolean; children: ReactNode }>) {
  return (
    <Link
      to={to}
      target={newTab ? '_blank' : undefined}
      rel={newTab ? 'noreferrer' : undefined}
      className={`${textLink} ${textLinkTarget}`}
    >
      {children}
      {newTab && <NewTabNote />}
    </Link>
  );
}
