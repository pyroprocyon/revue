import { useNavigate, useOutletContext } from 'react-router';
import { CreateDeckSteps } from './CreateDeckSteps';
import { useDeckGateway } from './DeckProvider';
import { DeckTitleForm } from './DeckTitleForm';
import { DeckWriteProblem } from './DeckWriteProblem';
import { givePasteDraftToDeck, usePasteDraft } from './pasteDraft';
import { useDeckWrite } from './useDecks';
import { LIBRARY_PATH, deckPath, pasteCardsPath } from '../../../shared/navigation/paths';
import { CREATED_DECK } from '../../../shared/navigation/routeState';
import { indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { LibraryBackLink } from '../../../shared/ui/NavigationLink';
import { WorkspaceHelpLink } from '../../../shared/ui/WorkspaceHelpLink';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';
import { useStillMounted } from '../../../shared/ui/useStillMounted';
import type { LibraryBrowsing } from './LibraryBrowsingLayout';
import { NewDeckWideForm } from './NewDeckWideForm';
import { useWideLibrary } from '../../../shared/ui/useWideLibrary';

export function NewDeckPage() {
  const wide = useWideLibrary();
  const stillOnForm = useStillMounted();
  const gateway = useDeckGateway();
  const navigate = useNavigate();
  const { username, searchDecks, rememberOpenedDeck } = useOutletContext<LibraryBrowsing>();
  const [draft, changeDraft] = usePasteDraft(username);
  const { title, text, prompt, requestId } = draft;
  const write = useDeckWrite({ username });

  return (
    <WorkspacePage
      className="new-deck-page"
      title="Create a deck"
      aboveTitle={
        <div className="flex items-start justify-between">
          <LibraryBackLink className="-ml-2" />
          <WorkspaceHelpLink phoneHeader />
        </div>
      }
    >
      {wide ? (
        <NewDeckWideForm
          title={title}
          onTitleChange={(next) => changeDraft({ title: next })}
          text={text}
          onTextChange={(next) => changeDraft({ text: next })}
          prompt={prompt}
          onPromptChange={(next) => changeDraft({ prompt: next })}
          prepareWrite={gateway.prepareWrite}
          saving={write.saving}
          problem={<DeckWriteProblem state={write.state} namingDeck />}
          onSave={(saved) =>
            void write.run(
              () => gateway.create(title, requestId),
              (deck) => {
                if (!stillOnForm.current) return;
                saved();
                givePasteDraftToDeck(username, deck.id, draft);
                searchDecks('');
                rememberOpenedDeck(deck.id);
                if (text.trim() === '') void navigate(deckPath(deck.id), { replace: true, state: CREATED_DECK });
                else void navigate(pasteCardsPath(deck.id), { replace: true, state: { pastedText: text } });
              },
            )
          }
        />
      ) : (
        <DeckTitleForm
          className="new-deck-form tablet-centered-column"
          intro={<CreateDeckSteps current={1} />}
          title={title}
          onTitleChange={(next) => changeDraft({ title: next })}
          prepareWrite={gateway.prepareWrite}
          description="Only you can see it."
          placeholder="e.g. Anatomy midterms"
          saveLabel="Create"
          savingLabel="Creating…"
          submitButtonClass={indigoGlassButton}
          saving={write.saving}
          problem={<DeckWriteProblem state={write.state} namingDeck />}
          onCancel={() => void navigate(LIBRARY_PATH)}
          onSave={(submittedTitle, saved) =>
            void write.run(
              () => gateway.create(submittedTitle, requestId),
              (deck) => {
                if (!stillOnForm.current) return;
                saved();
                givePasteDraftToDeck(username, deck.id, draft);
                searchDecks('');
                rememberOpenedDeck(deck.id);
                void navigate(deckPath(deck.id), { replace: true, state: CREATED_DECK });
              },
            )
          }
        />
      )}
    </WorkspacePage>
  );
}
