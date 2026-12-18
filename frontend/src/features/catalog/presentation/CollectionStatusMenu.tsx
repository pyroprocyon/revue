import { Check, ChevronDown } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { ReviewCounts, ReviewGroup } from '../application/library';
import { pillPaddingY } from '../../../shared/ui/buttonStyles';
import { SegmentedChoice, segmentedControl, segmentedOption } from '../../../shared/ui/SegmentedChoice';
import { useFocusThroughMove } from '../../../shared/ui/useFocusThroughMove';
import { useCloseWhenOutside } from '../../../shared/ui/useCloseWhenOutside';

const labels: Record<ReviewGroup, string> = { active: 'Active', paused: 'Paused' };
const groups = ['active', 'paused'] as const;
const switchChoice = `pressable whitespace-nowrap ${segmentedOption}`;

type Props = {
  group: ReviewGroup;
  counts?: ReviewCounts;
  onChoose: (group: ReviewGroup) => void;
  saved?: boolean;
  menuAlign?: 'start' | 'end';
  switchFirst?: boolean;
  children?: ReactNode;
};

export function CollectionStatusMenu({
  group,
  counts,
  onChoose,
  saved = false,
  children,
  switchFirst = false,
  menuAlign = children ? 'end' : 'start',
}: Readonly<Props>) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const options = useRef<HTMLFieldSetElement>(null);
  const menu = useId();
  useFocusThroughMove(switchFirst);
  const accent = saved ? 'bg-saved-set-soft text-saved-set' : 'bg-accent-soft text-accent-strong';

  useLayoutEffect(() => {
    if (open) options.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [open]);

  useCloseWhenOutside(open, container, setOpen);

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function escape(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      close();
    }
  }

  const statusSwitch = (
    <fieldset
      key="status-switch"
      data-saved={saved || undefined}
      className={`${segmentedControl} library-switch mb-3 hidden shrink-0 grid-cols-2 @min-[40rem]/workspace:grid ${children && !switchFirst ? 'ms-auto' : ''}`}
    >
      <legend className="sr-only">Review status</legend>
      {groups.map((option) => (
        <SegmentedChoice
          key={option}
          selected={group === option}
          aria-label={counts && `${labels[option]} ${counts[option]}`}
          onClick={() => onChoose(option)}
          className={switchChoice}
        >
          {labels[option]}
          {counts && <span className="collection-count">{counts[option]}</span>}
        </SegmentedChoice>
      ))}
    </fieldset>
  );

  return (
    <div className="flex flex-wrap items-start gap-x-2">
      {switchFirst && statusSwitch}
      {children && (
        <div key="search" className="library-search-field min-w-0 flex-1 basis-[min(10rem,100%)]">
          {children}
        </div>
      )}
      <div
        ref={container}
        className={`relative mb-3 max-w-full @min-[40rem]/workspace:hidden ${children ? 'ms-auto' : ''}`}
      >
        <button
          ref={trigger}
          type="button"
          data-collection-status=""
          aria-label={`Review status: ${labels[group]}`}
          aria-expanded={open}
          aria-controls={menu}
          onClick={() => setOpen(!open)}
          onKeyDown={escape}
          className={`pressable inline-flex min-h-target max-w-full items-center gap-1.5 rounded-full px-3 ${pillPaddingY} text-label font-semibold wrap-anywhere ${accent}`}
        >
          {labels[group]}
          <ChevronDown aria-hidden="true" className="size-[1em] shrink-0" />
        </button>
        <fieldset
          ref={options}
          id={menu}
          data-saved={saved || undefined}
          hidden={!open}
          className={`collection-status-menu absolute top-full z-(--layer-menu) mt-1 min-w-[min(9rem,calc(100vw_-_2rem))] rounded-control border border-line bg-surface p-1 ${menuAlign === 'end' ? 'end-0' : 'start-0'}`}
        >
          <legend className="sr-only">{saved ? 'Show saved reviewers' : 'Show decks'}</legend>
          {groups.map((option) => (
            <button
              key={option}
              type="button"
              aria-label={counts && `${labels[option]} ${counts[option]}`}
              aria-pressed={group === option}
              onClick={() => {
                close();
                onChoose(option);
              }}
              onKeyDown={escape}
              className={`pressable flex min-h-target w-full items-center gap-1.5 rounded-inset px-2 text-label font-semibold ${group === option ? accent : 'text-ink'}`}
            >
              {group === option && <Check aria-hidden="true" className="size-[1em] shrink-0" />}
              <span className="min-w-0 flex-1 text-start wrap-anywhere">{labels[option]}</span>
              {counts && <span className="tabular-nums">{counts[option]}</span>}
            </button>
          ))}
        </fieldset>
      </div>
      {!switchFirst && statusSwitch}
    </div>
  );
}
