import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { SupportLink } from '../../../shared/ui/SupportLink';
import { DisclosureChevron, disclosureWithoutMarker } from '../../../shared/ui/Disclosure';

type PolicyTopicProps = Readonly<{ icon: LucideIcon; title: string; summary: string }>;

const topic =
  'relative wrap-anywhere not-first:before:absolute not-first:before:top-0 not-first:before:right-0 not-first:before:left-12 not-first:before:border-t not-first:before:border-line @max-[14rem]/policy:not-first:before:left-0';
const topicRow =
  'grid min-h-18 grid-cols-[auto_minmax(0,1fr)_auto] content-center gap-x-3 gap-y-0.5 py-3 @max-[14rem]/policy:grid-cols-[minmax(0,1fr)_auto]';
const topicText = 'col-start-2 @max-[14rem]/policy:col-start-1';

function TopicHeading({ icon: Icon, title }: Omit<PolicyTopicProps, 'summary'>) {
  return (
    <>
      <Icon
        aria-hidden="true"
        className="icon-tile row-span-2 mt-0.5 bg-accent-soft p-2 text-accent @max-[14rem]/policy:hidden"
      />
      <h2 className={`${topicText} text-body font-semibold text-ink`}>{title}</h2>
    </>
  );
}

export function PolicyTopic({ icon, title, summary, children }: PolicyTopicProps & { readonly children?: ReactNode }) {
  return (
    <section className={`${topic} ${topicRow}`}>
      <TopicHeading icon={icon} title={title} />
      <p className={topicText}>{summary}</p>
      {children && <div className={topicText}>{children}</div>}
    </section>
  );
}

export function PolicyTopicWithDetails({
  icon,
  title,
  summary,
  children,
}: PolicyTopicProps & { readonly children: ReactNode }) {
  return (
    <details className={`group ${topic}`}>
      <summary
        className={`pressable ${topicRow} ${disclosureWithoutMarker} -mx-2 cursor-pointer rounded-inset px-2 focus-visible:focus-ring-inset`}
      >
        <TopicHeading icon={icon} title={title} />
        <DisclosureChevron className="col-start-3 row-span-2 row-start-1 mt-3 group-open:text-accent @max-[14rem]/policy:col-start-2" />
        <span className={topicText}>{summary}</span>
      </summary>
      <div className="mb-4 grid gap-3 rounded-inset bg-accent-soft/55 p-4 sm:ml-12">{children}</div>
    </details>
  );
}

export function PolicySupportLink() {
  return <SupportLink className="inline-flex min-h-target max-w-full items-center text-body" />;
}
