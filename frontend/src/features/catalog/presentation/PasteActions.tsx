import { useRef, type ReactNode, type RefObject } from 'react';
import { useActionFrame } from '../../../shared/ui/useActionFrame';

type PasteActionsProps = {
  ref?: RefObject<HTMLDivElement | null>;
  placement: 'form' | 'list' | 'pane' | 'beside';
  dockOnPhone: boolean;
  children: ReactNode;
};

export function PasteActions({ ref, placement, dockOnPhone, children }: Readonly<PasteActionsProps>) {
  const localFrame = useRef<HTMLDivElement>(null);
  const frame = ref ?? localFrame;
  useActionFrame(frame, dockOnPhone);
  return (
    <div ref={frame} data-placement={placement} data-dock-on-phone={dockOnPhone || undefined} className="paste-actions">
      {children}
    </div>
  );
}
