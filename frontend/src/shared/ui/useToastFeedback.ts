import { useEffect, useLayoutEffect, useRef } from 'react';
import { toast, type ToastMessage, type ToastTone } from './toast';

export function useToastFeedback(
  tone: ToastTone,
  title: string | null,
  options?: Omit<ToastMessage, 'tone' | 'title'> & { identity?: object },
) {
  const { detail, identity } = options ?? {};
  const focusTitle = options?.focusTitle;
  const keepVisible = options?.keepVisible;
  const dialog = options?.dialog;
  const label = options?.action?.label;
  const focus = options?.action?.focus;
  const { run } = options?.action ?? {};
  const action = useRef(run);
  useLayoutEffect(() => {
    action.current = run;
  }, [run]);
  useEffect(() => {
    if (title === null) return;
    return toast.show({
      tone,
      title,
      detail,
      focusTitle,
      keepVisible,
      dialog,
      action: label ? { label, focus, run: () => action.current?.() } : undefined,
    }).dismiss;
  }, [tone, title, detail, focusTitle, keepVisible, dialog, label, focus, identity]);
}
