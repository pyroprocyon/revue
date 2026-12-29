import { memo, useId, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import { countText } from '../../../shared/ui/cardCount';
import { CardMotionParts } from './AceCard';
import { aceCountText, type Royal } from './acePresentation';
import { KingFace } from './KingFace';
import { QueenFace } from './QueenFace';
import { RoyalFoil, RoyalSparkles } from './RoyalFoil';

const DRAWINGS = { queen: { corner: 'Q', Face: QueenFace }, king: { corner: 'K', Face: KingFace } } as const;

type PaintProps = Readonly<{ paintId: string }>;

/**
 * What the Queen or the King wears the second time. `Scene` also holds the paints for the hair, the crown and its band,
 * with the ids that `paintsOf` names.
 */
export type RoyalLook = Readonly<{
  name: 'moon' | 'sun';
  Scene: ComponentType<PaintProps>;
  Foreground: ComponentType;
  Stone: ComponentType;
}>;

type RoyalCardProps = Readonly<{ who: Royal; look?: RoyalLook; hasCome: boolean; children?: ReactNode }>;

function paintsOf(paintId: string) {
  return {
    '--look-hair': `url(#${paintId}hair)`,
    '--look-crown': `url(#${paintId}crown)`,
    '--look-band': `url(#${paintId}band)`,
  } as CSSProperties;
}

/** The Queen's or the King's card. It is dimmed until they come. */
export const RoyalCard = memo(function RoyalCard({ who, look, hasCome, children }: RoyalCardProps) {
  const { corner, Face } = DRAWINGS[who];
  const rainbowId = useId();
  const paintId = useId();
  const foil = { who, rainbowId, hasWords: children !== undefined };
  return (
    <div
      className="ace-card royal-card"
      data-finish={who}
      data-look={look?.name}
      data-has-come={hasCome || undefined}
      style={look && paintsOf(paintId)}
    >
      <span className="royal-rim">
        <span className="royal-rim-colors" />
        <span className="royal-rim-cut" />
        <span className="royal-rim-cut" />
      </span>
      {hasCome && (
        <RoyalFoil
          {...foil}
          scene={look && <look.Scene paintId={paintId} />}
          foreground={look && <look.Foreground />}
        />
      )}
      {hasCome && <RoyalSparkles {...foil} place="behind" />}
      <span className="royal-portrait">
        <Face rainbowId={hasCome ? rainbowId : undefined} stone={look && <look.Stone />} />
      </span>
      {hasCome && <RoyalSparkles {...foil} place="over" />}
      <CardMotionParts corner={corner} />
      <div className="ace-card-front">{children}</div>
    </div>
  );
});

/** On Wins. Before they come, the card counts the learner's Aces. */
export const CountingRoyalCard = memo(function CountingRoyalCard({
  who,
  look,
  comesAt,
  aces,
  hasCome,
}: Omit<RoyalCardProps, 'children'> & Readonly<{ comesAt: number; aces: number }>) {
  const count = countText(hasCome ? comesAt : aces);
  return (
    <RoyalCard who={who} look={look} hasCome={hasCome}>
      <p className="royal-count" data-count={count}>
        {count}
      </p>
      {!hasCome && <Progress share={aces / comesAt} />}
      <p className="royal-words">{hasCome ? 'Aces' : `of ${aceCountText(comesAt)}`}</p>
    </RoyalCard>
  );
});

function Progress({ share }: Readonly<{ share: number }>) {
  return (
    <div className="royal-progress">
      <span style={{ width: `${100 * share}%` }} />
    </div>
  );
}
