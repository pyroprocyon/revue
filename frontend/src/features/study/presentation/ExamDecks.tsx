import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import {
  bulkSelectionCount,
  bulkSelectionGroup,
  bulkSelectionOpener,
  bulkSelectionRow,
  bulkSelectionRows,
} from '../../../shared/ui/bulkSelectionStyles';
import { BulkSelectAll } from '../../../shared/ui/BulkSelectionControls';
import { glassIconButton, indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { FieldHint } from '../../../shared/ui/FieldLayout';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { IconButton } from '../../../shared/ui/IconButton';
import { SearchField } from '../../../shared/ui/SearchField';
import { SelectionCheckbox } from '../../../shared/ui/SelectionCheckbox';
import type { ExamChoice } from '../application/exams';

const MAX_DECKS_WITHOUT_SEARCH = 6;
const DECKS_NAMED_IN_FORM = 3;

type DeckSelection = Readonly<{
  choices: readonly ExamChoice[];
  covers: readonly string[];
  onChange: (covers: readonly string[]) => void;
}>;

/** `lostAll` marks a saved exam whose decks were all deleted or removed from the Library, which Save can't explain. */
export function CoveredDecksField({
  choices,
  covers,
  lostAll,
  chooseButton,
  onChoose,
}: Omit<DeckSelection, 'onChange'> &
  Readonly<{ lostAll: boolean; chooseButton: Ref<HTMLButtonElement>; onChoose?: () => void }>) {
  const ruleId = useId();
  const lostId = useId();
  const showsLost = choices.length > 0 && lostAll && covers.length === 0;
  return (
    <fieldset className="min-w-0" aria-describedby={showsLost ? `${ruleId} ${lostId}` : ruleId}>
      <legend className="mb-1 flex w-full flex-wrap items-baseline justify-between gap-x-3 sm:mb-2">
        <span className="text-label font-semibold">Decks it covers</span>
        <span id={ruleId} className="text-label text-muted">
          {covers.length === 0 && 'Choose at least one'}
        </span>
      </legend>
      {showsLost && (
        <FieldHint id={lostId} className="mb-2">
          Its decks aren’t in your Library anymore.
        </FieldHint>
      )}
      {choices.length > 0 ? (
        <ChooseDecksButton ref={chooseButton} choices={choices} covers={covers} onChoose={onChoose} />
      ) : (
        <FieldHint>Create a deck or save a reviewer first.</FieldHint>
      )}
    </fieldset>
  );
}

function ChooseDecksButton({
  ref,
  choices,
  covers,
  onChoose,
}: Omit<DeckSelection, 'onChange'> & Readonly<{ ref: Ref<HTMLButtonElement>; onChoose?: () => void }>) {
  const chosen = choices.filter(({ id }) => covers.includes(id)).map(({ title }) => title);
  const count = chosen.length === 1 ? '1 deck' : `${chosen.length} decks`;
  const unnamed = chosen.length - DECKS_NAMED_IN_FORM;
  const names = chosen.slice(0, DECKS_NAMED_IN_FORM).join(', ');
  return (
    <FocusKeepingButton
      ref={ref}
      className={`${bulkSelectionOpener} ${chosen.length > 0 ? 'list-row-two-line' : ''}`}
      unavailable={onChoose === undefined}
      onClick={onChoose}
    >
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{chosen.length === 0 ? 'Choose decks' : count}</span>
        {chosen.length > 0 && (
          <span className="block text-label font-normal wrap-anywhere text-muted">
            {unnamed > 0 ? `${names} and ${unnamed} more` : names}
          </span>
        )}
      </span>
      <ChevronRight aria-hidden="true" className="size-[min(1.25rem,20px)] shrink-0 text-muted" />
    </FocusKeepingButton>
  );
}

export function ChooseDecks({
  titleId,
  choices,
  covers,
  onChange,
  onDone,
}: DeckSelection & Readonly<{ titleId: string; onDone: () => void }>) {
  const header = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    // This step replaces the form in the same sheet, which keeps the form's scroll position.
    const sheet = header.current?.closest('dialog');
    if (sheet) sheet.scrollTop = 0;
  }, []);

  return (
    <>
      <header ref={header} className="mb-2 flex flex-wrap items-center gap-3 sm:mb-4">
        <IconButton label="Back" data-deck-dialog-focus="" className={glassIconButton} onClick={onDone}>
          <ChevronLeft aria-hidden="true" className="size-[min(1.25rem,24px)]" />
        </IconButton>
        <h2 id={titleId} className="min-w-min flex-1 text-section font-bold tracking-tight">
          Choose decks
        </h2>
        <output className={`${bulkSelectionCount} empty:hidden`}>
          {covers.length > 0 && `${covers.length} chosen`}
        </output>
      </header>
      <DeckChoiceList titleId={titleId} choices={choices} covers={covers} hint={choiceHint} onChange={onChange} />
      <div className="pinned-sheet-actions grid sm:flex sm:justify-end">
        <button type="button" className={indigoGlassButton} onClick={onDone}>
          Done
        </button>
      </div>
    </>
  );
}

/** The decks as checkboxes, with a search when they no longer fit a phone screen. */
export function DeckChoiceList({
  titleId,
  choices,
  covers,
  hint,
  selectsAll = false,
  footnote,
  onChange,
}: DeckSelection &
  Readonly<{
    titleId: string;
    hint: (choice: ExamChoice) => string;
    selectsAll?: boolean;
    footnote?: ReactNode;
  }>) {
  const [search, setSearch] = useState('');
  const searchField = useRef<HTMLInputElement>(null);
  const [searchable] = useState(choices.length > MAX_DECKS_WITHOUT_SEARCH);
  const typed = search.trim();
  const term = typed.toLocaleLowerCase();
  const matches = choices.filter(({ title }) => title.toLocaleLowerCase().includes(term));
  const noMatches = matches.length === 0;
  const found = term === '' ? '' : `Found ${matches.length} of ${choices.length} decks.`;
  const result = noMatches ? `No decks match “${typed}”.` : found;

  function clearSearch() {
    setSearch('');
    searchField.current?.focus();
  }

  return (
    <>
      {searchable && (
        <SearchField
          ref={searchField}
          label="Search decks"
          clearLabel="Clear deck search"
          placeholder="Search decks"
          enterKeyHint="search"
          containerClassName="mb-3 shrink-0"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onClear={clearSearch}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || event.nativeEvent.isComposing || !search) return;
            event.preventDefault();
            clearSearch();
          }}
        />
      )}
      <output className={noMatches ? 'block p-1 text-label wrap-anywhere text-muted' : 'sr-only'}>{result}</output>
      <div key={term} className="deck-choices">
        {!noMatches && (
          <fieldset aria-labelledby={titleId} className="min-w-0">
            <div className={bulkSelectionGroup}>
              {selectsAll && (
                <BulkSelectAll
                  items={matches}
                  selected={new Set(covers)}
                  noun="deck"
                  matching={term !== ''}
                  onSelectionChange={(selected) => onChange([...selected])}
                />
              )}
              <div className={bulkSelectionRows}>
                <DeckChoiceRows choices={matches} covers={covers} hint={hint} onChange={onChange} />
              </div>
            </div>
          </fieldset>
        )}
        {footnote}
      </div>
    </>
  );
}

function DeckChoiceRows({
  choices,
  covers,
  hint: hintOf,
  onChange,
}: DeckSelection & Readonly<{ hint: (choice: ExamChoice) => string }>) {
  return choices.map((choice) => {
    const hint = hintOf(choice);
    return (
      <label key={choice.id} className={`${bulkSelectionRow} py-2 ${hint ? 'list-row-two-line' : ''}`}>
        <span className="min-w-0 flex-1">
          <span className="block wrap-anywhere">{choice.title}</span>
          {hint && <span className="block text-label font-normal text-muted">{hint}</span>}
        </span>
        <SelectionCheckbox
          checked={covers.includes(choice.id)}
          onChange={(checked) => onChange(checked ? [...covers, choice.id] : covers.filter((id) => id !== choice.id))}
        />
      </label>
    );
  });
}

function choiceHint({ savedReviewer, paused }: ExamChoice) {
  return [savedReviewer && 'Saved reviewer', paused && 'Paused'].filter(Boolean).join(' · ');
}
