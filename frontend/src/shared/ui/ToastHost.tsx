import { useContext, useSyncExternalStore } from 'react';
import { InteractionPausedContext } from './FocusRequestContext';
import { toast } from './toast';
import ToastViewport from './ToastViewport';

export function ToastHost() {
  const entries = useSyncExternalStore(toast.subscribe, toast.getSnapshot);
  const paused = useContext(InteractionPausedContext);
  const latest = entries.at(-1);
  const visible = entries.filter((entry) => entry === latest || entry.message.keepActionVisible);
  return visible.length > 0 && <ToastViewport entries={visible} paused={paused} />;
}
