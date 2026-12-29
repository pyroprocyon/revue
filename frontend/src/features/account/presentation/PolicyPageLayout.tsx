import type { ReactNode } from 'react';
import { ArrowRight, FileText, ShieldCheck } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router';
import { HELP_PATH, PRIVACY_PATH, SIGN_IN_PATH, TERMS_PATH, TODAY_PATH } from '../../../shared/navigation/paths';
import { routeState } from '../../../shared/navigation/routeState';
import { usePublicSession } from '../../../shared/navigation/publicSession';
import { HomeLink } from '../../../shared/ui/HeaderLinks';
import { titleBesideCard } from '../../../shared/ui/LayoutParts';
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

function PolicyCrossLink({ to, children }: Readonly<{ to: string; children: ReactNode }>) {
  const state = useNextPolicyState();
  return (
    <Link to={to} state={state} className="pressable header-link -mx-2 max-w-full">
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
  const headingFocus = useFocusOnMount<HTMLHeadingElement>();
  const navigate = useNavigate();
  const signedIn = session === 'signed-in';
  const other = policies[page === 'privacy' ? 'terms' : 'privacy'];

  return (
    <PageLayout top={<HomeLink />}>
      <article className={titleBesideCard}>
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
          <div className="@container/policy -mt-2 text-label text-pretty text-muted">{children}</div>
          <nav aria-label="Policy navigation" className="mt-3 flex justify-end border-t border-line pt-2 lg:hidden">
            <PolicyCrossLink to={other.path}>{other.title}</PolicyCrossLink>
          </nav>
        </div>
      </article>
    </PageLayout>
  );
}
