import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { pathWithReturnTo, REGISTER_PATH, SETS_PATH, signInPath } from '../../../shared/navigation/paths';
import { indigoGlassButton, secondaryButton, textLink, textLinkTarget } from '../../../shared/ui/buttonStyles';
import { HomeLink } from '../../../shared/ui/HeaderLinks';
import { FieldLayout } from '../../../shared/ui/FieldLayout';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { FormLayout } from '../../../shared/ui/FormLayout';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { InviteCodeError } from '../application/account';
import { useAccountGateway } from './AccountProvider';
import { DeckToSaveNote } from './DeckToSaveNote';
import { SignupPausedPage } from './SignupPausedPage';
import { useSignupPaused } from './useSignupPaused';
import { useSignupReturnPath } from './useSignupReturnPath';

export function JoinPage() {
  const returnTo = useSignupReturnPath();
  const signup = useSignupPaused();
  if (signup.paused) return <SignupPausedPage returnTo={returnTo} />;
  if (!signup.checking) return <InviteForm returnTo={returnTo} />;
  return (
    <WhenSlow>
      <LoadingStatus className="mx-auto mt-8 w-fit">Loading…</LoadingStatus>
    </WhenSlow>
  );
}

function InviteForm({ returnTo }: Readonly<{ returnTo: string | null }>) {
  const gateway = useAccountGateway();
  const navigate = useNavigate();
  const headingFocus = useFocusOnMount<HTMLHeadingElement>();
  const field = useRef<HTMLInputElement>(null);
  const verification = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => () => verification.current?.abort(), []);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (verification.current) return;
    const code = field.current?.value.trim();
    if (!code) {
      setError(new InviteCodeError('Enter your invite code.'));
      return;
    }
    const request = new AbortController();
    verification.current = request;
    setBusy(true);
    setError(null);
    try {
      await gateway.verifyInvite(code, request.signal);
      if (!request.signal.aborted) {
        await navigate(pathWithReturnTo(REGISTER_PATH, returnTo), { replace: true });
      }
    } catch (error_) {
      if (!request.signal.aborted) {
        setError(error_ instanceof Error ? error_ : new Error('Couldn’t check the invite code. Please try again.'));
      }
    } finally {
      verification.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  }

  return (
    <FormLayout top={<HomeLink />}>
      <h1 {...headingFocus} className="public-page-title text-balance outline-none">
        Join Revue
      </h1>
      <p className="mt-3 text-body text-muted">Enter the code you received to create an account.</p>
      <DeckToSaveNote returnTo={returnTo} />
      <form className="mt-5" aria-busy={busy} onSubmit={(event) => void submit(event)}>
        <FieldLayout htmlFor="invite-code" label="Invite code">
          <input
            ref={field}
            className="text-entry-field mt-2 block"
            id="invite-code"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={256}
            readOnly={busy}
            required
            aria-invalid={error instanceof InviteCodeError || undefined}
            aria-describedby={error ? 'invite-error' : undefined}
            onInput={() => setError(null)}
          />
          {error && (
            <ProblemMessage id="invite-error" className="mt-3">
              {error.message}
            </ProblemMessage>
          )}
        </FieldLayout>
        <button className={`${indigoGlassButton} mt-4 w-full`} type="submit" disabled={busy}>
          {busy ? 'Checking…' : 'Continue'}
        </button>
      </form>
      <section className="mt-5 grid gap-2 rounded-control border border-line bg-surface/70 p-compact-gutter">
        <h2 className="text-body font-bold">Practice without an account</h2>
        <p className="text-label text-muted">Try a few cards and see how review works.</p>
        <Link to={SETS_PATH} className={`${secondaryButton} mt-0.5 w-full min-w-0`}>
          Browse reviewers
        </Link>
      </section>
      <div className="mt-2 text-center">
        <Link to={signInPath(returnTo)} className={`${textLink} ${textLinkTarget} text-label`}>
          Sign in
        </Link>
      </div>
    </FormLayout>
  );
}
