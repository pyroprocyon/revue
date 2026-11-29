import type { ReactNode } from 'react';
import { ArrowRight, ChevronLeft } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router';
import { HELP_PATH, PRIVACY_PATH, SIGN_IN_PATH, TERMS_PATH, TODAY_PATH } from '../../../shared/navigation/paths';
import { routeState } from '../../../shared/navigation/routeState';
import { usePublicSession } from '../../../shared/navigation/publicSession';
import { HomeLink } from '../../../shared/ui/HeaderLinks';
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
  const navigate = useNavigate();
  const signedIn = session === 'signed-in';
  const other = policies[page === 'privacy' ? 'terms' : 'privacy'];
  const backClass = 'pressable header-link -ml-2 max-w-full';

  return (
    <PageLayout
      top={
        <div className="mx-auto">
          <HomeLink />
        </div>
      }
    >
      <article className="mx-auto w-full max-w-[42rem] pt-3 pb-2 sm:pt-6">
        <header>
          <div className="mb-1 min-h-12">
            {helpDepth > 0 ? (
              <button
                type="button"
                className={backClass}
                onClick={() => void (location.key === 'default' ? navigate(HELP_PATH) : navigate(-helpDepth))}
              >
                <ChevronLeft aria-hidden="true" />
                <span className="min-w-0 wrap-anywhere">Back to Help</span>
              </button>
            ) : (
              session !== 'checking' && (
                <Link to={signedIn ? TODAY_PATH : SIGN_IN_PATH} className={backClass}>
                  <ChevronLeft aria-hidden="true" />
                  <span className="min-w-0 wrap-anywhere">{signedIn ? 'Back to Today' : 'Back to sign in'}</span>
                </Link>
              )
            )}
          </div>
          <h1
            {...headingFocus}
            className="text-title font-extrabold tracking-tight wrap-anywhere outline-none sm:text-4xl"
          >
            {policies[page].title}
          </h1>
        </header>
        <div className="mt-4 space-y-4 text-body text-muted sm:mt-6 sm:space-y-6">{children}</div>
        <nav aria-label="Policy navigation" className="mt-3 flex justify-end border-t border-line">
          <PolicyCrossLink to={other.path}>{other.title}</PolicyCrossLink>
        </nav>
      </article>
    </PageLayout>
  );
}

export function PolicySection({ id, title, children }: Readonly<{ id?: string; title: string; children: ReactNode }>) {
  return (
    <section id={id} className="space-y-1.5">
      <h2 className="text-body font-bold tracking-tight text-ink">{title}</h2>
      {children}
    </section>
  );
}
