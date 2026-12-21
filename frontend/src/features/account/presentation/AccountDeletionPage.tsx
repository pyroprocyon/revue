import { useQuery } from '@tanstack/react-query';
import { CircleAlert, KeyRound } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { HOME_PATH, SIGN_IN_PATH, TODAY_PATH } from '../../../shared/navigation/paths';
import { routeState } from '../../../shared/navigation/routeState';
import { sessionSnapshot } from '../../../shared/navigation/sessionChanges';
import {
  indigoGlassButton,
  neutralGlassOutlineButton,
  pairedButton,
  secondaryButton,
  textLinkTarget,
} from '../../../shared/ui/buttonStyles';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { HomeLink } from '../../../shared/ui/HeaderLinks';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { LoadProblemCard } from '../../../shared/ui/LoadProblemCard';
import { MessageScreen } from '../../../shared/ui/MessageScreen';
import { PageLayout } from '../../../shared/ui/PageLayout';
import { SupportLink } from '../../../shared/ui/SupportLink';
import { toast } from '../../../shared/ui/toast';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { keepAccount } from '../application/accountDeletion';
import { useAccountGateway } from './AccountProvider';
import { deletionDeadlineText } from './deletionDeadline';
import { DeletionTimeline, recoverySteps, signedOutSteps } from './DeletionTimeline';
import { useOpenWorkspace } from './useOpenWorkspace';

const signInAction = (
  <Link to={SIGN_IN_PATH} replace className={indigoGlassButton}>
    Sign in
  </Link>
);

export function AccountDeletionPage() {
  const { deletionScheduledFor, deletionUnconfirmed, deletionUsername } = routeState(useLocation());
  if (deletionScheduledFor) return <DeletionScheduled purgeAfter={deletionScheduledFor} />;
  if (deletionUnconfirmed) {
    return (
      <MessageScreen icon={KeyRound} title="Sign in to check your account" action={signInAction}>
        The connection dropped before we got an answer. If your deletion went through, you’ll see its date after you
        sign in.
      </MessageScreen>
    );
  }
  return <DeletionRecovery username={deletionUsername} />;
}

function DeletionCard({
  title,
  note,
  children,
  actions,
}: Readonly<{ title: string; note?: ReactNode; children: ReactNode; actions: ReactNode }>) {
  const headingFocus = useFocusOnMount<HTMLHeadingElement>();
  return (
    <PageLayout top={<HomeLink />}>
      <section className="mx-auto mt-8 w-full max-w-[30rem] rounded-card pearl-card p-5 max-[23rem]:mt-2 max-[23rem]:p-4 lg:mt-16">
        <h1
          {...headingFocus}
          className="text-title-sm font-bold tracking-tight text-balance wrap-anywhere outline-none"
        >
          {title}
        </h1>
        {note && <p className="mt-1 text-body text-muted wrap-anywhere">{note}</p>}
        <div className="mt-4">{children}</div>
        <div className="mt-5 flex flex-wrap justify-end gap-2">{actions}</div>
      </section>
    </PageLayout>
  );
}

function DeletionScheduled({ purgeAfter }: Readonly<{ purgeAfter: string }>) {
  return (
    <DeletionCard
      title="Your account will be deleted"
      note="You’re signed out on every device."
      actions={
        <Link to={SIGN_IN_PATH} replace className={secondaryButton}>
          Sign in
        </Link>
      }
    >
      <DeletionTimeline steps={signedOutSteps(deletionDeadlineText(purgeAfter))} />
    </DeletionCard>
  );
}

function DeletionRecovery({ username }: Readonly<{ username: string | undefined }>) {
  const gateway = useAccountGateway();
  const deadline = useQuery({
    queryKey: ['account', 'deletion-deadline'],
    queryFn: ({ signal }) => gateway.deletionDeadline(signal),
    retry: false,
    networkMode: 'always',
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  if (deadline.data === 'passed') return <KeepAccountEnding ending="deadline-passed" />;
  if (deadline.data) return <KeepAccount purgeAfter={deadline.data.purgeAfter} username={username} />;
  if (deadline.data === null) return <Navigate to={SIGN_IN_PATH} replace />;
  return (
    <PageLayout top={<HomeLink />}>
      {deadline.isError ? (
        <LoadProblemCard
          title="Your account couldn’t load"
          className="mt-8 lg:mt-16"
          retrying={deadline.isFetching}
          onRetry={() => void deadline.refetch()}
        />
      ) : (
        <WhenSlow>
          <LoadingStatus>Loading your account…</LoadingStatus>
        </WhenSlow>
      )}
    </PageLayout>
  );
}

type Ending = 'suspended' | 'deadline-passed' | 'recovery-ended' | 'session-changed' | 'maybe-kept';

function KeepAccount({ purgeAfter, username }: Readonly<{ purgeAfter: string; username: string | undefined }>) {
  const gateway = useAccountGateway();
  const navigate = useNavigate();
  const openWorkspace = useOpenWorkspace();
  const [busy, setBusy] = useState<'keep' | 'sign-out' | null>(null);
  const [problem, setProblem] = useState('');
  const [ending, setEnding] = useState<Ending | null>(null);
  const [openedSession] = useState(sessionSnapshot);

  async function keep() {
    // Another tab may have signed in to a different account that is also waiting to be deleted.
    if (sessionSnapshot() !== openedSession) {
      setEnding('session-changed');
      return;
    }
    setBusy('keep');
    setProblem('');
    const result = await keepAccount(gateway, username);
    switch (result.outcome) {
      case 'kept':
        await openWorkspace(result.username, TODAY_PATH);
        toast.show({
          tone: 'success',
          title: 'You kept your account',
          detail: 'Nothing was deleted. Other devices need to sign in again.',
        });
        return;
      case 'unchanged':
        setProblem('We couldn’t reach Revue. Your account is still set to be deleted. Try again.');
        break;
      case 'unconfirmed':
        setProblem('We couldn’t confirm the request. Check your connection and try again.');
        break;
      default:
        setEnding(result.outcome);
    }
    setBusy(null);
  }

  async function signOut() {
    setBusy('sign-out');
    setProblem('');
    try {
      await gateway.signOut();
      await navigate(SIGN_IN_PATH, { replace: true });
    } catch {
      setProblem('We couldn’t confirm sign-out. Try again.');
      setBusy(null);
    }
  }

  if (ending) return <KeepAccountEnding ending={ending} />;
  return (
    <DeletionCard
      title="Keep your account?"
      note={username && <strong className="font-semibold text-ink">{username}</strong>}
      actions={
        <div aria-busy={busy !== null} className="contents">
          <FocusKeepingButton
            className={`${neutralGlassOutlineButton} ${pairedButton}`}
            unavailable={busy !== null}
            onClick={() => void signOut()}
          >
            {busy === 'sign-out' ? 'Signing out…' : 'Sign out'}
          </FocusKeepingButton>
          <FocusKeepingButton
            className={`${indigoGlassButton} ${pairedButton}`}
            unavailable={busy !== null}
            onClick={() => void keep()}
          >
            {/* Both labels share one cell, so the button keeps its width and the pair doesn't rearrange. */}
            <span className="grid *:col-start-1 *:row-start-1">
              <span className={busy === 'keep' ? 'invisible' : undefined}>Keep my account</span>
              {busy === 'keep' && <span>Please wait…</span>}
            </span>
          </FocusKeepingButton>
        </div>
      }
    >
      <DeletionTimeline steps={recoverySteps(deletionDeadlineText(purgeAfter))} />
      {problem && <ProblemMessage className="mt-4">{problem}</ProblemMessage>}
    </DeletionCard>
  );
}

function KeepAccountEnding({ ending }: Readonly<{ ending: Ending }>) {
  switch (ending) {
    case 'recovery-ended':
      return (
        <MessageScreen icon={KeyRound} title="Sign in again to keep your account" action={signInAction}>
          This page was open for more than 10 minutes. Your deadline hasn’t changed.
        </MessageScreen>
      );
    case 'session-changed':
      return (
        <MessageScreen icon={KeyRound} title="Sign in again to keep your account" action={signInAction}>
          Your sign-in changed in another tab, so nothing was changed here.
        </MessageScreen>
      );
    case 'maybe-kept':
      return (
        <MessageScreen icon={KeyRound} title="Sign in to check your account" action={signInAction}>
          The connection dropped before we got an answer. If your account was kept, you’ll go straight to Today.
        </MessageScreen>
      );
    case 'suspended':
      return (
        <MessageScreen
          icon={CircleAlert}
          title="Your account won’t be deleted"
          action={<SupportLink className={textLinkTarget}>Contact support</SupportLink>}
        >
          It’s suspended, so you can’t sign in yet.
        </MessageScreen>
      );
    case 'deadline-passed':
      return (
        <MessageScreen
          icon={CircleAlert}
          tone="problem"
          title="This account can’t be kept"
          action={
            <Link to={HOME_PATH} className={secondaryButton}>
              Back to home
            </Link>
          }
        >
          The 7 days have ended, so your account is being deleted.
        </MessageScreen>
      );
  }
}
