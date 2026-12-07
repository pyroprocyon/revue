import type { ReactNode } from 'react';
import { PageLayout } from './PageLayout';

type FormLayoutProps = {
  top: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
};

/** Keep fields and submit feedback together in the document, including with the keyboard open. */
export function FormLayout({ top, footer, children }: Readonly<FormLayoutProps>) {
  return (
    <PageLayout top={top}>
      <section className="public-page-form">
        <div className="pearl-card-finish pearl-card-elevated rounded-card p-(--public-card-padding)">{children}</div>
        {footer && <div className="mt-(--public-page-gap) flex flex-wrap justify-center">{footer}</div>}
      </section>
    </PageLayout>
  );
}
