import type { ReactNode } from 'react';
import { ContentListRow } from '../../../shared/ui/ContentListRow';
import { SearchResultStatus, noMatchesText } from '../../../shared/ui/SearchResultStatus';
import type { ReviewerSubject } from '../application/publicContent';
import { twoPanes } from './cardBrowserLayout';
import { PinnedFill } from '../../../shared/ui/PinnedFill';

const SUBJECT_HEADING_ID = 'browse-subject-heading';

export function BrowseSubjectPanes({
  subjects,
  selected,
  searchField,
  searchTerm,
  onClearSearch,
  onChoose,
  children,
}: Readonly<{
  subjects: readonly ReviewerSubject[];
  selected: string | undefined;
  searchField: ReactNode;
  searchTerm: string;
  onClearSearch: () => void;
  onChoose: (subject: string) => void;
  children: ReactNode;
}>) {
  return (
    <div className={`browse-panes ${twoPanes}`}>
      <div className="browse-subject-pane grid min-w-0 content-start gap-3">
        {searchField}
        {subjects.length > 0 ? (
          <ul
            aria-label="Subjects"
            data-wide
            className="content-list grid rounded-card pearl-tile pearl-card-tinted-wash p-1"
          >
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
          <SearchResultStatus onClear={onClearSearch}>{noMatchesText('subjects', searchTerm)}</SearchResultStatus>
        )}
      </div>
      {selected && (
        <section aria-labelledby={SUBJECT_HEADING_ID} className="grid min-w-0 content-start gap-3">
          <h2 id={SUBJECT_HEADING_ID} className="browse-subject-heading text-section font-bold tracking-tight">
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
    <li className="grid min-w-0">
      <ContentListRow
        aria-pressed={selected}
        data-library-deck={subject}
        onClick={() => onChoose(subject)}
        className="list-row list-row-two-line py-2"
      >
        <span className="grid min-w-0 gap-0.5">
          <span className="wrap-anywhere">{subject}</span>
          <span className="text-label font-normal text-muted">
            {topicCount} {topicCount === 1 ? 'topic' : 'topics'}
          </span>
        </span>
      </ContentListRow>
    </li>
  );
}
