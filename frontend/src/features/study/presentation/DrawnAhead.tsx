import './drawn-ahead.css';
import { useReducer, useRef, type ReactNode } from 'react';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { useDrawn, useRest } from './drawnAheadTiming';

/** `rare` waits for a longer rest, because most students never get there. */
export type Drawing = Readonly<{ name: string; content: ReactNode; rare?: boolean }>;

const ignoreFocus = () => undefined;
const drawnThisVisit = new Set<string>();

/** Draws each part once a visit, one after another and unseen, while the student reads. */
export function DrawnAhead({ drawings }: Readonly<{ drawings: readonly Drawing[] }>) {
  const page = useRef(document.body);
  const [, showNext] = useReducer((count: number) => count + 1, 0);
  const next = drawings.find(({ name }) => !drawnThisVisit.has(name));
  const rest = useRest(page, 'page', next !== undefined);
  const drawing = rest === 'long' || (rest === 'short' && !next?.rare) ? next : undefined;
  useDrawn(drawing?.name, (name) => {
    drawnThisVisit.add(name);
    showNext();
  });
  if (!drawing) return null;
  return (
    <FocusRequestContext value={ignoreFocus}>
      <div key={drawing.name} inert aria-hidden="true" className="drawn-ahead" data-drawing={drawing.name}>
        {drawing.content}
      </div>
    </FocusRequestContext>
  );
}
