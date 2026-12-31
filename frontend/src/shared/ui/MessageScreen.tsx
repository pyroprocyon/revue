import { Info, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { SETS_PATH } from '../navigation/paths';
import { indigoGlassButton } from './buttonStyles';
import { HomeLink } from './HeaderLinks';
import { LoadingPlaceholder, LoadingStatus } from './LoadingFeedback';
import { MessageCard } from './MessageCard';
import { PageLayout } from './PageLayout';
import { StudyLayout } from './StudyLayout';
import { useFocusOnMount } from './useFocusOnMount';
import { WhenSlow } from './WhenSlow';

type MessageScreenProps = {
  title: string;
  icon?: LucideIcon;
  tone?: 'accent' | 'problem';
  action?: ReactNode;
  children: string;
};

/**
 * A page-level message, such as an error, an unavailable set or the end of the trial. Its
 * heading takes focus when it appears, because it usually replaces the control that had focus.
 */
export function MessageScreen({ title, icon = Info, tone, action, children }: Readonly<MessageScreenProps>) {
  const { ref } = useFocusOnMount<HTMLHeadingElement>();
  return (
    <PageLayout top={<HomeLink />}>
      <MessageCard
        as="section"
        icon={icon}
        tone={tone}
        title={title}
        heading="h1"
        headingRef={ref}
        actions={action}
        className="mt-8 lg:mt-16"
      >
        {children}
      </MessageCard>
    </PageLayout>
  );
}

export function SessionCheckScreen() {
  return (
    <PageLayout top={<HomeLink />}>
      <WhenSlow>
        <div className="grid pt-3 sm:justify-items-end">
          <Link to={SETS_PATH} className={`${indigoGlassButton} w-full sm:w-auto`}>
            Browse reviewers
          </Link>
          <LoadingStatus className="mt-3">Checking your session…</LoadingStatus>
        </div>
      </WhenSlow>
    </PageLayout>
  );
}

export function SignInLoadingScreen() {
  return (
    <PageLayout top={<HomeLink />}>
      <div className="public-page-form">
        <WhenSlow>
          <LoadingStatus>Loading…</LoadingStatus>
        </WhenSlow>
      </div>
    </PageLayout>
  );
}

export function LoadingScreen({ text, top, trial }: Readonly<{ text: string; top?: ReactNode; trial?: boolean }>) {
  return (
    <StudyLayout top={top ?? <HomeLink />} trial={trial} showsLogo={trial && !top}>
      <div data-trial={trial || undefined} className="review-flow pt-(--review-card-top-gap) pb-4 sm:pb-6">
        <WhenSlow>
          <LoadingPlaceholder kind="study" blue={trial}>
            {text}
          </LoadingPlaceholder>
        </WhenSlow>
      </div>
    </StudyLayout>
  );
}
