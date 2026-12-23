import { useId } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { countText } from '../../../shared/ui/cardCount';
import { HEART_BACK_CARD, HEART_FRONT_CARD, HEART_VIEW_BOX } from '../../../shared/ui/heartShape';
import { aceFinish, type AceMilestone, type Aces } from '../application/aces';
import { aceCountText, aceNoun, reachedOnText } from './acePresentation';
import { useAceHand } from './useAceHand';

/** The milestones as a hand of cards on a shelf. The buttons, the arrow keys and a list say in words what it shows. */
export function AceShelf({ aces, nameplate }: Readonly<{ aces: Aces; nameplate: string | null }>) {
  const { milestones } = aces;
  const { shelfRef, front, show } = useAceHand(milestones.length);
  const milestoneText = ({ aces: number, reachedOn }: AceMilestone) =>
    `${aceCountText(number)}, ${reachedOnText(reachedOn, aces)}`;
  const inFront = milestones[front.index];
  const hasSeveral = milestones.length > 1;
  return (
    <section ref={shelfRef} aria-label="Milestones" className="ace-shelf">
      <div aria-hidden="true" className="ace-hand" data-still={!hasSeveral || undefined}>
        {milestones.length === 0 && <EmptyPlace />}
        {milestones.map((milestone) => (
          <AceCard key={milestone.aces} milestone={milestone} reachedOn={reachedOnText(milestone.reachedOn, aces)} />
        ))}
      </div>
      <div className="ace-plank" data-bare={nameplate === null || undefined}>
        {hasSeveral && (
          <button
            type="button"
            aria-label="Earlier milestone"
            aria-disabled={front.index === 0}
            onClick={() => show(front.index - 1)}
          >
            <ChevronLeft aria-hidden="true" className="size-5" />
          </button>
        )}
        {nameplate !== null && <p>{nameplate}</p>}
        {hasSeveral && (
          <button
            type="button"
            aria-label="Later milestone"
            aria-disabled={front.index === milestones.length - 1}
            onClick={() => show(front.index + 1)}
          >
            <ChevronRight aria-hidden="true" className="size-5" />
          </button>
        )}
      </div>
      <p aria-live="polite" className="sr-only">
        {front.moved && inFront && milestoneText(inFront)}
      </p>
      {milestones.length > 0 && (
        <ul className="sr-only">
          {milestones.map((milestone) => (
            <li key={milestone.aces}>{milestoneText(milestone)}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function EmptyPlace() {
  return (
    <div className="ace-card ace-card-empty">
      <AceHeart />
      <CardMotionParts corner="" />
      <span className="ace-card-front">
        <span>Your first Ace goes here</span>
      </span>
    </div>
  );
}

function AceCard({ milestone: { aces }, reachedOn }: Readonly<{ milestone: AceMilestone; reachedOn: string }>) {
  const finish = aceFinish(aces);
  return (
    <div className="ace-card" data-finish={finish} data-long-number={aces >= 10_000 || undefined}>
      <AceHeart inEveryColor={finish === 'spectrum'} />
      <CardMotionParts corner={aces < 1000 ? String(aces) : `${aces / 1000}k`} />
      <span className="ace-card-front">
        <b>{countText(aces)}</b>
        <span>{aceNoun(aces)}</span>
        <time>{reachedOn}</time>
      </span>
    </div>
  );
}

function CardMotionParts({ corner }: Readonly<{ corner: string }>) {
  return (
    <>
      <span className="ace-card-light" />
      <span className="ace-card-shade" />
      <span className="ace-card-left">{corner}</span>
      <span className="ace-card-right">{corner}</span>
    </>
  );
}

function AceHeart({ inEveryColor = false }: Readonly<{ inEveryColor?: boolean }>) {
  const id = useId();
  return (
    <svg
      aria-hidden="true"
      viewBox={HEART_VIEW_BOX}
      className="ace-heart"
      fill={inEveryColor ? `url(#${id})` : 'currentColor'}
      data-every-color={inEveryColor || undefined}
    >
      {inEveryColor && (
        <linearGradient id={id} x2="1" y2="1">
          <stop stopColor="var(--ace-spectrum-cyan)" />
          <stop offset=".3" stopColor="var(--ace-spectrum-violet)" />
          <stop offset=".55" stopColor="var(--ace-spectrum-pink)" />
          <stop offset=".78" stopColor="var(--ace-spectrum-amber)" />
          <stop offset="1" stopColor="var(--ace-spectrum-green)" />
        </linearGradient>
      )}
      <path {...HEART_BACK_CARD} opacity=".72" />
      <path {...HEART_FRONT_CARD} />
    </svg>
  );
}
