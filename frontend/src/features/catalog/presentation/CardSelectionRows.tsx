import { memo, type ReactNode, type Ref } from 'react';
import { BulkSelectAll, type SelectionScope } from '../../../shared/ui/BulkSelectionControls';
import { bulkSelectionRow, bulkSelectionRows } from '../../../shared/ui/bulkSelectionStyles';
import { SelectionCheckbox } from '../../../shared/ui/SelectionCheckbox';

export type CardActionItem = { id: string; question: string };

export type CardSelectionProps<Card extends CardActionItem> = Readonly<{
  titleId: string;
  picked: ReadonlyMap<string, Card>;
  onPick: (card: Card, checked: boolean) => void;
  onPickedChange: (picked: ReadonlyMap<string, Card>) => void;
  onClose: () => void;
  actions: ReactNode;
}>;

export function questionOf(card: CardActionItem) {
  return card.question.trim() || 'Card without a question';
}

export function CardSelectionRows<Card extends CardActionItem>({
  titleId,
  cards,
  scope,
  matchingOnly,
  picked,
  onPick,
  onPickedChange,
  listRef,
}: Pick<CardSelectionProps<Card>, 'titleId' | 'picked' | 'onPick' | 'onPickedChange'> &
  Readonly<{
    cards: readonly Card[];
    scope?: SelectionScope;
    matchingOnly?: boolean;
    listRef?: Ref<HTMLFieldSetElement>;
  }>) {
  function pickOnly(ids: ReadonlySet<string>) {
    const known = new Map([...picked, ...cards.map((card) => [card.id, card] as const)]);
    onPickedChange(new Map([...known].filter(([id]) => ids.has(id))));
  }

  return (
    <>
      <BulkSelectAll
        items={cards}
        selected={new Set(picked.keys())}
        noun="card"
        scope={scope}
        matching={matchingOnly}
        onSelectionChange={pickOnly}
      />
      <fieldset ref={listRef} aria-labelledby={titleId} className={`card-selection-list min-w-0 ${bulkSelectionRows}`}>
        {cards.map((card) => (
          <CardSelectionRow key={card.id} card={card} checked={picked.has(card.id)} onPick={onPick} />
        ))}
      </fieldset>
    </>
  );
}

function SelectionRow<Card extends CardActionItem>({
  card,
  checked,
  onPick,
}: Readonly<{ card: Card; checked: boolean; onPick: (card: Card, checked: boolean) => void }>) {
  return (
    <label data-picker-card={card.id} className={`${bulkSelectionRow} py-2`}>
      <span className="min-w-0 wrap-anywhere">{questionOf(card)}</span>
      <SelectionCheckbox checked={checked} onChange={(value) => onPick(card, value)} />
    </label>
  );
}

const CardSelectionRow = memo(SelectionRow) as typeof SelectionRow;
