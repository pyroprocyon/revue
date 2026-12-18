import { useId, useLayoutEffect, useRef, useState, type Ref, type RefObject } from 'react';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import type { ReviewTopic } from '../application/reviews';
import { reviewTopicPath } from '../../../shared/navigation/paths';
import { centeredTextAction } from '../../../shared/ui/buttonStyles';
import { useMediaQuery } from '../../../shared/ui/useMediaQuery';

const TOPICS_BEFORE_FOLD = 2;
const FEWEST_FOLDED_TOPICS = 2;
const topicRow =
  'pressable list-row flex items-center gap-3 rounded-control py-3 ps-2 pe-1 sm:-ms-2 @min-[34rem]:-ms-2';
const rowText = 'flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3';
const rowTitle = 'min-w-0 grow basis-32 wrap-anywhere';
const rowCount = 'text-label font-normal text-muted tabular-nums';

export function TodayTopicList({ heading, topics }: Readonly<{ heading: string; topics: readonly ReviewTopic[] }>) {
  const headingId = useId();
  const listId = useId();
  const [expanded, setExpanded] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const buttonLostFocus = useRef(false);
  const wide = useMediaQuery('(width >= 64rem)');
  const folds = !wide && topics.length >= TOPICS_BEFORE_FOLD + FEWEST_FOLDED_TOPICS;
  const shown = folds && !expanded ? topics.slice(0, TOPICS_BEFORE_FOLD) : topics;
  const hiddenCount = topics.length - TOPICS_BEFORE_FOLD;
  useLayoutEffect(() => {
    if (folds || !buttonLostFocus.current) return;
    buttonLostFocus.current = false;
    list.current?.querySelector<HTMLElement>('li:last-child a')?.focus();
  }, [folds]);
  return (
    <div className="mt-3 border-t border-line pt-2 @min-[34rem]:ml-12">
      <h3 id={headingId} className="mx-2 mt-1 mb-0.5 text-label font-semibold text-muted sm:mx-0 @min-[34rem]:mx-0">
        {heading}
      </h3>
      <TopicRows ref={list} id={listId} topics={shown} labelledBy={headingId} />
      {folds && (
        <ShowMoreTopics
          controls={listId}
          expanded={expanded}
          label={expanded ? 'Show fewer topics' : `Show ${hiddenCount} more topics`}
          lostFocus={buttonLostFocus}
          onToggle={() => setExpanded(!expanded)}
        />
      )}
    </div>
  );
}

function ShowMoreTopics({
  controls,
  expanded,
  label,
  lostFocus,
  onToggle,
}: Readonly<{
  controls: string;
  expanded: boolean;
  label: string;
  lostFocus: RefObject<boolean>;
  onToggle: () => void;
}>) {
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const element = button.current;
    // React in dev and Preact in the build both run this cleanup before removing the button, so it can still tell whether the button had focus.
    return () => {
      if (document.activeElement === element) lostFocus.current = true;
    };
  }, [lostFocus]);
  return (
    <div className="border-t border-line">
      <button
        ref={button}
        type="button"
        aria-expanded={expanded}
        aria-controls={controls}
        className={centeredTextAction}
        onClick={onToggle}
      >
        {label}
      </button>
    </div>
  );
}

function TopicRows({
  ref,
  id,
  topics,
  labelledBy,
}: Readonly<{ ref: Ref<HTMLUListElement>; id: string; topics: readonly ReviewTopic[]; labelledBy: string }>) {
  const rowId = useId();
  return (
    <ul ref={ref} id={id} aria-labelledby={labelledBy} className="divide-y divide-line">
      {topics.map((topic) => (
        <li key={topic.id}>
          <Link
            to={reviewTopicPath(topic.id)}
            aria-labelledby={`${rowId}-${topic.id}-title`}
            aria-describedby={`${rowId}-${topic.id}-due`}
            className={topicRow}
          >
            <span className={rowText}>
              <span id={`${rowId}-${topic.id}-title`} className={rowTitle}>
                {topic.title}
              </span>
              <span id={`${rowId}-${topic.id}-due`} className={rowCount}>
                {topic.dueCards} due
              </span>
            </span>
            <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
