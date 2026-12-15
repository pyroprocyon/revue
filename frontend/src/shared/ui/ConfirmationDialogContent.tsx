import type { ReactNode } from 'react';
import { ConfirmationList } from './ConfirmationList';
import { FocusKeepingButton } from './FocusKeepingButton';
import { keepChoiceButton } from './buttonStyles';

type ConfirmationDialogContentProps = Readonly<{
  title: string;
  titleId: string;
  description: string;
  descriptionId: string;
  items: ReactNode;
  cancel: Readonly<{ label: string; onClick: () => void; disabled: boolean }>;
  confirmAction: ReactNode;
  density?: 'standard' | 'compact';
  fillActions?: boolean;
  busy?: boolean;
  children?: ReactNode;
}>;

export function ConfirmationDialogContent({
  title,
  titleId,
  description,
  descriptionId,
  items,
  cancel,
  confirmAction,
  density = 'standard',
  fillActions,
  busy,
  children,
}: ConfirmationDialogContentProps) {
  const compact = density === 'compact';

  return (
    <>
      <h2 id={titleId} className={compact ? 'text-body font-bold' : 'text-section font-bold tracking-tight'}>
        {title}
      </h2>
      <p id={descriptionId} className={`${compact ? 'mt-1 text-support' : 'mt-2 text-body'} text-muted`}>
        {description}
      </p>
      <ConfirmationList variant={compact ? 'card' : 'collection'}>{items}</ConfirmationList>
      {children}
      <div
        className="confirmation-actions dialog-frame-footer bulk-action-footer flex flex-wrap justify-end gap-2"
        data-confirmation-fill-actions={fillActions}
        aria-busy={busy}
      >
        <FocusKeepingButton
          data-deck-dialog-focus=""
          unavailable={cancel.disabled}
          className={keepChoiceButton}
          onClick={cancel.onClick}
        >
          {cancel.label}
        </FocusKeepingButton>
        {confirmAction}
      </div>
    </>
  );
}
