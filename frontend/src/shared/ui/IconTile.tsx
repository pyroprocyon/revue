import type { LucideIcon } from 'lucide-react';

const TONES = { accent: 'bg-accent-soft text-accent', problem: 'bg-highlight-soft text-destructive' };

export type IconTileTone = keyof typeof TONES;

export function IconTile({ icon: Icon, tone = 'accent' }: Readonly<{ icon: LucideIcon; tone?: IconTileTone }>) {
  return (
    <span className={`mb-4 rounded-control p-[12px] ${TONES[tone]}`}>
      <Icon aria-hidden="true" className="size-[min(1.5rem,24px)]" />
    </span>
  );
}
