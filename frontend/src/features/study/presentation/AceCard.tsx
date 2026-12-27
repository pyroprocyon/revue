import { countText } from '../../../shared/ui/cardCount';
import { aceFinish } from '../application/aces';
import { aceNoun } from './acePresentation';
import { GemHeart } from './GemHeart';

/** `note` is the small line under the number, such as the day the learner reached it. */
export function AceCard({ aces, note }: Readonly<{ aces: number; note?: string }>) {
  const finish = aceFinish(aces);
  return (
    <div className="ace-card" data-finish={finish} data-long-number={aces >= 10_000 || undefined}>
      <GemHeart finish={finish} />
      <CardMotionParts corner={aces < 1000 ? String(aces) : `${aces / 1000}k`} />
      <span className="ace-card-front">
        <b>{countText(aces)}</b>
        <span>{aceNoun(aces)}</span>
        {note && <time>{note}</time>}
      </span>
    </div>
  );
}

/** The shelf's hand moves and fades these. */
export function CardMotionParts({ corner }: Readonly<{ corner: string }>) {
  return (
    <>
      <span className="ace-card-light" />
      <span className="ace-card-shade" />
      <span className="ace-card-left">{corner}</span>
      <span className="ace-card-right">{corner}</span>
    </>
  );
}
