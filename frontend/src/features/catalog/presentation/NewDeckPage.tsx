import { randomUuid } from '../../../shared/randomUuid';
import { useEffect, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router';
import { CreateDeckSteps } from './CreateDeckSteps';
import { useDeckGateway } from './DeckProvider';
import { DeckTitleForm } from './DeckTitleForm';
import { DeckWriteProblem } from './DeckWriteProblem';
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

const MIN_SOFTWARE_KEYBOARD_HEIGHT = 120;

export function NewDeckPage() {
  const [requestId] = useState(() => randomUuid());
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const wide = useWideLibrary();
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const stillOnForm = useStillMounted();
  const gateway = useDeckGateway();
  const navigate = useNavigate();
  const { username, searchDecks, rememberOpenedDeck } = useOutletContext<LibraryBrowsing>();
  const write = useDeckWrite({ username });

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport || !window.matchMedia('(pointer: coarse)').matches) return;
    const updateKeyboard = () =>
      setKeyboardOpen(window.innerHeight - viewport.height * viewport.scale >= MIN_SOFTWARE_KEYBOARD_HEIGHT);
    updateKeyboard();
    viewport.addEventListener('resize', updateKeyboard);
    return () => viewport.removeEventListener('resize', updateKeyboard);
  }, []);

  return (
    <WorkspacePage
      className={`new-deck-page${keyboardOpen ? ' new-deck-keyboard-open' : ''}`}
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
          onTitleChange={setTitle}
          text={text}
          onTextChange={setText}
          prepareWrite={gateway.prepareWrite}
          saving={write.saving}
          problem={<DeckWriteProblem state={write.state} namingDeck />}
          onSave={(saved) =>
            void write.run(
              () => gateway.create(title, requestId),
              (deck) => {
                if (!stillOnForm.current) return;
                saved();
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
          onTitleChange={setTitle}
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
