import './paste-cards.css';
import { ChevronRight } from 'lucide-react';
import { useContext, useEffect, useId, useMemo, useRef, useState, type SubmitEvent } from 'react';
import { useLocation, useOutletContext, useParams } from 'react-router';
import { routeState } from '../../../shared/navigation/routeState';
import { isAiChatPrompt } from '../application/aiChatPrompt';
import { noConvertedFields, type ConvertedFields } from '../application/ankiFields';
import { withPastedSetApart } from '../application/pastedBlocks';
import { DeckFailure, type Deck } from '../application/decks';
import {
  MAX_CARDS_PER_IMPORT,
  formatPastedCards,
  readPastedText,
  withRemovedMediaFrom,
  type PastedCard,
  type PastedText,
} from '../application/pastedCards';
import { useDeckGateway } from './DeckProvider';
import type { LibraryBrowsing } from './LibraryBrowsingLayout';
import { AI_CHAT_REPLY_PLACEHOLDER, AiChatHelperCard, AiChatHelperFold } from './AiChatHelper';
import { typeBlankLineBeforeSet } from './typeBlankLineBeforeSet';
import { PasteActions } from './PasteActions';
import { PasteExample, PasteWaitingPane } from './PasteExample';
import { PastePreview, type ImportDestination } from './PastePreview';
import { usePasteDraft, type PromptStatus } from './pasteDraft';
import { decksUnavailable } from './decksUnavailable';
import { textFieldStyle } from '../../../shared/ui/TextField';
import { useUnsavedDeckForm } from './useUnsavedDeckForm';
import { useDecks, useDeckWrite } from './useDecks';
import { useSoftwareKeyboard } from '../../../shared/ui/useSoftwareKeyboard';
import { LIBRARY_PATH, deckPath } from '../../../shared/navigation/paths';
import { FieldHint, FieldLayout } from '../../../shared/ui/FieldLayout';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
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
  const location = useLocation();
  const wide = useWideLibrary();
  const [{ text, prompt, requestId }, changeDraft] = usePasteDraft(username, deckId, routeState(location).pastedText);
  const setText = (next: string) => changeDraft({ text: next });
  const changePrompt = (next: PromptStatus) => changeDraft({ prompt: next });
  const [writtenCards, setWrittenCards] = useState<PastedCard[]>([]);
  const [converted] = useState(noConvertedFields);
  const [preview, setPreview] = useState<PastedText | null>(() => {
    const pasted = readPastedText(text, noConvertedFields());
    const { length } = pasted.cards;
    return routeState(location).pastedText && length > 0 && length <= MAX_CARDS_PER_IMPORT ? pasted : null;
  });
  const write = useDeckWrite({ username });
  const hasText = text.trim() !== '';
  const draft = useUnsavedDeckForm(hasText);
  const previewing = preview !== null;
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
        prompt={prompt}
        onPromptChange={changePrompt}
        onImported={draft.saved}
      />
    );
  }
  if (preview === null) {
    return (
      <PasteStep
        deckId={deckId}
        deckTitle={deck?.title}
        text={text}
        writtenCards={writtenCards}
        converted={converted}
        onTextChange={setText}
        prompt={prompt}
        onPromptChange={changePrompt}
        onPreview={setPreview}
      />
    );
  }
  return (
    <PastePreview
      username={username}
      deckId={deckId}
      destination={importDestination(decks, deck)}
      requestId={requestId}
      cards={preview.cards}
      leftOut={preview.leftOut}
      fromAiChat={prompt !== null}
      write={write}
      onEditText={(editedCards) => {
        if (editedCards) {
          setText(formatPastedCards(editedCards));
          setWrittenCards(editedCards);
        }
        if (write.state.status !== 'failed' || write.state.reason !== 'card-limit') write.clearProblem();
        setPreview(null);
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
  prompt: PromptStatus;
  onPromptChange: (prompt: PromptStatus) => void;
  onPreview: (pasted: PastedText) => void;
};

function PasteStep({
  deckId,
  deckTitle,
  text,
  writtenCards,
  converted,
  onTextChange,
  prompt,
  onPromptChange,
  onPreview,
}: Readonly<PasteStepProps>) {
  const gateway = useDeckGateway();
  const firstInput = useFirstInput(gateway.prepareWrite);
  const requestFocus = useContext(FocusRequestContext);
  const { cards, leftOut } = usePastedText(text, writtenCards, converted);
  const location = useLocation();
  const awaitsReply = prompt !== null;
  const [stepsOpen, setStepsOpen] = useState(
    () => routeState(location).aiChatHelper === true && !awaitsReply && text.trim() === '',
  );
  useReturnFromAnotherApp(awaitsReply && stepsOpen, () => {
    setStepsOpen(false);
    window.scrollTo(0, 0);
  });
  const [triedEmpty, setTriedEmpty] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const fieldId = useId();
  const helpId = useId();
  const problemId = useId();
  const tooMany = cards.length > MAX_CARDS_PER_IMPORT;
  const canPreview = !tooMany && !isAiChatPrompt(text) && text.trim() !== '';
  const hasQuestionAndAnswer = cards.some(({ question, answer }) => question !== '' && answer !== '');
  const showPreviewCount = canPreview && hasQuestionAndAnswer;
  const problem = pasteProblem(text, cards.length, triedEmpty);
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
    onPreview({ cards, leftOut });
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
      <AiChatHelperFold open={stepsOpen} onOpenChange={setStepsOpen} prompt={prompt} onPromptChange={onPromptChange} />
      <form
        ref={form}
        onSubmit={preview}
        onInput={firstInput}
        noValidate
        className="paste-text-form tablet-centered-column touch-field-form w-full max-w-study rounded-card pearl-card-finish p-compact-gutter py-5 sm:p-6"
      >
        <FieldLayout className="paste-text-fields" htmlFor={fieldId} label="Questions and answers">
          {problem ? (
            <ProblemMessage id={problemId} className="mt-2">
              {problem}
            </ProblemMessage>
          ) : (
            !awaitsReply && (
              <FieldHint id={helpId} className="mt-2">
                Question on one line, answer on the next. Leave a blank line between cards.
              </FieldHint>
            )
          )}
          <textarea
            ref={field}
            id={fieldId}
            rows={6}
            value={text}
            placeholder={awaitsReply ? AI_CHAT_REPLY_PLACEHOLDER : 'Paste here'}
            aria-describedby={fieldDescription(problem, awaitsReply, problemId, helpId)}
            aria-invalid={problem ? true : undefined}
            onPaste={typeBlankLineBeforeSet}
            onChange={(event) => {
              setTriedEmpty(false);
              if (text.trim() === '') setStepsOpen(false);
              onTextChange(withPastedSetApart(text, event.target.value));
            }}
            className={`${textFieldStyle} mt-3 min-h-40 resize-none sm:min-h-72 ${problem ? 'border-destructive' : ''}`}
          />
          <PasteExample />
        </FieldLayout>
        <PasteActions placement="form" dockOnPhone={dockPreview}>
          <button type="submit" className={`${indigoGlassButton} w-full sm:w-auto`} disabled={!canPreview}>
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
  prompt: PromptStatus;
  onPromptChange: (prompt: PromptStatus) => void;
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
  prompt,
  onPromptChange,
  onImported,
}: Readonly<PasteBesideTextProps>) {
  const gateway = useDeckGateway();
  const firstInput = useFirstInput(gateway.prepareWrite);
  const [typedRevision, setTypedRevision] = useState(0);
  const field = useRef<HTMLTextAreaElement>(null);
  const fieldId = useId();
  const helpId = useId();
  const problemId = useId();
  const { cards, leftOut } = usePastedText(text, writtenCards, converted);
  const awaitsReply = prompt !== null;
  const problem = pasteProblem(text, cards.length, false);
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
              <ProblemMessage id={problemId} className="mt-2">
                {problem}
              </ProblemMessage>
            ) : (
              !awaitsReply && (
                <FieldHint id={helpId} className="mt-2">
                  Question on one line, answer on the next. Leave a blank line between cards.
                </FieldHint>
              )
            )}
            <textarea
              ref={field}
              id={fieldId}
              rows={10}
              value={text}
              placeholder={awaitsReply ? AI_CHAT_REPLY_PLACEHOLDER : 'Paste here'}
              aria-describedby={fieldDescription(problem, awaitsReply, problemId, helpId)}
              aria-invalid={problem ? true : undefined}
              onPaste={typeBlankLineBeforeSet}
              onChange={(event) => {
                onTextChange(withPastedSetApart(text, event.target.value));
                setTypedRevision((revision) => revision + 1);
              }}
              className={`${textFieldStyle} mt-3 min-h-72 resize-none ${problem ? 'border-destructive' : ''}`}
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
            leftOut={leftOut}
            fromAiChat={awaitsReply}
            write={write}
            onEditText={() => field.current?.focus()}
            onImported={onImported}
            onCardsChange={onCardsChange}
          />
        ) : (
          <div className="grid min-w-0 content-start gap-4">
            <AiChatHelperCard prompt={prompt} onPromptChange={onPromptChange} />
            <PasteWaitingPane awaitsReply={awaitsReply} />
          </div>
        )}
      </div>
    </WorkspacePage>
  );
}

function usePastedText(text: string, writtenCards: PastedCard[], converted: ConvertedFields): PastedText {
  return useMemo(() => {
    const { cards, leftOut } = readPastedText(text, converted);
    return { cards: withRemovedMediaFrom(writtenCards, cards), leftOut };
  }, [writtenCards, text, converted]);
}

function useReturnFromAnotherApp(waiting: boolean, onReturn: () => void) {
  const latest = useRef(onReturn);
  useEffect(() => {
    latest.current = onReturn;
  });
  useEffect(() => {
    if (!waiting) return;
    const check = () => {
      if (document.visibilityState === 'visible') latest.current();
    };
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, [waiting]);
}

function fieldDescription(problem: string | null, awaitsReply: boolean, problemId: string, helpId: string) {
  if (problem) return problemId;
  return awaitsReply ? undefined : helpId;
}

function pasteProblem(text: string, cardCount: number, triedEmpty: boolean): string | null {
  if (isAiChatPrompt(text)) return 'This is the prompt. Paste it in your AI chat, then paste the cards here.';
  if (cardCount > MAX_CARDS_PER_IMPORT) {
    return `This text has ${cardCount} cards. Paste up to ${MAX_CARDS_PER_IMPORT} at a time, then paste the rest after importing.`;
  }
  if (cardCount === 0 && triedEmpty) return 'Paste at least one question with its answer.';
  return null;
}
