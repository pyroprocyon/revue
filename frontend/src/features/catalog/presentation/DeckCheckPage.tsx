import './deck-check.css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CircleAlert, Clock, Link2Off } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { indigoGlassOutlineButton, pairedButton } from '../../../shared/ui/buttonStyles';
import { cardNoun, countText } from '../../../shared/ui/cardCount';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { HomeLink } from '../../../shared/ui/HeaderLinks';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { LoadFailed } from '../../../shared/ui/LoadFailed';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { MessageCard } from '../../../shared/ui/MessageCard';
import { PageLayout } from '../../../shared/ui/PageLayout';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';
import { usePageTitle } from '../../../shared/ui/usePageTitle';
import type { CheckedDeck, DeckChecks } from '../application/deckCheck';
import { REPORT_REASONS } from '../application/sharedDeck';

/** The maintainer's page for one shared deck. Opening it changes nothing, and only its buttons decide. */
export function DeckCheckPage({ checks }: Readonly<{ checks: DeckChecks }>) {
  const location = useLocation();
  const navigate = useNavigate();
  const [link, setLink] = useState({ secret: '', timesOpened: 0, inAddress: false });
  const secretInLink = location.hash.slice(1);
  const inAddress = secretInLink !== '';
  // Opening the email's link again in the same tab shows the deck again after a decision.
  if (inAddress !== link.inAddress) {
    setLink({
      secret: secretInLink || link.secret,
      timesOpened: link.timesOpened + Number(inAddress),
      inAddress,
    });
  }
  usePageTitle('Check a shared deck');
  // The secret must not stay in the address bar, the history or a screenshot.
  useEffect(() => {
    if (secretInLink) void navigate(location.pathname, { replace: true });
  }, [secretInLink, location.pathname, navigate]);
  return (
    <PageLayout top={<HomeLink />} fadesIn={false}>
      {link.secret ? (
        <DeckCheck key={link.timesOpened} checks={checks} secret={link.secret} timesOpened={link.timesOpened} />
      ) : (
        <SecretIsGone />
      )}
    </PageLayout>
  );
}

type Decision = { version: string; on: boolean; wasOn: boolean };

type DeckCheckProps = Readonly<{ checks: DeckChecks; secret: string; timesOpened: number }>;

function DeckCheck({ checks, secret, timesOpened }: DeckCheckProps) {
  const client = useQueryClient();
  const queryKey = ['deck-check', secret, timesOpened];
  const deck = useQuery({
    queryKey,
    queryFn: () => checks.read(secret),
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const decision = useMutation({
    mutationFn: async ({ version, on }: Decision) => {
      const answer = await checks.decide(secret, version, on);
      if (answer === 'changed') await deck.refetch();
      else client.setQueryData(queryKey, answer);
      return answer;
    },
    networkMode: 'always',
  });
  if (deck.isPending) return <LoadingStatus>Loading the deck…</LoadingStatus>;
  if (deck.isError) return <LoadFailed onRetry={() => void deck.refetch()} retrying={deck.isFetching} />;
  if (deck.data === null) return <CheckEnded />;
  const { data: shown } = deck;
  const changed = decision.data === 'changed';
  if (decision.isSuccess && !changed) return <Decided deck={shown} wasOn={decision.variables.wasOn} />;
  return (
    <WaitingDeck
      key={shown.version}
      deck={shown}
      changed={changed}
      saving={decision.isPending}
      failed={decision.isError}
      onDecide={(on) => decision.mutate({ version: shown.version, on, wasOn: shown.link === 'ON' })}
    />
  );
}

/** A sender can turn off a link themselves, and then only they can turn it on. */
const LEAVE_ON = { ON: 'Leave it on', OFF: 'Allow sharing', PAUSED: 'Turn it back on', KEPT_OFF: 'Turn it back on' };

type WaitingDeckProps = Readonly<{
  deck: CheckedDeck;
  changed: boolean;
  saving: boolean;
  failed: boolean;
  onDecide: (on: boolean) => void;
}>;

function WaitingDeck({ deck, changed, saving, failed, onDecide }: WaitingDeckProps) {
  const { ref } = useFocusOnMount<HTMLHeadingElement>();
  const reports = REPORT_REASONS.filter(({ reason }) => deck.reports[reason]);
  const isOff = deck.link !== 'ON';
  const offByRevue = deck.link === 'PAUSED' || deck.link === 'KEPT_OFF';
  const notes = notesAbout(deck);
  const cards = deck.cards.map((card, index) => ({ ...card, number: index + 1 }));
  return (
    <>
      <section className="deck-check rounded-card pearl-card">
        <p className="text-label font-semibold text-accent">{statusOf(deck)}</p>
        <h1 ref={ref} tabIndex={-1} className="my-1 text-section font-bold text-balance wrap-anywhere outline-none">
          {deck.title}
        </h1>
        <p className="text-label wrap-anywhere text-muted">
          From {deck.sharer}
          <br />
          {countText(deck.cards.length)} {cardNoun(deck.cards.length)} · {countText(deck.savedBy)} saved{' '}
          {deck.savedBy === 1 ? 'copy' : 'copies'}
        </p>
        {reports.length > 0 && (
          <ul className="deck-check-reports">
            {reports.map(({ reason, label }) => (
              <li key={reason}>
                <b>{deck.reports[reason]}</b> {label}
              </li>
            ))}
          </ul>
        )}
        {(changed || notes.length > 0) && (
          <div className="deck-check-note">
            <CircleAlert aria-hidden="true" className="mt-px size-5 shrink-0 text-accent-strong" />
            <div className="grid min-w-0 gap-2 wrap-anywhere">
              {changed && (
                <p role="alert">
                  <b>The deck changed while you were reading.</b> These are its cards now. Nothing was saved.
                </p>
              )}
              {notes.map((note) => (
                <p key={note}>{note}</p>
              ))}
            </div>
          </div>
        )}
        <ol className="deck-check-cards">
          {cards.map((card) => (
            <li key={card.number}>
              <p className="font-semibold">{card.question}</p>
              <p className="text-label text-muted">{card.answer}</p>
              {card.explanation && <CardDetail name="Explanation">{card.explanation}</CardDetail>}
              {card.memoryHook && <CardDetail name="Memory tip">{card.memoryHook}</CardDetail>}
            </li>
          ))}
        </ol>
      </section>
      <div className="deck-check-actions" aria-busy={saving}>
        {failed && <ProblemMessage>Couldn’t confirm your choice. Check your connection and try again.</ProblemMessage>}
        <div className="flex gap-2">
          {deck.link !== 'KEPT_OFF' && (
            <FocusKeepingButton
              unavailable={saving}
              className={`${indigoGlassOutlineButton} ${pairedButton}`}
              onClick={() => onDecide(false)}
            >
              {isOff ? 'Keep it off' : 'Turn it off'}
            </FocusKeepingButton>
          )}
          {(offByRevue || !deck.leftOn) && (
            <FocusKeepingButton
              unavailable={saving}
              className={`${indigoGlassOutlineButton} ${pairedButton}`}
              onClick={() => onDecide(true)}
            >
              {LEAVE_ON[deck.link]}
            </FocusKeepingButton>
          )}
        </div>
      </div>
    </>
  );
}

function CardDetail({ name, children }: Readonly<{ name: string; children: string }>) {
  return (
    <div className="mt-1 text-label">
      <p className="text-caption font-semibold">{name}</p>
      <p className="text-muted">{children}</p>
    </div>
  );
}

function statusOf({ link, leftOn, reports }: CheckedDeck) {
  if (link === 'KEPT_OFF') return 'Link is off · You kept it off';
  if (link === 'ON' && leftOn) return 'Link is on · You left it on';
  const people = reportersOf(reports);
  const noun = people === 1 ? 'person' : 'people';
  const reported = people === 0 ? 'Nobody' : `${countText(people)} ${noun}`;
  return `Link is ${link === 'ON' ? 'on' : 'off'} · ${reported} reported it`;
}

const reportersOf = (reports: CheckedDeck['reports']) => Object.values(reports).reduce((sum, count) => sum + count, 0);

function notesAbout({ link, sharer, savedBy, reports, source, changedAfterReports, endsSharing }: CheckedDeck) {
  const verb = link === 'ON' ? 'turn' : 'keep';
  const notes: string[] = [];
  if (source) notes.push(`Saved from ${source.sharer}’s deck, whose link is on.`);
  if (changedAfterReports)
    notes.push(`${sharer} changed this deck after the ${reportersOf(reports) === 1 ? 'report' : 'reports'}.`);
  if (link === 'KEPT_OFF') {
    if (savedBy > 0) notes.push('Its copies can’t be shared either.');
    return notes;
  }
  const effects: string[] = [];
  if (savedBy > 0) effects.push('its copies can’t be shared either');
  if (endsSharing) effects.push(`${sharer} can’t share decks any more`);
  if (effects.length > 0) notes.push(`If you ${verb} it off, ${effects.join(', and ')}.`);
  return notes;
}

function Decided({ deck, wasOn }: Readonly<{ deck: CheckedDeck; wasOn: boolean }>) {
  const { ref } = useFocusOnMount<HTMLHeadingElement>();
  if (deck.link === 'KEPT_OFF') {
    return (
      <MessageCard
        as="section"
        icon={Link2Off}
        title={wasOn ? 'The link is off now' : 'The link stays off'}
        heading="h1"
        headingRef={ref}
      >
        {deck.savedBy > 0 && `${copiesText(deck.savedBy)} can’t be shared either. `}
        Students can still study the cards. To undo it, open the email’s link again.
      </MessageCard>
    );
  }
  let title = 'The deck can be shared';
  if (deck.link === 'ON') title = wasOn ? 'The link stays on' : 'The link is on again';
  return (
    <MessageCard as="section" icon={Check} title={title} heading="h1" headingRef={ref}>
      {deck.link === 'OFF'
        ? 'The link is still off, because only its sender can turn it on.'
        : 'More reports can’t turn it off until the deck changes.'}
    </MessageCard>
  );
}

const copiesText = (copies: number) => (copies === 1 ? 'Its copy' : `Its ${countText(copies)} copies`);

/** A reload loses the secret, because the address no longer has it. */
function SecretIsGone() {
  const { ref } = useFocusOnMount<HTMLHeadingElement>();
  return (
    <MessageCard as="section" icon={Clock} title="Open the email’s link again" heading="h1" headingRef={ref}>
      Revue doesn’t keep check links in this browser.
    </MessageCard>
  );
}

function CheckEnded() {
  const { ref } = useFocusOnMount<HTMLHeadingElement>();
  return (
    <MessageCard as="section" icon={Clock} title="This check link no longer works" heading="h1" headingRef={ref}>
      It ended after 14 days, or the deck was deleted. If it still needs a look, the next email has a new link.
    </MessageCard>
  );
}
