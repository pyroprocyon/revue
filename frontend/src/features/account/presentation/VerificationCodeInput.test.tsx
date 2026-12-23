import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { VerificationCodeInput } from './VerificationCodeInput';

function Code({ start = '', readOnly = false }: { start?: string; readOnly?: boolean }) {
  const [digits, setDigits] = useState(start);
  return (
    <VerificationCodeInput
      aria-label="Code"
      data-digits={digits}
      readOnly={readOnly}
      digits={digits}
      onDigitsChange={setDigits}
    />
  );
}

const field = () => screen.getByLabelText<HTMLInputElement>('Code');

function typeSoThat(value: string, cursor: number) {
  field().focus();
  fireEvent.input(field(), { target: { value, selectionStart: cursor, selectionEnd: cursor } });
}

function paste(text: string) {
  return fireEvent.paste(field(), { clipboardData: { getData: () => text } });
}

describe('the code field', () => {
  it.each([
    ['1234', '1234'],
    ['12345', '1234 5'],
    ['1234-5678', '1234 5678'],
    ['1234 5678 9', '1234 5678'],
    ['Code: 12a34', '1234'],
  ])('keeps only the digits of %s and shows a gap after four', (typed, shown) => {
    render(<Code />);
    typeSoThat(typed, typed.length);
    expect(field().value).toBe(shown);
    expect(field().selectionStart).toBe(shown.length);
    expect(field().dataset['digits']).toBe(shown.replace(' ', ''));
  });

  it('leaves the cursor beside a digit corrected in the middle', () => {
    render(<Code start="12345678" />);
    typeSoThat('129 5678', 3);
    expect(field().value).toBe('1295 678');
    expect(field().selectionStart).toBe(3);

    typeSoThat('12495 678', 3);
    expect(field().value).toBe('1249 5678');
    expect(field().selectionStart).toBe(3);
  });

  it('deletes the digit after the gap with the Delete key', () => {
    render(<Code start="12345678" />);
    field().focus();
    const target = { value: '12345678', selectionStart: 4, selectionEnd: 4 };
    fireEvent.input(field(), { target, inputType: 'deleteContentForward' });
    expect(field().value).toBe('1234 678');
    expect(field().selectionStart).toBe(4);
  });

  it('replaces a wrong code with a whole pasted one', () => {
    render(<Code start="11111111" />);
    expect(paste(' 1234 5678\n')).toBe(false);
    expect(field().value).toBe('1234 5678');
  });

  it('finds the code when the learner pastes the whole email', () => {
    render(<Code />);
    paste(
      'Type this code in Revue. It works for 24 hours.\n\n85451012\n\nIf you didn’t ask for it, ignore this email.',
    );
    expect(field().value).toBe('8545 1012');
  });

  it('lets the browser insert a pasted part', () => {
    render(<Code start="1234" />);
    expect(paste('5678')).toBe(true);
  });

  it('ignores a paste while a request runs', () => {
    render(<Code start="11111111" readOnly />);
    paste('12345678');
    expect(field().value).toBe('1111 1111');
  });
});
