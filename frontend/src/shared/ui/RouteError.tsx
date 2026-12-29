import { CircleAlert } from 'lucide-react';
import { Component, useEffect, type ReactNode } from 'react';
import { Link, matchPath, useLocation } from 'react-router';
import { countPageCrash } from '../crashes/pageCrashes';
import { HOME_PATH, TODAY_PATH } from '../navigation/paths';
import { canRecoverFromPagePreloadError, recoverFromPagePreloadError, reloadPage } from '../navigation/pageLoads';
import { indigoGlassButton, secondaryButton } from './buttonStyles';
import { HomeLink } from './HeaderLinks';
import { LoadingStatus } from './LoadingFeedback';
import { MessageCard } from './MessageCard';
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
  const { ref } = useFocusOnMount<HTMLHeadingElement>();
  const { pathname } = useLocation();
  useEffect(() => countPageCrash(pathname), [pathname]);
  const wayOut = signedIn ? TODAY_PATH : HOME_PATH;
  return (
    <MessageCard
      as="section"
      icon={CircleAlert}
      tone="problem"
      title="Something went wrong"
      heading="h1"
      headingRef={ref}
      className="route-error-card mt-8 lg:mt-16"
      actions={
        <>
          {/* The boundary keeps this card until the page changes, so a link to the same page has to load it again. */}
          <Link to={wayOut} reloadDocument={matchPath(wayOut, pathname) !== null} className={secondaryButton}>
            {signedIn ? 'Go to Today' : 'Go to the home page'}
          </Link>
          <button type="button" className={indigoGlassButton} onClick={reloadPage}>
            Try again
          </button>
        </>
      }
    >
      {signedIn ? 'This page stopped working. Cards and progress you saved are safe.' : 'This page stopped working.'}
    </MessageCard>
  );
}

export function RouteErrorPage({ signedIn = false }: Readonly<{ signedIn?: boolean }>) {
  return (
    <PageLayout top={<HomeLink />}>
      <RouteErrorCard signedIn={signedIn} />
    </PageLayout>
  );
}
