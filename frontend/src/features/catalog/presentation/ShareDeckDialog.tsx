import './share-deck.css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Link2, Link2Off, Share2 } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { setSharePath } from '../../../shared/navigation/paths';
import { TRIAL_CARD_COUNT } from '../../../shared/product/studyRules';
import {
  indigoGlassButton,
  indigoGlassOutlineButton,
  keepChoiceButton,
  pairedButton,
  textLinkTarget,
} from '../../../shared/ui/buttonStyles';
import { DeckActionLoading, DeckActionMenuHeading, DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { SettingGroup, SettingSwitch } from '../../../shared/ui/SettingSwitch';
import { SupportLink } from '../../../shared/ui/SupportLink';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { DeckFailure, type Deck } from '../application/decks';
import { linkPreviewText, type DeckLink } from '../application/sharedDeck';
import { ActionGroup, ActionRow } from './ActionRows';
import { useDeckGateway } from './DeckProvider';
import { DeckWriteProblem } from './DeckWriteProblem';
import { ShareDeckLoading } from './DeferredShareDeck';
import { dayText } from './importExamNote';

type LinkSwitches = Pick<DeckLink, 'on' | 'showsTest'>;

export type ShareDeckDialogProps = Readonly<{
  username: string;
  deck: Pick<Deck, 'id' | 'title' | 'cardCount'>;
  onTurnedOff: () => void;
  onClose: () => void;
}>;

export function ShareDeckDialog(props: ShareDeckDialogProps) {
  const { username, deck, onClose } = props;
  const gateway = useDeckGateway();
  const link = useQuery({
    queryKey: deckKeys.link(username, deck.id),
    queryFn: ({ signal }) => gateway.link(username, deck.id, signal),
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  if (link.data) return <LoadedShareDeck {...props} link={link.data} />;
  if (link.error instanceof DeckFailure && link.error.reason === 'signed-out') {
    return <DeckWriteProblem state={{ status: 'failed', reason: 'signed-out' }} />;
  }
  return <ShareDeckLoading failed={link.isError} onClose={onClose} />;
}

function LoadedShareDeck({
  username,
  deck,
  link,
  onTurnedOff,
  onClose,
}: ShareDeckDialogProps & Readonly<{ link: DeckLink }>) {
  const client = useQueryClient();
  const gateway = useDeckGateway();
  const [turningOff, setTurningOff] = useState(false);
  const showLink = (stored: DeckLink) => client.setQueryData(deckKeys.link(username, deck.id), stored);
  const save = useMutation({ mutationFn: saveLink, networkMode: 'always', onSuccess: showLink });

  async function saveLink(switches: LinkSwitches) {
    try {
      return await gateway.saveLink(username, deck.id, switches);
    } catch (error) {
      if (!isUnknown(error)) throw error;
      // The server may have saved it and lost only the answer, so the deck could already be public.
      const stored = await storedLink();
      showLink(stored);
      if (stored.on !== switches.on || stored.showsTest !== switches.showsTest) throw error;
      return stored;
    }
  }
  async function storedLink() {
    try {
      return await gateway.link(username, deck.id);
    } catch (error) {
      throw isUnknown(error) ? new UnconfirmedLink() : error;
    }
  }

  const problem = save.isError && <LinkProblem error={save.error} link={link} tried={save.variables} />;

  if (save.error instanceof UnconfirmedLink) {
    return (
      <DeckActionLoading
        title="Send to your class"
        message="Revue couldn’t check whether your link is on."
        help="Check your connection, then close and reopen this."
        onClose={onClose}
      />
    );
  }
  if (link.takenDown) return <TakenDownLink onClose={onClose} />;
  if (turningOff) {
    return (
      <TurnOffLink
        key="turn-off"
        deckTitle={deck.title}
        saving={save.isPending}
        problem={problem}
        onKeep={() => {
          save.reset();
          setTurningOff(false);
        }}
        onTurnOff={() => save.mutate({ on: false, showsTest: link.showsTest }, { onSuccess: onTurnedOff })}
      />
    );
  }
  return (
    <SendToClass
      key="send"
      username={username}
      deck={deck}
      link={link}
      saving={save.isPending ? save.variables : null}
      problem={problem}
      onSave={save.mutateAsync}
      onTurnOff={() => {
        save.reset();
        setTurningOff(true);
      }}
      onClose={onClose}
    />
  );
}

class UnconfirmedLink extends Error {}

const isUnknown = (failure: unknown) => !(failure instanceof DeckFailure) || failure.reason === 'unknown';

type SendToClassProps = Pick<ShareDeckDialogProps, 'username' | 'deck' | 'onClose'> &
  Readonly<{
    link: DeckLink;
    saving: LinkSwitches | null;
    problem: ReactNode;
    onSave: (switches: LinkSwitches) => Promise<DeckLink>;
    onTurnOff: () => void;
  }>;

function SendToClass({ username, deck, link, saving, problem, onSave, onTurnOff, onClose }: SendToClassProps) {
  const headingId = useId();
  // The date is sent only after its switch was on screen, so a test added later stays private.
  const [chosenDate, setChosenDate] = useState(link.code === null ? link.nextTest !== null : link.showsTest);
  const showsTest = link.on ? (saving?.showsTest ?? link.showsTest) : chosenDate;
  const { canShare, copied, failed, message, copy, share } = useShareLink(deck.title);
  const CopyIcon = copied ? Check : Link2;
  const busy = saving !== null;
  const problemMessage = useRef<HTMLDivElement>(null);
  const copyMessage = useRef<HTMLOutputElement>(null);
  const hasProblem = Boolean(problem);
  // With large text, a failure would otherwise show below the part of the sheet on screen.
  useEffect(() => {
    if (hasProblem) problemMessage.current?.scrollIntoView?.({ block: 'nearest' });
  }, [hasProblem]);
  useEffect(() => {
    if (failed) copyMessage.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failed]);

  async function turnedOnLink() {
    return linkAddress(link.on ? link : await onSave({ on: true, showsTest }));
  }
  async function turnOnAndShare() {
    const address = await turnedOnLink().catch(() => null);
    if (address) await share(address);
  }
  function changeDate(shown: boolean) {
    if (!link.on) return setChosenDate(shown);
    // The failure shows above the buttons.
    onSave({ on: true, showsTest: shown }).catch(() => undefined);
  }

  return (
    <DeckActionModal headingId={headingId} view="menu" onBack={onClose} onCloseGesture={onClose} saving={busy}>
      <DeckActionMenuHeading
        headingId={headingId}
        title="Send to your class"
        detail={link.on ? 'Your link is on' : 'This is what they’ll see in the chat'}
        closeLabel="Close"
        onClose={onClose}
      />
      <div className="dialog-scroll share-deck-parts">
        <div className="chat-preview" data-small={link.on || undefined}>
          <LinkPreview username={username} deck={deck} />
          {link.on && (
            <p className="flex items-center gap-2 text-label text-muted select-text">
              <Check aria-hidden="true" className="size-5 shrink-0 text-success" />
              <span className="min-w-0 wrap-anywhere">{linkAddress(link).replace(/^https?:\/\//, '')}</span>
            </p>
          )}
        </div>
        {link.nextTest && (
          <SettingGroup>
            <TestDateSwitch test={link.nextTest} on={showsTest} busy={busy} onChange={changeDate} />
          </SettingGroup>
        )}
        {!link.on && (
          <p className="text-label text-pretty wrap-anywhere text-muted">
            By sending it, you confirm you wrote these cards or may share them. Anyone with the link sees your username,{' '}
            {username}.
          </p>
        )}
        {problem && <div ref={problemMessage}>{problem}</div>}
        <div className="flex flex-wrap gap-2" aria-busy={busy}>
          <FocusKeepingButton
            unavailable={busy}
            className={`${canShare ? indigoGlassOutlineButton : indigoGlassButton} ${pairedButton}`}
            onClick={() => void copy(turnedOnLink())}
          >
            <CopyIcon aria-hidden="true" className="size-5 shrink-0" />
            {copied ? 'Link copied' : 'Copy link'}
          </FocusKeepingButton>
          {canShare && (
            <FocusKeepingButton
              unavailable={busy}
              className={`${indigoGlassButton} ${pairedButton}`}
              onClick={() => void turnOnAndShare()}
            >
              <Share2 aria-hidden="true" className="size-5 shrink-0" />
              Share
            </FocusKeepingButton>
          )}
        </div>
        <output ref={copyMessage} className={failed ? 'text-label wrap-anywhere text-muted select-text' : 'sr-only'}>
          {message || (link.on ? 'Your link is on.' : '')}
        </output>
        {link.on && (
          <ActionGroup>
            <ActionRow
              icon={Link2Off}
              label="Turn off link"
              hint="Copies already saved stay with your classmates"
              onClick={onTurnOff}
            />
          </ActionGroup>
        )}
      </div>
    </DeckActionModal>
  );
}

const linkAddress = ({ code }: DeckLink) => new URL(setSharePath(code ?? ''), window.location.origin).href;

/** The chat app draws the real preview from the server's page for this link. */
function LinkPreview({ username, deck }: Pick<ShareDeckDialogProps, 'username' | 'deck'>) {
  return (
    <div className="link-preview">
      <img src="/icons/revue-share-4.jpg" alt="Revue. Try 5 cards. No account needed." width={1200} height={630} />
      <div>
        <p className="link-preview-site text-caption text-muted">{window.location.host}</p>
        <p className="link-preview-title text-label font-semibold wrap-anywhere">{deck.title}</p>
        <p className="mt-1 text-caption wrap-anywhere text-muted">
          {linkPreviewText(deck.cardCount, username, TRIAL_CARD_COUNT)}
        </p>
      </div>
    </div>
  );
}

type TestDateSwitchProps = Readonly<{
  test: NonNullable<DeckLink['nextTest']>;
  on: boolean;
  busy: boolean;
  onChange: (on: boolean) => void;
}>;

function TestDateSwitch({ test, on, busy, onChange }: TestDateSwitchProps) {
  const noun = test.type === 'QUIZ' ? 'quiz' : 'exam';
  const day = dayText(test.date, { weekday: 'short', month: 'short', day: 'numeric' });
  return (
    <SettingSwitch
      label={`Show the ${noun} date`}
      hint={`Next test: ${day}. Its name stays private.`}
      on={on}
      busy={busy}
      onChange={onChange}
    />
  );
}

function LinkProblem({ error, link, tried }: Readonly<{ error: Error; link: DeckLink; tried: LinkSwitches }>) {
  if (error instanceof DeckFailure && !isUnknown(error)) {
    return <DeckWriteProblem state={{ status: 'failed', reason: error.reason }} />;
  }
  return <ProblemMessage>{failedAction(link, tried)} Check your connection and try again.</ProblemMessage>;
}

function failedAction(link: DeckLink, tried: LinkSwitches) {
  if (!tried.on) return 'Couldn’t turn off the link.';
  return link.on ? 'Couldn’t save this change.' : 'Couldn’t turn on the link.';
}

type TurnOffLinkProps = Readonly<{
  deckTitle: string;
  saving: boolean;
  problem: ReactNode;
  onKeep: () => void;
  onTurnOff: () => void;
}>;

function TurnOffLink({ deckTitle, saving, problem, onKeep, onTurnOff }: TurnOffLinkProps) {
  const headingId = useId();
  const textId = useId();
  return (
    <DeckActionModal
      headingId={headingId}
      descriptionId={textId}
      view="menu"
      onBack={onKeep}
      onCloseGesture={onKeep}
      saving={saving}
    >
      <DeckActionMenuHeading
        headingId={headingId}
        title="Turn off link?"
        detail={deckTitle}
        closeLabel="Keep link on"
        onClose={onKeep}
      />
      <p id={textId} className="mt-1 mb-4 text-body text-pretty text-muted">
        Nobody new can open this deck. Copies your classmates saved stay with them. Turn it on again and the same link
        works.
      </p>
      <div className="grid gap-3">
        {problem}
        <div className="flex flex-wrap gap-2" aria-busy={saving}>
          <FocusKeepingButton unavailable={saving} className={`${keepChoiceButton} ${pairedButton}`} onClick={onKeep}>
            Keep
          </FocusKeepingButton>
          <FocusKeepingButton
            unavailable={saving}
            className={`${indigoGlassOutlineButton} ${pairedButton}`}
            onClick={onTurnOff}
          >
            {saving ? 'Turning off…' : 'Turn off'}
          </FocusKeepingButton>
        </div>
      </div>
    </DeckActionModal>
  );
}

function TakenDownLink({ onClose }: Readonly<{ onClose: () => void }>) {
  const headingId = useId();
  return (
    <DeckActionModal headingId={headingId} view="menu" onBack={onClose} onCloseGesture={onClose}>
      <DeckActionMenuHeading
        headingId={headingId}
        title="Send to your class"
        detail="This link is off"
        closeLabel="Close"
        onClose={onClose}
      />
      <p className="mt-1 text-body text-pretty text-muted">
        Revue turned this link off after a report, so it can’t be turned on. The deck is still yours to study.
      </p>
      <p>
        <SupportLink subject="My deck link is off" className={`${textLinkTarget} -ml-2`}>
          Contact support
        </SupportLink>
      </p>
    </DeckActionModal>
  );
}
