import type { KeyboardEvent } from 'react';
import { textButton } from '../../../shared/ui/buttonStyles';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { CountedWait } from './recoveryEmailProblems';
import type { NextCode } from './useNextCode';

type ResendCodeProps = {
  nextCode: NextCode;
  sending: boolean;
  unavailable: boolean;
  onSend: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
};

export function ResendCode({ nextCode, sending, unavailable, onSend, onKeyDown }: Readonly<ResendCodeProps>) {
  return (
    <div className="-my-2 flex flex-wrap items-center justify-between gap-x-3 text-label text-muted">
      <span>No email? Check spam.</span>
      {nextCode.shortWaitLabel ? (
        <span className="ms-auto flex min-h-target items-center">
          <span>
            Send again <CountedWait>{nextCode.shortWaitLabel}</CountedWait>
          </span>
        </span>
      ) : (
        <FocusKeepingButton
          className={`${textButton} -me-2 ms-auto max-w-full shrink! aria-disabled:text-muted`}
          unavailable={unavailable}
          onClick={onSend}
          onKeyDown={onKeyDown}
        >
          {sending ? 'Sending…' : 'Send a new code'}
        </FocusKeepingButton>
      )}
    </div>
  );
}
