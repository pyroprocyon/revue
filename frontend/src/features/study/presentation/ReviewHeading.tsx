import { pageTitle } from '../../../shared/ui/LayoutParts';
import type { ReactNode } from 'react';
import { TODAY_PATH } from '../../../shared/navigation/paths';
import { NavigationLink } from '../../../shared/ui/NavigationLink';

const titleColumn = 'min-w-0 flex-[1_1_8rem]';
const sessionTitleType = 'text-lg leading-tight font-bold sm:text-section';
const sessionTitle = `${sessionTitleType} wrap-anywhere`;
const trialTitle = `${sessionTitleType} truncate`;

type StudySessionHeadingProps = Readonly<
  { title: string; action: ReactNode } & ({ kind: 'trial'; subtitle: string } | { kind: 'review' | 'loading' })
>;

export function StudySessionHeading(heading: StudySessionHeadingProps) {
  const { kind, title, action } = heading;
  return (
    <div
      className={`study-session-heading flex ${kind === 'trial' ? 'w-full ' : ''}flex-wrap items-center justify-between gap-x-3`}
    >
      {kind === 'trial' ? (
        <div className={titleColumn}>
          <p className={trialTitle}>{title}</p>
          <p className="mt-1 text-support text-muted">{heading.subtitle}</p>
        </div>
      ) : (
        <h1 className={kind === 'loading' ? pageTitle : `${titleColumn} ${sessionTitle}`}>{title}</h1>
      )}
      {action}
    </div>
  );
}

export function ReviewHeading({ title }: Readonly<{ title?: string }>) {
  return (
    <StudySessionHeading
      kind={title ? 'review' : 'loading'}
      title={title ?? 'Review'}
      action={
        <NavigationLink to={TODAY_PATH} back>
          Finish for now
        </NavigationLink>
      }
    />
  );
}
