import { randomUuid } from '../../../shared/randomUuid';
import './paste-cards.css';
import { ChevronRight } from 'lucide-react';
import { useContext, useEffect, useId, useMemo, useRef, useState, type SubmitEvent } from 'react';
import { useLocation, useOutletContext, useParams } from 'react-router';
import { routeState } from '../../../shared/navigation/routeState';
import { noConvertedFields, type ConvertedFields } from '../application/ankiFields';
import { DeckFailure, type Deck } from '../application/decks';
import {
  MAX_CARDS_PER_IMPORT,
  formatPastedCards,
  parsePastedCards,
  withRemovedMediaFrom,
  type PastedCard,
} from '../application/pastedCards';
import { useDeckGateway } from './DeckProvider';
import type { LibraryBrowsing } from './LibraryBrowsingLayout';
import { PasteActions } from './PasteActions';
import { PasteExample, PasteWaitingPane } from './PasteExample';
import { PastePreview, type ImportDestination } from './PastePreview';
import { decksUnavailable } from './decksUnavailable';
import { textFieldStyle } from './TextField';
import { useUnsavedDeckForm } from './UnsavedDeckChanges';
import { useDecks, useDeckWrite } from './useDecks';
import { useSoftwareKeyboard } from '../../../shared/ui/useSoftwareKeyboard';
import { LIBRARY_PATH, deckPath } from '../../../shared/navigation/paths';
import { FieldHint, FieldLayout } from '../../../shared/ui/FieldLayout';
import { FieldWarning } from '../../../shared/ui/InlineWarning';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { NavigationLink } from '../../../shared/ui/NavigationLink';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';
import { indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import { useFirstInput } from '../../../shared/ui/useFirstInput';
import { useTouchFieldVisibility } from '../../../shared/ui/useTouchFieldVisibility';
import { useWideLibrary } from '../../../shared/ui/useWideLibrary';
import { twoPanes } from './cardBrowserLayout';

/** A new account or deck starts a new page, so one learner's paste never reaches another account or deck. */
export function PasteCardsPage() {
  const { username } = useOutletContext<LibraryBrowsing>();
  const { deckId = '' } = useParams();
  return <PasteCards key={`${username}:${deckId}`} username={username} deckId={deckId} />;
}

function PasteCards({ username, deckId }: Readonly<{ username: string; deckId: string }>) {
  const decks = useDecks(username, true);
  const deck = decks.data?.find((item) => item.id === deckId);
  const [requestId] = useState(() => randomUuid());
  const location = useLocation();
  const wide = useWideLibrary();
  const [text, setText] = useState(() => routeState(location).pastedText ?? '');
  const [writtenCards, setWrittenCards] = useState<PastedCard[]>([]);
  const [converted] = useState(noConvertedFields);
  const [previewCards, setPreviewCards] = useState<PastedCard[] | null>(() => {
    const cards = parsePastedCards(text, noConvertedFields());
    return routeState(location).pastedText && cards.length > 0 && cards.length <= MAX_CARDS_PER_IMPORT ? cards : null;
  });
  const write = useDeckWrite({ username });
  const hasText = text.trim() !== '';
  const draft = useUnsavedDeckForm(hasText);
  const previewing = previewCards !== null;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [previewing]);

  if (decks.isSuccess && !deck && !hasText) return <MissingDeck />;
  if (wide) {
    return (
      <PasteBesideText
        username={username}
        deckId={deckId}
        deckTitle={deck?.title}
        destination={importDestination(decks, deck)}
        requestId={requestId}
        write={write}
        text={text}
        writtenCards={writtenCards}
        converted={converted}
        onTextChange={setText}
        onCardsChange={(editedCards) => {
          setText(formatPastedCards(editedCards));
          setWrittenCards(editedCards);
        }}
        onImported={draft.saved}
      />
    );
  }
  if (previewCards === null) {
    return (
      <PasteStep
        deckId={deckId}
        deckTitle={deck?.title}
        text={text}
        writtenCards={writtenCards}
        converted={converted}
        onTextChange={setText}
        onPreview={setPreviewCards}
      />
    );
  }
  return (
    <PastePreview
      username={username}
      deckId={deckId}
      destination={importDestination(decks, deck)}
      requestId={requestId}
      cards={previewCards}
      write={write}
      onEditText={(editedCards) => {
        if (editedCards) {
          setText(formatPastedCards(editedCards));
          setWrittenCards(editedCards);
        }
        if (write.state.status !== 'failed' || write.state.reason !== 'card-limit') write.clearProblem();
        setPreviewCards(null);
      }}
      onImported={draft.saved}
    />
  );
}

function importDestination(decks: ReturnType<typeof useDecks>, deck: Deck | undefined): ImportDestination {
  if (decks.error instanceof DeckFailure && decks.error.reason === 'signed-out') return { status: 'signed-out' };
  if (deck) return { status: 'found', title: deck.title };
  if (decks.isPending) return { status: 'loading' };
  if (decks.isSuccess) return { status: 'missing' };
  return {
    status: 'failed',
    unavailable: decksUnavailable(decks.error),
    retrying: decks.isFetching,
    onRetry: () => void decks.refetch(),
  };
}

function MissingDeck() {
  return (
    <WorkspacePage title="Paste cards">
      <p role="alert" className="mb-4 text-muted">
        This deck isn’t in your Library.
      </p>
      <NavigationLink to={LIBRARY_PATH} back>
        Back to Library
      </NavigationLink>
    </WorkspacePage>
  );
}

type PasteStepProps = {
  deckId: string;
  deckTitle: string | undefined;
  text: string;
  writtenCards: PastedCard[];
  converted: ConvertedFields;
  onTextChange: (text: string) => void;
  onPreview: (cards: PastedCard[]) => void;
};

function PasteStep({
  deckId,
  deckTitle,
  text,
  writtenCards,
  converted,
  onTextChange,
  onPreview,
}: Readonly<PasteStepProps>) {
  const gateway = useDeckGateway();
  const firstInput = useFirstInput(gateway.prepareWrite);
  const requestFocus = useContext(FocusRequestContext);
  const cards = useMemo(
    () => withRemovedMediaFrom(writtenCards, parsePastedCards(text, converted)),
    [writtenCards, text, converted],
  );
  const [triedEmpty, setTriedEmpty] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const fieldId = useId();
  const helpId = useId();
  const problemId = useId();
  const tooMany = cards.length > MAX_CARDS_PER_IMPORT;
  const canPreview = !tooMany && text.trim() !== '';
  const hasQuestionAndAnswer = cards.some(({ question, answer }) => question !== '' && answer !== '');
  const showPreviewCount = !tooMany && hasQuestionAndAnswer;
  const problem = pasteProblem(cards.length, triedEmpty);
  const form = useRef<HTMLFormElement>(null);
  const keyboard = useSoftwareKeyboard(form);
  const dockPreview = showPreviewCount && keyboard === null;
  useTouchFieldVisibility(form);

  function preview(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canPreview) return;
    if (cards.length === 0) {
      setTriedEmpty(true);
      if (document.documentElement.dataset.touchFocus !== undefined) field.current?.blur();
      else requestFocus(field.current);
      return;
    }
    onPreview(cards);
  }

  return (
    <WorkspacePage
      className="paste-entry-page"
      title="Paste cards"
      aboveTitle={
        <NavigationLink to={deckPath(deckId)} back className="-ml-2">
          {deckTitle ?? 'Deck'}
        </NavigationLink>
      }
      subtitle={`Up to ${MAX_CARDS_PER_IMPORT} cards at once`}
    >
      <form
        ref={form}
        onSubmit={preview}
        onInput={firstInput}
        noValidate
        className="paste-text-form tablet-centered-column touch-field-form w-full max-w-2xl rounded-card pearl-card-finish p-compact-gutter py-5 sm:p-6"
      >
        <FieldLayout className="paste-text-fields" htmlFor={fieldId} label="Questions and answers">
          {problem ? (
            <FieldWarning id={problemId} role="alert" className="mt-2">
              {problem}
            </FieldWarning>
          ) : (
            <FieldHint id={helpId} className="mt-1.5">
              Question on one line, answer on the next. Leave a blank line between cards.
            </FieldHint>
          )}
          <textarea
            ref={field}
            id={fieldId}
            rows={6}
            value={text}
            placeholder="Paste here"
            aria-describedby={problem ? problemId : helpId}
            aria-invalid={problem ? true : undefined}
            onChange={(event) => {
              setTriedEmpty(false);
              onTextChange(event.target.value);
            }}
            className={`${textFieldStyle} mt-3 min-h-40 resize-none sm:min-h-72 ${problem ? 'border-missed' : ''}`}
          />
          <PasteExample />
        </FieldLayout>
        <PasteActions placement="form" dockOnPhone={dockPreview}>
          <button
            type="submit"
            className={`${indigoGlassButton} w-full border border-transparent disabled:border-line sm:w-auto`}
            disabled={!canPreview}
          >
            {showPreviewCount ? `Preview ${cardCountLabel(cards.length)}` : 'Preview cards'}
            <ChevronRight aria-hidden="true" className="size-5 shrink-0" />
          </button>
        </PasteActions>
      </form>
    </WorkspacePage>
  );
}

type PasteBesideTextProps = {
  username: string;
  deckId: string;
  deckTitle: string | undefined;
  destination: ImportDestination;
  requestId: string;
  write: ReturnType<typeof useDeckWrite>;
  text: string;
  writtenCards: PastedCard[];
  converted: ConvertedFields;
  onTextChange: (text: string) => void;
  onCardsChange: (cards: PastedCard[]) => void;
  onImported: () => void;
};

function PasteBesideText({
  username,
  deckId,
  deckTitle,
  destination,
  requestId,
  write,
  text,
  writtenCards,
  converted,
  onTextChange,
  onCardsChange,
  onImported,
}: Readonly<PasteBesideTextProps>) {
  const gateway = useDeckGateway();
  const firstInput = useFirstInput(gateway.prepareWrite);
  const [typedRevision, setTypedRevision] = useState(0);
  const field = useRef<HTMLTextAreaElement>(null);
  const fieldId = useId();
  const helpId = useId();
  const problemId = useId();
  const cards = useMemo(
    () => withRemovedMediaFrom(writtenCards, parsePastedCards(text, converted)),
    [writtenCards, text, converted],
  );
  const problem = pasteProblem(cards.length, false);
  const showCards = cards.length > 0 && !problem;

  return (
    <WorkspacePage
      className="paste-entry-page"
      title="Paste cards"
      aboveTitle={
        <NavigationLink to={deckPath(deckId)} back className="-ml-2">
          {deckTitle ?? 'Deck'}
        </NavigationLink>
      }
      subtitle={`Up to ${MAX_CARDS_PER_IMPORT} cards at once`}
    >
      <div className={twoPanes}>
        <form
          onInput={firstInput}
          onSubmit={(event) => event.preventDefault()}
          noValidate
          className="rounded-card pearl-card-finish p-compact-gutter py-5 sm:p-6"
        >
          <FieldLayout htmlFor={fieldId} label="Questions and answers">
            {problem ? (
              <FieldWarning id={problemId} role="alert" className="mt-2">
                {problem}
              </FieldWarning>
            ) : (
              <FieldHint id={helpId} className="mt-1.5">
                Question on one line, answer on the next. Leave a blank line between cards.
              </FieldHint>
            )}
            <textarea
              ref={field}
              id={fieldId}
              rows={10}
              value={text}
              placeholder="Paste here"
              aria-describedby={problem ? problemId : helpId}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                onTextChange(event.target.value);
                setTypedRevision((revision) => revision + 1);
              }}
              className={`${textFieldStyle} mt-3 min-h-72 resize-none ${problem ? 'border-missed' : ''}`}
            />
          </FieldLayout>
        </form>
        {showCards ? (
          <PastePreview
            key={typedRevision}
            username={username}
            deckId={deckId}
            destination={destination}
            requestId={requestId}
            cards={cards}
            write={write}
            onEditText={() => field.current?.focus()}
            onImported={onImported}
            onCardsChange={onCardsChange}
          />
        ) : (
          <PasteWaitingPane />
        )}
      </div>
    </WorkspacePage>
  );
}

function pasteProblem(cardCount: number, triedEmpty: boolean): string | null {
  if (cardCount > MAX_CARDS_PER_IMPORT) {
    return `This text has ${cardCount} cards. Paste up to ${MAX_CARDS_PER_IMPORT} at a time, then paste the rest after importing.`;
  }
  if (cardCount === 0 && triedEmpty) return 'Paste at least one question with its answer.';
  return null;
}
