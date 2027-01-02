import { useId, useLayoutEffect, useRef, useState, type MouseEvent, type Ref, type RefObject } from 'react';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { textButton } from '../../../shared/ui/buttonStyles';
import { useMediaQuery } from '../../../shared/ui/useMediaQuery';
import { useOpening } from './earlyTap';
import { reviewCardRow, reviewCardRowText } from './reviewCardRow';
import { isNewTopic, topicPath, type TodayTopic } from './reviewPresentation';
import { topicExamWords, type ExamsRead } from './topicExam';

const TOPICS_BEFORE_FOLD = { phone: 0, wider: 1 };
const FEWEST_FOLDED_TOPICS = 2;
const rowTitle = 'min-w-0 grow basis-32 wrap-anywhere';
const rowCount = 'text-label font-normal text-muted tabular-nums';

export function TodayTopicList({
  heading,
  topics,
  examsRead,
}: Readonly<{ heading: string; topics: readonly TodayTopic[]; examsRead: ExamsRead }>) {
  const headingId = useId();
  const listId = useId();
  const [expanded, setExpanded] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const buttonLostFocus = useRef(false);
  const toggledByKeyboard = useRef(false);
  const phone = useMediaQuery('(width < 40rem)');
  const topicsBeforeFold = phone ? TOPICS_BEFORE_FOLD.phone : TOPICS_BEFORE_FOLD.wider;
  const hiddenCount = topics.length - topicsBeforeFold;
  const folds = hiddenCount >= FEWEST_FOLDED_TOPICS;
  const shown = folds && !expanded ? topics.slice(0, topicsBeforeFold) : topics;
  const showsRows = shown.length > 0;
  useLayoutEffect(() => {
    if (folds || !buttonLostFocus.current) return;
    buttonLostFocus.current = false;
    list.current?.querySelector<HTMLElement>('li:last-child a')?.focus();
  }, [folds]);
  useLayoutEffect(() => {
    if (!expanded || !toggledByKeyboard.current) return;
    toggledByKeyboard.current = false;
    list.current?.querySelectorAll('a')[topicsBeforeFold]?.focus();
  }, [expanded, topicsBeforeFold]);
  function toggle(event: MouseEvent) {
    toggledByKeyboard.current = event.detail === 0;
    setExpanded(!expanded);
  }
  return (
    <div className={`mt-3 border-t border-line @min-[34rem]:ml-12 ${showsRows ? 'pt-2' : '-mb-2 pt-1'}`}>
      {showsRows && (
        <>
          <h3 id={headingId} className="mx-2 mt-1 mb-0.5 text-label font-semibold text-muted sm:mx-0 @min-[34rem]:mx-0">
            {heading}
          </h3>
          <TopicRows ref={list} id={listId} topics={shown} examsRead={examsRead} labelledBy={headingId} />
        </>
      )}
      {folds && (
        <ShowMoreTopics
          className={showsRows ? 'border-t border-line' : ''}
          controls={showsRows ? listId : undefined}
          expanded={expanded}
          label={expanded ? 'Show fewer topics' : `Show ${hiddenCount} more topics`}
          lostFocus={buttonLostFocus}
          onToggle={toggle}
        />
      )}
    </div>
  );
}

function ShowMoreTopics({
  className,
  controls,
  expanded,
  label,
  lostFocus,
  onToggle,
}: Readonly<{
  className: string;
  controls?: string;
  expanded: boolean;
  label: string;
  lostFocus: RefObject<boolean>;
  onToggle: (event: MouseEvent) => void;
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
    <div className={className}>
      <button
        ref={button}
        type="button"
        aria-expanded={expanded}
        aria-controls={controls}
        className={`${textButton} w-full`}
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
  examsRead,
  labelledBy,
}: Readonly<{
  ref: Ref<HTMLUListElement>;
  id: string;
  topics: readonly TodayTopic[];
  examsRead: ExamsRead;
  labelledBy: string;
}>) {
  return (
    <ul ref={ref} id={id} aria-labelledby={labelledBy} className="divide-y divide-line">
      {topics.map((topic) => (
        <li key={topic.id}>
          <TopicRow topic={topic} examsRead={examsRead} />
        </li>
      ))}
    </ul>
  );
}

function TopicRow({ topic, examsRead }: Readonly<{ topic: TodayTopic; examsRead: ExamsRead }>) {
  const titleId = useId();
  const countId = useId();
  const examId = useId();
  const opening = useOpening(topicPath(topic));
  const { words, holdsPlace } = topicExamWords(topic, examsRead);
  const count = isNewTopic(topic) ? `${topic.newCards} new` : `${topic.dueCards} due`;
  return (
    <Link
      to={topicPath(topic)}
      aria-labelledby={titleId}
      aria-describedby={topic.examName && !holdsPlace ? `${countId} ${examId}` : countId}
      className={reviewCardRow}
    >
      <span className={reviewCardRowText}>
        <span className={rowTitle}>
          <span id={titleId} className="block">
            {topic.title}
          </span>
          {topic.examName && (
            <span id={examId} className={`block text-label font-normal text-muted ${holdsPlace ? 'invisible' : ''}`}>
              For {words}
            </span>
          )}
        </span>
        <span id={countId} className={rowCount}>
          {opening ? 'Opening…' : count}
        </span>
      </span>
      <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted" />
    </Link>
  );
}
