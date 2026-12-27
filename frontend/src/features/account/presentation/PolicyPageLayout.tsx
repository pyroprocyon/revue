import { useLayoutEffect, type ReactNode } from 'react';
import { ArrowRight, FileText, ShieldCheck } from 'lucide-react';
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
  privacy: { title: 'Privacy notice', path: PRIVACY_PATH, Icon: ShieldCheck },
  terms: { title: 'Terms', path: TERMS_PATH, Icon: FileText },
};

function helpHistoryDepth(location: { state: unknown }) {
  const fromHelp = routeState(location).fromHelp;
  return fromHelp === true ? 1 : (fromHelp ?? 0);
}

function useNextPolicyState() {
  const steps = helpHistoryDepth(useLocation());
  return steps ? { fromHelp: steps + 1 } : undefined;
}

export function PolicyCrossLink({
  to,
  className = '',
  children,
}: Readonly<{ to: string; className?: string; children: ReactNode }>) {
  const state = useNextPolicyState();
  return (
    <Link to={to} state={state} className={`pressable header-link -mx-2 max-w-full ${className}`}>
      <span className="min-w-0 wrap-anywhere">{children}</span>
      <ArrowRight aria-hidden="true" />
    </Link>
  );
}

function PolicyList({ page }: Readonly<Pick<PolicyPageProps, 'page'>>) {
  const currentState = useLocation().state as unknown;
  const nextState = useNextPolicyState();
  return (
    <nav
      aria-label="Policy navigation"
      className="pearl-card mt-6 hidden max-w-72 gap-1 rounded-card p-2 inset-radius [--inset-padding:0.5rem] lg:grid xl:max-w-none"
    >
      {Object.values(policies).map(({ title, path, Icon }) => {
        const current = path === policies[page].path;
        return (
          <Link
            key={path}
            to={path}
            replace={current}
            state={current ? currentState : nextState}
            aria-current={current ? 'page' : undefined}
            className="pressable flex min-h-target items-center gap-3 rounded-(--inset-radius) px-3 py-2 text-body font-semibold text-ink [corner-shape:squircle] aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent-strong forced-colors:aria-[current=page]:underline"
          >
            <Icon aria-hidden="true" className="size-6 shrink-0 text-accent" />
            <span className="min-w-0 wrap-anywhere">{title}</span>
          </Link>
        );
      })}
    </nav>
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
      <article className="w-full max-w-(--public-reading-width) lg:grid lg:max-w-none lg:grid-cols-[minmax(14rem,1fr)_minmax(0,var(--public-reading-width))] lg:items-start lg:gap-x-10 xl:grid-cols-[20rem_minmax(0,1fr)] xl:gap-x-16">
        <header className="lg:sticky lg:top-8">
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
          <PolicyList page={page} />
        </header>
        <div className="pearl-card mt-(--public-page-gap) rounded-card p-(--public-card-padding) max-lg:pb-2! lg:mt-0">
          <div className="space-y-4 text-body text-muted sm:space-y-6 lg:space-y-5 lg:text-pretty">{children}</div>
          <nav aria-label="Policy navigation" className="mt-3 flex justify-end border-t border-line pt-2 lg:hidden">
            <PolicyCrossLink to={other.path}>{other.title}</PolicyCrossLink>
          </nav>
        </div>
      </article>
    </PageLayout>
  );
}

export function PolicySection({ id, title, children }: Readonly<{ id?: string; title: string; children: ReactNode }>) {
  return (
    <section id={id} className="space-y-2 not-first:border-t not-first:border-line not-first:pt-4 lg:not-first:pt-5">
      <h2 className="text-section font-bold tracking-tight text-ink">{title}</h2>
      {children}
    </section>
  );
}
