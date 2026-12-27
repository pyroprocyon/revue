import { Check, type LucideIcon } from 'lucide-react';
import { useId, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react';

type SettingDisclosureProps = {
  icon: LucideIcon;
  label: string;
  labelId: string;
  value?: string;
  valueIsProblem?: boolean;
  valueIsDone?: boolean;
  /** Names what a tap does. Leave out while the row has no action, or while the open content has its own Cancel. */
  action?: string | false;
  actionStyle?: 'word' | 'pill';
  /** Leave out for a row whose tap runs an action instead of opening its content. */
  open?: boolean;
  unavailable?: boolean;
  className?: string;
  buttonRef?: Ref<HTMLButtonElement>;
  onPress: () => void;
  children?: ReactNode;
};

export function SettingDisclosure({
  icon: Icon,
  label,
  labelId,
  value,
  valueIsProblem = false,
  valueIsDone = false,
  action,
  actionStyle = 'word',
  open,
  unavailable = false,
  className = '',
  buttonRef,
  onPress,
  children,
}: Readonly<SettingDisclosureProps>) {
  const valueId = useId();
  const contentId = useId();
  const actionId = useId();
  const section = useRef<HTMLElement>(null);
  // An open or closed state already tells a screen reader what a press does. Without one, the action's name does.
  const description = [value && valueId, open === undefined && action && actionId].filter(Boolean).join(' ');
  const showWholeValue = open || actionStyle === 'pill';

  useLayoutEffect(() => {
    if (open) section.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open]);

  return (
    <section ref={section} aria-labelledby={labelId} className={`setting-disclosure ${className}`}>
      <h3>
        <button
          ref={buttonRef}
          type="button"
          aria-labelledby={labelId}
          aria-describedby={description || undefined}
          aria-expanded={open}
          aria-controls={open ? contentId : undefined}
          aria-disabled={unavailable}
          className={`setting-disclosure-row pressable rounded-card ${actionStyle === 'pill' ? 'setting-disclosure-notice' : ''}`}
          onClick={unavailable ? undefined : onPress}
        >
          <Icon aria-hidden="true" className="size-(--setting-icon-size) shrink-0 text-accent @max-[12rem]:hidden" />
          <span className="setting-disclosure-words">
            <span id={labelId} className="block">
              {label}
            </span>
            {value && (
              <span
                id={valueId}
                className={`text-label font-normal text-pretty wrap-anywhere ${showWholeValue ? 'block' : 'line-clamp-2'} ${valueIsProblem ? 'text-destructive' : 'text-muted'}`}
              >
                {valueIsDone && <Check aria-hidden="true" className="me-1 inline size-4 align-[-3px] text-success" />}
                {value}
              </span>
            )}
          </span>
          {action && (
            <span id={actionId} className={`setting-disclosure-${actionStyle}`}>
              {action}
            </span>
          )}
        </button>
      </h3>
      {open && (
        <div id={contentId} className="setting-disclosure-content">
          {children}
        </div>
      )}
    </section>
  );
}
