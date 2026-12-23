import { useRef, type ReactNode, type Ref } from 'react';
import { PageLayout } from './PageLayout';
import { useTouchFieldVisibility } from './useTouchFieldVisibility';

type FormCardProps = {
  ref?: Ref<HTMLElement>;
  footer?: ReactNode;
  children: ReactNode;
};

export function FormCard({ ref, footer, children }: Readonly<FormCardProps>) {
  return (
    <section ref={ref} className="public-page-form touch-field-form">
      <div className="pearl-card-finish pearl-card-elevated rounded-card p-(--public-card-padding)">{children}</div>
      {footer && <div className="mt-(--public-page-gap) flex flex-wrap justify-center">{footer}</div>}
    </section>
  );
}

type FormLayoutProps = {
  top: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
};

/** Keep fields and submit feedback together in the document, including with the keyboard open. */
export function FormLayout({ top, footer, children }: Readonly<FormLayoutProps>) {
  const card = useRef<HTMLElement>(null);
  useTouchFieldVisibility(card);
  return (
    <PageLayout top={top}>
      <FormCard ref={card} footer={footer}>
        {children}
      </FormCard>
    </PageLayout>
  );
}
