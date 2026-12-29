import type { LucideIcon } from 'lucide-react';

const TONES = { accent: 'bg-accent-soft text-accent', problem: 'bg-highlight-soft text-destructive' };

export type IconTileTone = keyof typeof TONES;

export function IconTile({ icon: Icon, tone = 'accent' }: Readonly<{ icon: LucideIcon; tone?: IconTileTone }>) {
  return (
    <span className={`message-icon icon-tile grid shrink-0 place-items-center ${TONES[tone]}`}>
      <Icon aria-hidden="true" />
    </span>
  );
}
