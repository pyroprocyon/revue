import { useLayoutEffect, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router';
import { HELP_PATH, PRIVACY_PATH, SIGN_IN_PATH, TERMS_PATH, TODAY_PATH } from '../../../shared/navigation/paths';
import { routeState } from '../../../shared/navigation/routeState';
import { usePublicSession } from '../../../shared/navigation/publicSession';
import { HomeLink } from '../../../shared/ui/HeaderLinks';
import { NavigationButton, NavigationLink } from '../../../shared/ui/NavigationLink';
import { PageLayout } from '../../../shared/ui/PageLayout';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';

type PolicyPageProps = {
  page: 'privacy' | 'terms';
  children: ReactNode;
};

const policies = {
  privacy: { title: 'Privacy notice', path: PRIVACY_PATH },
  terms: { title: 'Terms', path: TERMS_PATH },
};

function helpHistoryDepth(location: { state: unknown }) {
  const fromHelp = routeState(location).fromHelp;
  return fromHelp === true ? 1 : (fromHelp ?? 0);
}

export function PolicyCrossLink({ to, children }: Readonly<{ to: string; children: ReactNode }>) {
  const steps = helpHistoryDepth(useLocation());
  return (
    <Link
      to={to}
      state={steps ? { fromHelp: steps + 1 } : undefined}
      className="pressable header-link -mx-2 max-w-full"
    >
      <span className="min-w-0 wrap-anywhere">{children}</span>
      <ArrowRight aria-hidden="true" />
    </Link>
  );
}

export function PolicyPageLayout({ page, children }: Readonly<PolicyPageProps>) {
  const session = usePublicSession();
  const location = useLocation();
  const helpDepth = helpHistoryDepth(location);
  // A link to a section scrolls to that section, so only a plain visit moves focus to the title.
  const opensAtSection = location.hash !== '';
  const headingFocus = useFocusOnMount<HTMLHeadingElement>(!opensAtSection);
  useLayoutEffect(() => {
    // The destination can mount after the parent router's scroll effect on a code-split visit.
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [location.hash]);
  const navigate = useNavigate();
  const signedIn = session === 'signed-in';
  const other = policies[page === 'privacy' ? 'terms' : 'privacy'];

  return (
    <PageLayout top={<HomeLink />}>
      <article className="w-full max-w-(--public-reading-width)">
        <header>
          <div className="mb-1 min-h-target">
            {helpDepth > 0 ? (
              <NavigationButton
                back
                className="-ml-2"
                onClick={() => void (location.key === 'default' ? navigate(HELP_PATH) : navigate(-helpDepth))}
              >
                Back to Help
              </NavigationButton>
            ) : (
              session !== 'checking' && (
                <NavigationLink to={signedIn ? TODAY_PATH : SIGN_IN_PATH} back className="-ml-2">
                  {signedIn ? 'Back to Today' : 'Back to sign in'}
                </NavigationLink>
              )
            )}
          </div>
          <h1 {...headingFocus} className="public-page-title wrap-anywhere outline-none">
            {policies[page].title}
          </h1>
        </header>
        <div className="pearl-card mt-(--public-page-gap) rounded-card p-(--public-card-padding) pb-2!">
          <div className="space-y-4 text-body text-muted sm:space-y-6">{children}</div>
          <nav aria-label="Policy navigation" className="mt-3 flex justify-end border-t border-line pt-2">
            <PolicyCrossLink to={other.path}>{other.title}</PolicyCrossLink>
          </nav>
        </div>
      </article>
    </PageLayout>
  );
}

export function PolicySection({ id, title, children }: Readonly<{ id?: string; title: string; children: ReactNode }>) {
  return (
    <section id={id} className="space-y-2 not-first:border-t not-first:border-line not-first:pt-4">
      <h2 className="text-section font-bold tracking-tight text-ink">{title}</h2>
      {children}
    </section>
  );
}
