import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { SearchResultStatus } from '../../../shared/ui/SearchResultStatus';
import type { ReviewerSubject } from '../application/publicContent';
import { twoPanes } from './cardBrowserLayout';
import { PinnedFill } from '../../../shared/ui/PinnedFill';

const SUBJECT_HEADING_ID = 'browse-subject-heading';

export function BrowseSubjectPanes({
  subjects,
  selected,
  searchField,
  onChoose,
  children,
}: Readonly<{
  subjects: readonly ReviewerSubject[];
  selected: string | undefined;
  searchField: ReactNode;
  onChoose: (subject: string) => void;
  children: ReactNode;
}>) {
  return (
    <div className={`browse-panes ${twoPanes}`}>
      <div className="browse-subject-pane grid min-w-0 content-start gap-3">
        {searchField}
        {subjects.length > 0 ? (
          <ul aria-label="Subjects" className="pearl-card rounded-card py-1">
            {subjects.map(({ subject, topicCount }) => (
              <SubjectRow
                key={subject}
                subject={subject}
                topicCount={topicCount}
                selected={subject === selected}
                onChoose={onChoose}
              />
            ))}
          </ul>
        ) : (
          <SearchResultStatus>No matching subjects.</SearchResultStatus>
        )}
      </div>
      {selected && (
        <section aria-labelledby={SUBJECT_HEADING_ID} className="grid min-w-0 content-start gap-3">
          <h2 id={SUBJECT_HEADING_ID} className="browse-subject-heading text-section font-extrabold tracking-tight">
            {selected}
            <PinnedFill />
          </h2>
          {children}
        </section>
      )}
    </div>
  );
}

function SubjectRow({
  subject,
  topicCount,
  selected,
  onChoose,
}: Readonly<{ subject: string; topicCount: number; selected: boolean; onChoose: (subject: string) => void }>) {
  return (
    <li className="border-b border-line last:border-b-0">
      <button
        type="button"
        aria-pressed={selected}
        data-library-deck={subject}
        onClick={() => onChoose(subject)}
        className="pressable relative grid min-h-16 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 text-start aria-pressed:before:absolute aria-pressed:before:inset-y-3 aria-pressed:before:start-2.5 aria-pressed:before:w-0.5 aria-pressed:before:rounded-full aria-pressed:before:bg-accent"
      >
        <span className="grid min-w-0 gap-0.5">
          <span className={`text-label font-bold wrap-anywhere ${selected ? 'text-accent-strong' : ''}`}>
            {subject}
          </span>
          <span className="text-support text-muted">
            {topicCount} {topicCount === 1 ? 'topic' : 'topics'}
          </span>
        </span>
        {selected && <ChevronRight aria-hidden="true" className="size-5 text-accent" />}
      </button>
    </li>
  );
}
