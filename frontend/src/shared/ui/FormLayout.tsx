import { useRef, type ReactNode } from 'react';
import { PageLayout } from './PageLayout';
import { useTouchFieldVisibility } from './useTouchFieldVisibility';

type FormLayoutProps = {
  top: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
};

/** Keep fields and submit feedback together in the document, including with the keyboard open. */
export function FormLayout({ top, footer, children }: Readonly<FormLayoutProps>) {
  const page = useRef<HTMLElement>(null);
  useTouchFieldVisibility(page);
  return (
    <PageLayout top={top}>
      <section ref={page} className="public-page-form touch-field-form">
        <div className="pearl-card-finish pearl-card-elevated rounded-card p-(--public-card-padding)">{children}</div>
        {footer && <div className="mt-(--public-page-gap) flex flex-wrap justify-center">{footer}</div>}
      </section>
    </PageLayout>
  );
}
