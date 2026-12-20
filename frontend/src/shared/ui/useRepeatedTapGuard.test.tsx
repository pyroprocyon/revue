import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it } from 'vitest';
import { useRepeatedTapGuard } from './useRepeatedTapGuard';

function MovingAnswers({ onPick }: Readonly<{ onPick: (answer: string) => void }>) {
  const [answers, setAnswers] = useState(['Badly', 'Well']);
  const pick = (answer: string) => {
    onPick(answer);
    setAnswers(['Well']);
  };
  return (
    <div {...useRepeatedTapGuard(answers.join(' '))}>
      {answers.map((answer) => (
        <button key={answer} type="button" onClick={() => pick(answer)}>
          {answer}
        </button>
      ))}
    </div>
  );
}

function tap(name: string, clientY: number) {
  const button = screen.getByRole('button', { name });
  fireEvent.pointerDown(button, { pointerType: 'touch' });
  const movesFocus = fireEvent.mouseDown(button, { detail: 1, clientY });
  fireEvent.click(button, { detail: 1, clientY });
  return movesFocus;
}

it.each([
  { second: 'in the same place at once', clientY: 0, wait: 0, picks: ['Badly'] },
  { second: 'farther away', clientY: 60, wait: 0, picks: ['Badly', 'Well'] },
  { second: 'in the same place later', clientY: 0, wait: 500, picks: ['Badly', 'Well'] },
])('after a tap that moves the answers, a second tap $second picks $picks', async ({ clientY, wait, picks }) => {
  const picked: string[] = [];
  render(<MovingAnswers onPick={(answer) => picked.push(answer)} />);
  tap('Badly', 0);
  await new Promise((resolve) => setTimeout(resolve, wait));
  const movesFocus = tap('Well', clientY);
  expect(picked).toEqual(picks);
  expect(movesFocus).toBe(picks.length > 1);
});
