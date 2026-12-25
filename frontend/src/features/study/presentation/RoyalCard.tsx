import type { ReactNode } from 'react';
import { countText } from '../../../shared/ui/cardCount';
import { CardMotionParts } from './AceCard';
import { aceCountText, ROYALS, type Royal } from './acePresentation';
import { KingFace } from './KingFace';
import { QueenFace } from './QueenFace';

const DRAWINGS = { queen: { corner: 'Q', Face: QueenFace }, king: { corner: 'K', Face: KingFace } } as const;

type RoyalCardProps = Readonly<{ who: Royal; hasCome: boolean; children?: ReactNode }>;

/** The Queen's or the King's card. It is dimmed until they come. */
export function RoyalCard({ who, hasCome, children }: RoyalCardProps) {
  const { corner, Face } = DRAWINGS[who];
  return (
    <div className="ace-card royal-card" data-finish={who} data-has-come={hasCome || undefined}>
      <span className="royal-rim">
        <span className="royal-rim-colors" />
        <span className="royal-rim-cut" />
        <span className="royal-rim-cut" />
      </span>
      <span className="royal-portrait">
        <Face />
      </span>
      <CardMotionParts corner={corner} />
      <div className="ace-card-front">{children}</div>
    </div>
  );
}

/** On Wins. Before they come, the card counts the learner's Aces. */
export function CountingRoyalCard({
  who,
  aces,
  hasCome,
}: Omit<RoyalCardProps, 'children'> & Readonly<{ aces: number }>) {
  const { comesAt } = ROYALS[who];
  return (
    <RoyalCard who={who} hasCome={hasCome}>
      <p className="royal-count">{countText(hasCome ? comesAt : aces)}</p>
      {!hasCome && <Progress share={aces / comesAt} />}
      <p className="royal-words">{hasCome ? 'Aces' : `of ${aceCountText(comesAt)}`}</p>
    </RoyalCard>
  );
}

function Progress({ share }: Readonly<{ share: number }>) {
  return (
    <div className="royal-progress">
      <span style={{ width: `${100 * share}%` }} />
    </div>
  );
}
