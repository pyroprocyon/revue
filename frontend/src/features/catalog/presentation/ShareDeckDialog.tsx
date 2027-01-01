import './share-deck.css';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { Check, CircleAlert, Clock, Link2, Link2Off, Pencil, Share2, UserRound } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { setSharePath } from '../../../shared/navigation/paths';
import { studyDayAt } from '../../../shared/product/studyRules';
import {
  glassIconButton,
  indigoGlassButton,
  indigoGlassOutlineButton,
  keepChoiceButton,
  pairedButton,
  textLinkTarget,
} from '../../../shared/ui/buttonStyles';
import { DeckActionLoading, DeckActionMenuHeading, DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { cardNoun, countText } from '../../../shared/ui/cardCount';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { roundIconButton } from '../../../shared/ui/IconButton';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { SettingGroup, SettingSwitch } from '../../../shared/ui/SettingSwitch';
import { SupportLink } from '../../../shared/ui/SupportLink';
import { TestDateTile } from '../../../shared/ui/TestDateTile';
import { useShareLink } from '../../../shared/ui/useShareLink';
import { DeckFailure, type Deck } from '../application/decks';
import { testDistanceText, type DeckLink, type LinkSign } from '../application/sharedDeck';
import { ActionGroup, ActionRow } from './ActionRows';
import { useDeckGateway } from './DeckProvider';
import { DeckTitleForm } from './DeckTitleForm';
import { DeckWriteProblem } from './DeckWriteProblem';
import { ShareDeckLoading } from './DeferredShareDeck';
import { dayText } from './importExamNote';
import { useDeckWrite, type CardPages } from './useDecks';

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
  const [step, setStep] = useState<'send' | 'turn-off' | 'rename'>('send');
  const { on, blocked, wrongAnswerReports } = link;
  useEffect(() => {
    if (on && wrongAnswerReports > 0) gateway.markWrongAnswersSeen(username, deck.id).catch(() => undefined);
  }, [gateway, username, deck.id, on, wrongAnswerReports]);
  useEffect(() => showLinkSign(client, username, deck.id, { on, blocked }), [client, username, deck.id, on, blocked]);
  const showLink = (stored: DeckLink) => {
    client.setQueryData(deckKeys.link(username, deck.id), stored);
    // Turning the link off closes this sheet, so the effect above would not run again.
    showLinkSign(client, username, deck.id, stored);
  };
  const save = useMutation({ mutationFn: saveLink, networkMode: 'always', onSuccess: showLink });

  async function saveLink(switches: LinkSwitches) {
    try {
      return await gateway.saveLink(username, deck.id, switches);
    } catch (error) {
      if (!isUnknown(error)) {
        if (isBlocked(error)) await gateway.link(username, deck.id).then(showLink, () => undefined);
        throw error;
      }
      // The server may have saved it and lost only the answer, so the deck could already be public.
      const stored = await storedLink();
      showLink(stored);
      if (stored.blocked || stored.on !== switches.on || stored.showsTest !== switches.showsTest) throw error;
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
  if (link.blocked) return <BlockedLink reason={link.blocked} onClose={onClose} />;
  if (step === 'rename') {
    return (
      <RenameDeck
        key="rename"
        username={username}
        deck={deck}
        onDone={async () => {
          // The name is saved even when the link can't be read, so the sheet then loads again.
          await gateway
            .link(username, deck.id)
            .then(showLink, () => client.resetQueries({ queryKey: deckKeys.link(username, deck.id) }));
          setStep('send');
        }}
        onCancel={() => setStep('send')}
      />
    );
  }
  if (step === 'turn-off') {
    return (
      <TurnOffLink
        key="turn-off"
        deckTitle={deck.title}
        saving={save.isPending}
        problem={problem}
        onKeep={() => {
          save.reset();
          setStep('send');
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
        setStep('turn-off');
      }}
      onRename={() => {
        save.reset();
        setStep('rename');
      }}
      onClose={onClose}
    />
  );
}

/** The link itself then says what the owner can do, so the sheet reads it again. */
const isBlocked = (error: unknown) =>
  error instanceof DeckFailure && (error.reason === 'name-not-shareable' || error.reason === 'link-taken-down');

class UnconfirmedLink extends Error {}

type LinkState = Pick<DeckLink, 'on' | 'blocked'>;

/** Keeps the Share button behind the sheet in step with the link. */
function showLinkSign(client: QueryClient, username: string, deckId: string, link: LinkState) {
  const linkSign = signOf(link);
  client.setQueriesData<CardPages>({ queryKey: deckKeys.cardPages(username, deckId) }, (cards) => {
    // The same answer keeps the deck's page from drawing all its cards again while the sheet slides in.
    if (!cards || cards.pages.every((page) => (page.linkSign ?? null) === linkSign)) return cards;
    return { ...cards, pages: cards.pages.map((page) => ({ ...page, linkSign })) };
  });
}

/** The same sign as the server's, once the owner has this sheet open and so has read its news. */
function signOf({ on, blocked }: LinkState): LinkSign {
  if (blocked === 'BEING_CHECKED') return 'NEWS';
  return on ? 'ON' : null;
}

const isUnknown = (failure: unknown) => !(failure instanceof DeckFailure) || failure.reason === 'unknown';

type SendToClassProps = Pick<ShareDeckDialogProps, 'username' | 'deck' | 'onClose'> &
  Readonly<{
    link: DeckLink;
    saving: LinkSwitches | null;
    problem: ReactNode;
    onSave: (switches: LinkSwitches) => Promise<DeckLink>;
    onTurnOff: () => void;
    onRename: () => void;
  }>;

function SendToClass({
  username,
  deck,
  link,
  saving,
  problem,
  onSave,
  onTurnOff,
  onRename,
  onClose,
}: SendToClassProps) {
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
  const copyLabel = copied ? 'Link copied' : 'Copy link';
  const copyLink = () => void copy(turnedOnLink());
  function changeDate(shown: boolean) {
    if (!link.on) return setChosenDate(shown);
    // The failure shows above the buttons.
    onSave({ on: true, showsTest: shown }).catch(() => undefined);
  }

  const blockedWord = link.on ? null : link.blockedWord;
  const cover = (
    <SmallDeckCover username={username} deck={deck} test={showsTest && !blockedWord ? link.nextTest : null} />
  );
  return (
    <DeckActionModal headingId={headingId} view="menu" onBack={onClose} onCloseGesture={onClose} saving={busy}>
      <DeckActionMenuHeading
        headingId={headingId}
        title="Send to your class"
        detail={sheetDetail(link)}
        closeLabel="Close"
        onClose={onClose}
      />
      <div className="dialog-scroll share-deck-parts">
        {link.wrongAnswerReports > 0 && link.on && <WrongAnswers people={link.wrongAnswerReports} />}
        {cover}
        {link.on && <LinkAddress link={link} copied={copied && canShare} />}
        {blockedWord ? (
          <NameNotAllowed word={blockedWord} onRename={onRename} />
        ) : (
          <>
            {link.nextTest && (
              <SettingGroup>
                <TestDateSwitch test={link.nextTest} on={showsTest} busy={busy} onChange={changeDate} />
              </SettingGroup>
            )}
            {!link.on && <SendingConfirms linkIsNew={link.code === null} />}
            {problem && <div ref={problemMessage}>{problem}</div>}
            <div className="flex gap-2" aria-busy={busy}>
              {canShare ? (
                <>
                  <FocusKeepingButton
                    unavailable={busy}
                    aria-label={copyLabel}
                    className={`${roundIconButton} ${glassIconButton}`}
                    onClick={copyLink}
                  >
                    <CopyIcon aria-hidden="true" className="size-5 shrink-0" />
                  </FocusKeepingButton>
                  <FocusKeepingButton
                    unavailable={busy}
                    className={`${indigoGlassButton} ${pairedButton}`}
                    onClick={() => void turnOnAndShare()}
                  >
                    <Share2 aria-hidden="true" className="size-5 shrink-0" />
                    Share
                  </FocusKeepingButton>
                </>
              ) : (
                <FocusKeepingButton
                  unavailable={busy}
                  className={`${indigoGlassButton} ${pairedButton}`}
                  onClick={copyLink}
                >
                  <CopyIcon aria-hidden="true" className="size-5 shrink-0" />
                  {copyLabel}
                </FocusKeepingButton>
              )}
            </div>
            <output
              ref={copyMessage}
              className={failed ? 'text-label wrap-anywhere text-muted select-text' : 'sr-only'}
            >
              {message || (link.on ? 'Your link is on.' : '')}
            </output>
          </>
        )}
        {link.on && (
          <ActionGroup>
            <ActionRow icon={Link2Off} label="Turn off link" onClick={onTurnOff} />
          </ActionGroup>
        )}
      </div>
    </DeckActionModal>
  );
}

/** Says that the link was copied only where the button is too small to say it. */
function LinkAddress({ link, copied }: Readonly<{ link: DeckLink; copied: boolean }>) {
  return (
    <p className="share-deck-address">
      {copied ? (
        <>
          <Check aria-hidden="true" className="size-5 shrink-0 text-success" />
          Link copied
        </>
      ) : (
        <span className="min-w-0 wrap-anywhere select-text">{linkAddress(link).replace(/^https?:\/\//, '')}</span>
      )}
    </p>
  );
}

function SendingConfirms({ linkIsNew }: Readonly<{ linkIsNew: boolean }>) {
  return (
    <p className="text-label text-pretty text-muted">
      {linkIsNew
        ? 'Anyone with the link can open this deck. By sending it, you confirm'
        : 'Sending it turns the same link on again, for anyone who has it. You also confirm'}{' '}
      that the cards are yours to share and don’t insult or expose anyone.
    </p>
  );
}

function sheetDetail({ on, code, blockedWord }: DeckLink) {
  if (on) {
    return (
      <span className="inline-flex items-center gap-2">
        <span aria-hidden="true" className="link-dot" /> Your link is on
      </span>
    );
  }
  if (code !== null) return 'Your link is off';
  return blockedWord ? null : 'This is what they’ll open';
}

const linkAddress = ({ code }: DeckLink) => new URL(setSharePath(code ?? ''), window.location.origin).href;

function Notice({ className = '', children }: Readonly<{ className?: string; children: ReactNode }>) {
  return (
    <div className={`share-deck-notice ${className}`}>
      <CircleAlert aria-hidden="true" className="mt-px size-5 shrink-0 text-accent-strong" />
      <p className="min-w-0 text-pretty wrap-anywhere">{children}</p>
    </div>
  );
}

function WrongAnswers({ people }: Readonly<{ people: number }>) {
  return (
    <Notice className="wrong-answers">
      <b>
        {countText(people)} {people === 1 ? 'person' : 'people'} reported wrong answers.
      </b>{' '}
      Check your cards.
    </Notice>
  );
}

function NameNotAllowed({ word, onRename }: Readonly<{ word: string; onRename: () => void }>) {
  return (
    <>
      <Notice>Shared decks can’t have “{word}” in their name.</Notice>
      <button type="button" className={`${indigoGlassButton} w-full`} onClick={onRename}>
        <Pencil aria-hidden="true" className="size-5 shrink-0" />
        Rename deck
      </button>
    </>
  );
}

type RenameDeckProps = Pick<ShareDeckDialogProps, 'username' | 'deck'> &
  Readonly<{ onDone: () => Promise<void>; onCancel: () => void }>;

function RenameDeck({ username, deck, onDone, onCancel }: RenameDeckProps) {
  const headingId = useId();
  const gateway = useDeckGateway();
  const rename = useDeckWrite({ username });
  const [title, setTitle] = useState(deck.title);
  return (
    <DeckActionModal headingId={headingId} view="menu" onBack={onCancel} saving={rename.saving}>
      <DeckActionMenuHeading headingId={headingId} title="Rename deck" closeLabel="Cancel" onClose={onCancel} />
      <DeckTitleForm
        className="mt-2"
        title={title}
        onTitleChange={setTitle}
        initialTitle={deck.title}
        saveLabel="Save name"
        saving={rename.saving}
        saveDisabled={title.trim() === deck.title}
        problem={<DeckWriteProblem state={rename.state} namingDeck />}
        prepareWrite={gateway.prepareWrite}
        onSave={(newTitle, saved) =>
          void rename.run(
            () => gateway.rename(deck.id, newTitle, deck.title),
            () => {
              saved();
              return onDone();
            },
          )
        }
        onCancel={onCancel}
      />
    </DeckActionModal>
  );
}

type SmallDeckCoverProps = Pick<ShareDeckDialogProps, 'username' | 'deck'> & Readonly<{ test: DeckLink['nextTest'] }>;

/** The first page that a classmate opens, drawn small. */
function SmallDeckCover({ username, deck, test }: SmallDeckCoverProps) {
  return (
    <section aria-label="Preview" className="small-deck-cover revealed-answer-surface">
      <p className="small-deck-cover-tags">
        <span>
          {countText(deck.cardCount)} {cardNoun(deck.cardCount)}
        </span>
        <span>
          <UserRound aria-hidden="true" className="size-4 shrink-0" />
          Student deck
        </span>
      </p>
      <div className="small-deck-cover-name">
        <p>{deck.title}</p>
        <p>From {username}</p>
      </div>
      {test && (
        <div className="small-deck-cover-test">
          <TestDateTile date={test.date} />
          {testDistanceText({ type: test.type, daysLeft: daysUntil(test.date) })}
        </div>
      )}
    </section>
  );
}

const DAY_MS = 86_400_000;
const daysUntil = (day: string) => Math.round((Date.parse(day) - Date.parse(studyDayAt(Date.now()))) / DAY_MS);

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
      hint={`Next ${noun}: ${day}. Its name stays private.`}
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
        The link stops working. Copies your classmates saved stay with them. If you send this deck again, the same link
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

const BLOCKED_LINKS = {
  BEING_CHECKED: {
    icon: Clock,
    detail: 'Your link is off for now',
    title: 'Revue is checking this deck',
    text: 'Several people reported it. If nothing is wrong, sharing comes back by itself.',
    canAsk: false,
  },
  KEPT_OFF: {
    icon: Link2Off,
    title: 'Revue turned this link off',
    text: 'Shared decks can’t insult or expose anyone, be sexual, violent or hateful, spread fake news, or use cards that aren’t yours to share. You can still study this deck.',
    canAsk: true,
  },
  ORIGINAL_KEPT_OFF: {
    icon: Link2Off,
    title: 'This copy can’t be shared',
    text: 'You saved these cards from a deck that Revue turned off. You can still study them.',
    canAsk: true,
  },
  SHARING_ENDED: {
    icon: Link2Off,
    title: 'You can’t share decks any more',
    text: 'Revue turned off the links to two of your decks. You can still study and save decks.',
    canAsk: true,
  },
} as const;

type BlockedLinkProps = Readonly<{ reason: NonNullable<DeckLink['blocked']>; onClose: () => void }>;

function BlockedLink({ reason, onClose }: BlockedLinkProps) {
  const headingId = useId();
  const { icon: Icon, title, text, canAsk, ...more } = BLOCKED_LINKS[reason];
  return (
    <DeckActionModal headingId={headingId} view="menu" onBack={onClose} onCloseGesture={onClose}>
      <DeckActionMenuHeading
        headingId={headingId}
        title={title}
        detail={'detail' in more && more.detail}
        closeLabel="Close"
        onClose={onClose}
      />
      <div className="flex gap-4 px-2 py-3">
        <Icon aria-hidden="true" className="size-6 shrink-0 text-accent-strong" />
        <div className="min-w-0">
          <p className="text-body text-pretty text-muted">{text}</p>
          {canAsk && (
            <SupportLink subject="My deck link is off" className={`${textLinkTarget} -ml-2`}>
              Contact support
            </SupportLink>
          )}
        </div>
      </div>
    </DeckActionModal>
  );
}
