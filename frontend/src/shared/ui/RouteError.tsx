import { CircleAlert, RefreshCw } from 'lucide-react';
import { Component, type ReactNode } from 'react';
import { Link } from 'react-router';
import { HOME_PATH, TODAY_PATH } from '../navigation/paths';
import { canRecoverFromPagePreloadError, recoverFromPagePreloadError, reloadPage } from '../navigation/pageLoads';
import { indigoGlassButton, secondaryButton } from './buttonStyles';
import { HomeLink } from './HeaderLinks';
import { LoadingStatus } from './LoadingFeedback';
import { PageLayout } from './PageLayout';
import { useFocusOnMount } from './useFocusOnMount';

type BoundaryProps = { resetKey: string; fallback: ReactNode; children: ReactNode };
type BoundaryState = { phase: 'ready' | 'reloading' | 'failed'; resetKey: string };

export class RouteErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { phase: 'ready', resetKey: this.props.resetKey };

  static getDerivedStateFromError(error: Error): Pick<BoundaryState, 'phase'> {
    return { phase: canRecoverFromPagePreloadError(error) ? 'reloading' : 'failed' };
  }

  static getDerivedStateFromProps(props: BoundaryProps, state: BoundaryState): Partial<BoundaryState> | null {
    return props.resetKey === state.resetKey ? null : { phase: 'ready', resetKey: props.resetKey };
  }

  componentDidCatch(error: Error) {
    if (!canRecoverFromPagePreloadError(error)) return;
    this.setState({ phase: 'reloading' }, () => {
      if (!recoverFromPagePreloadError(error)) this.setState({ phase: 'failed' });
    });
  }

  render() {
    if (this.state.phase === 'reloading') return <ReloadingPageStatus />;
    return this.state.phase === 'failed' ? this.props.fallback : this.props.children;
  }
}

export function ReloadingPageStatus() {
  return <LoadingStatus className="mx-auto mt-8 w-fit">Reloading this page…</LoadingStatus>;
}

export function RouteErrorCard({ signedIn }: Readonly<{ signedIn: boolean }>) {
  const headingFocus = useFocusOnMount<HTMLHeadingElement>();
  return (
    <section
      className={`mx-auto mt-8 max-w-[30rem] rounded-card px-compact-gutter py-7 text-center sm:px-10 sm:py-9 lg:mt-16 ${signedIn ? 'bg-surface shadow-card' : 'pearl-card'}`}
    >
      <span className="mx-auto mb-4 grid size-12 place-items-center rounded-control bg-highlight-soft text-highlight-strong">
        <CircleAlert aria-hidden="true" className="size-6" />
      </span>
      <h1 {...headingFocus} className="text-section font-extrabold tracking-tight text-balance outline-none">
        Something went wrong
      </h1>
      <p className="mt-2 text-body text-muted">
        {signedIn ? 'This page stopped working. Cards and progress you saved are safe.' : 'This page stopped working.'}
      </p>
      <div className="mt-6 grid gap-3 sm:flex sm:flex-wrap sm:justify-center">
        <Link to={signedIn ? TODAY_PATH : HOME_PATH} className={`${secondaryButton} border border-line shadow-none`}>
          {signedIn ? 'Go to Today' : 'Go to the home page'}
        </Link>
        <button type="button" className={indigoGlassButton} onClick={reloadPage}>
          <RefreshCw aria-hidden="true" className="size-5 shrink-0" />
          Try again
        </button>
      </div>
    </section>
  );
}

export function RouteErrorPage({ signedIn = false }: Readonly<{ signedIn?: boolean }>) {
  return (
    <PageLayout top={<HomeLink />}>
      <RouteErrorCard signedIn={signedIn} />
    </PageLayout>
  );
}
