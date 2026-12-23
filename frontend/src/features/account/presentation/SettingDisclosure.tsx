import { Check, ChevronDown, type LucideIcon } from 'lucide-react';
import { useId, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react';

type SettingDisclosureProps = {
  icon: LucideIcon;
  label: string;
  labelId: string;
  value?: string;
  valueIsProblem?: boolean;
  valueIsDone?: boolean;
  hint?: string;
  hintId?: string;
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
  hint,
  hintId,
  open,
  unavailable = false,
  className = '',
  buttonRef,
  onPress,
  children,
}: Readonly<SettingDisclosureProps>) {
  const valueId = useId();
  const contentId = useId();
  const section = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    if (open) section.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open]);

  return (
    <section ref={section} aria-labelledby={labelId} className={`setting-disclosure ${className}`}>
      <h2>
        <button
          ref={buttonRef}
          type="button"
          aria-labelledby={labelId}
          aria-describedby={value ? valueId : undefined}
          aria-expanded={open}
          aria-controls={open ? contentId : undefined}
          aria-disabled={unavailable}
          className="setting-disclosure-row pressable rounded-card"
          onClick={unavailable ? undefined : onPress}
        >
          <Icon aria-hidden="true" className="size-(--setting-icon-size) shrink-0 text-accent @max-[12rem]:hidden" />
          <span className="min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 @min-[20rem]:flex">
            <span id={labelId} className="block">
              {label}
            </span>
            {value && (
              <span
                id={valueId}
                className={`max-w-full text-label font-normal wrap-anywhere ${open ? 'block' : 'line-clamp-2'} ${valueIsProblem ? 'text-destructive' : 'text-muted'}`}
              >
                {valueIsDone && <Check aria-hidden="true" className="me-1 inline size-4 align-[-3px] text-success" />}
                {value}
              </span>
            )}
          </span>
          {open !== undefined && (
            <ChevronDown aria-hidden="true" className={`size-4 shrink-0 text-muted ${open ? 'rotate-180' : ''}`} />
          )}
        </button>
      </h2>
      {open && (
        <div id={contentId} className={`setting-disclosure-content ${hint ? 'setting-disclosure-choice' : ''}`}>
          {hint && (
            <p id={hintId} className="text-label text-muted">
              {hint}
            </p>
          )}
          {children}
        </div>
      )}
    </section>
  );
}
