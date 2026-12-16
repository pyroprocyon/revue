import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ReadActionButton } from '../../../shared/ui/InlineRetryPanel';
import { savesInside } from './useActionSheet';

it('keeps a dialog open for a running save but not for a read that retries', () => {
  const dialog = render(<ReadActionButton disabled onClick={() => {}} />);
  expect(savesInside(dialog.container)).toBe(false);

  dialog.rerender(<button type="button" aria-busy />);
  expect(savesInside(dialog.container)).toBe(true);
});
