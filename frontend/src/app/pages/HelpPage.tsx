import './help-directory.css';
import { pageTitle, titleBesideCard } from '../../shared/ui/LayoutParts';
import { useCallback, useRef, type Ref } from 'react';
import { Link, useLocation } from 'react-router';
import { TODAY_PATH, HOME_PATH, HOW_IT_WORKS_PATH, PRIVACY_PATH, TERMS_PATH } from '../../shared/navigation/paths';
import { OPENED_FROM_HELP, routeState } from '../../shared/navigation/routeState';
import { useLikelySignedIn, usePublicSession } from '../../shared/navigation/publicSession';
import { BackButton, HomeLink } from '../../shared/ui/HeaderLinks';
import { PageLayout } from '../../shared/ui/PageLayout';
import { SupportLink } from '../../shared/ui/SupportLink';
import { WorkspaceLayout } from '../../shared/ui/WorkspaceLayout';
import { ArrowUpRight, ChevronRight, FileText, Mail, ShieldCheck, Sparkles } from 'lucide-react';
import { PinnedFill } from '../../shared/ui/PinnedFill';

const helpLink = 'help-directory-row pressable';
const helpIcon = 'icon-tile shrink-0 bg-accent-soft p-2 text-accent @max-[16rem]/help:hidden';
const linkArrow = 'size-4 shrink-0 text-muted';

function useFocusAcrossLayoutSwitch() {
  const focusedControlIndex = useRef(-1);
  return useCallback((section: HTMLElement | null) => {
    if (!section) return;
    const shell = section.closest('[data-help-layout]');
    const controls = [
      shell?.querySelector<HTMLElement>('a[href="#main-content"]'),
      shell?.querySelector<HTMLElement>('[data-home-link]'),
      ...section.querySelectorAll<HTMLElement>('a[href], button, input'),
    ];
    const target = controls[focusedControlIndex.current];
    target?.focus();
    if (!target || document.activeElement !== target) section.querySelector('h1')?.focus();
    return () => {
      const activeControl = document.activeElement;
      focusedControlIndex.current = activeControl instanceof HTMLElement ? controls.indexOf(activeControl) : -1;
    };
  }, []);
}

export function HelpPage() {
  const session = usePublicSession();
  const location = useLocation();
  const openedFromWorkspace = routeState(location).fromWorkspace === true;
  const likelySignedIn = useLikelySignedIn();
  const showWorkspace = likelySignedIn || (session === 'checking' && openedFromWorkspace);
  const preserveFocus = useFocusAcrossLayoutSwitch();
  const content = <HelpContent sectionRef={preserveFocus} signedIn={showWorkspace} />;
  return (
    <div className="contents" data-help-layout>
      {showWorkspace ? (
        <WorkspaceLayout>{content}</WorkspaceLayout>
      ) : (
        <PageLayout top={<HomeLink />}>{content}</PageLayout>
      )}
    </div>
  );
}

function HelpContent({ signedIn, sectionRef }: Readonly<{ signedIn: boolean; sectionRef: Ref<HTMLElement> }>) {
  const title = signedIn ? `${pageTitle} lg:text-title-lg` : 'public-page-title';

  return (
    <section ref={sectionRef} className={signedIn ? 'settings-page workspace-page' : titleBesideCard}>
      <div className={signedIn ? 'workspace-page-header' : undefined}>
        <BackButton
          label="Back"
          fallbackPath={signedIn ? TODAY_PATH : HOME_PATH}
          className={signedIn ? '@min-[40rem]/workspace:-mt-3' : 'lg:mb-1'}
        />
        <div className={signedIn ? 'workspace-titlebar sm:mb-8 sm:flex sm:items-center' : undefined}>
          <h1 tabIndex={-1} className={`${title} outline-none`}>
            Help
          </h1>
        </div>
        {signedIn && <PinnedFill />}
      </div>
      <nav aria-label="Help and policies" className={`@container/help mt-4 ${signedIn ? 'sm:mt-0' : 'lg:mt-0'}`}>
        <div className="help-directory-links rounded-card pearl-card p-2">
          <Link to={HOW_IT_WORKS_PATH} className={helpLink}>
            <Sparkles aria-hidden="true" className={helpIcon} />
            <span className="flex-1">How it works</span>
            <ChevronRight aria-hidden="true" className={linkArrow} />
          </Link>
          <SupportLink className={helpLink}>
            <Mail aria-hidden="true" className={helpIcon} />
            <span className="flex-1">Contact support</span>
            <ArrowUpRight aria-hidden="true" className={linkArrow} />
          </SupportLink>
          <Link to={PRIVACY_PATH} state={OPENED_FROM_HELP} className={helpLink}>
            <ShieldCheck aria-hidden="true" className={helpIcon} />
            <span className="flex-1">Privacy notice</span>
            <ChevronRight aria-hidden="true" className={linkArrow} />
          </Link>
          <Link to={TERMS_PATH} state={OPENED_FROM_HELP} className={helpLink}>
            <FileText aria-hidden="true" className={helpIcon} />
            <span className="flex-1">Terms</span>
            <ChevronRight aria-hidden="true" className={linkArrow} />
          </Link>
        </div>
      </nav>
    </section>
  );
}
