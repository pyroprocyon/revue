import type { SVGTextElementAttributes } from 'react';

const NO_TEXT = '\u00a0';

/**
 * Text of a drawing that can be absent. The page has :has() rules, so adding or removing any element or text node makes
 * the browser style the whole page again, on every step of a drag. This one stays in place, hidden.
 */
export function KeptText({ text, ...place }: Readonly<{ text?: string }> & SVGTextElementAttributes<SVGTextElement>) {
  return (
    <text {...place} visibility={text ? undefined : 'hidden'}>
      {text ?? NO_TEXT}
    </text>
  );
}
