import { pageTitle } from '../../../shared/ui/LayoutParts';
import type { LucideIcon } from 'lucide-react';
import type { Ref } from 'react';

export function StudyEmptyStateContent({
  icon: Icon,
  title,
  description,
  topicTitle,
  headingRef,
  centered = false,
}: Readonly<{
  icon: LucideIcon;
  title: string;
  description: string;
  topicTitle?: string | null;
  headingRef?: Ref<HTMLHeadingElement>;
  centered?: boolean;
}>) {
  const Heading = centered ? 'h1' : 'h2';
  const copy = (
    <>
      {topicTitle && <p className="mb-1 text-label font-semibold text-accent">{topicTitle}</p>}
      <Heading
        ref={headingRef}
        tabIndex={centered ? -1 : undefined}
        className={centered ? `${pageTitle} text-balance outline-none` : 'text-section font-bold'}
      >
        {title}
      </Heading>
      <p className={centered ? 'mt-2 text-body text-pretty text-muted' : 'mt-3 text-body text-muted'}>{description}</p>
    </>
  );
  return (
    <>
      <span
        className={`grid place-items-center rounded-control bg-accent-soft text-accent ${centered ? 'size-14' : 'mb-5 size-12'}`}
      >
        <Icon aria-hidden="true" className="size-6" />
      </span>
      {centered ? <div className="w-full max-w-[38ch] min-w-0 wrap-anywhere">{copy}</div> : copy}
    </>
  );
}
