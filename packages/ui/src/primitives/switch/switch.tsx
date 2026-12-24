import { Switch as BaseSwitch } from "@base-ui/react/switch";
import { forwardRef, type ReactNode, useId } from "react";
import { cn } from "#utils";

export type SwitchSize = "sm" | "md";

export interface SwitchProps {
  id?: string;
  name?: string;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  label?: ReactNode;
  description?: string;
  disabled?: boolean;
  required?: boolean;
  size?: SwitchSize;
  "aria-label"?: string;
  className?: string;
}

export const Switch = forwardRef<HTMLButtonElement, SwitchProps>(function Switch(
  {
    id,
    name,
    checked,
    defaultChecked,
    onCheckedChange,
    label,
    description,
    disabled,
    required,
    size = "md",
    "aria-label": ariaLabel,
    className,
  },
  ref,
) {
  const generatedId = useId();
  const controlId = id ?? generatedId;

  return (
    <label
      htmlFor={controlId}
      className={cn(
        "inline-flex cursor-pointer items-center gap-2.5 select-none",
        disabled && "cursor-not-allowed opacity-50",
        className,
      )}
    >
      <BaseSwitch.Root
        ref={ref}
        id={controlId}
        name={name}
        checked={checked}
        defaultChecked={defaultChecked}
        onCheckedChange={(next) => onCheckedChange?.(Boolean(next))}
        disabled={disabled}
        required={required}
        aria-label={ariaLabel}
        className={cn(
          "relative inline-flex shrink-0 cursor-pointer items-center rounded-full bg-[var(--zay-fg-subtle,#e2e8f0)] p-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--zay-ring,#0f172a)] focus-visible:ring-offset-1 data-[checked]:bg-[var(--zay-primary,#0f172a)]",
          size === "sm" ? "h-5 w-9" : "h-6 w-11",
        )}
      >
        <BaseSwitch.Thumb
          className={cn(
            "pointer-events-none block rounded-full bg-[var(--zay-bg,#ffffff)] shadow-xs transition-transform",
            size === "sm"
              ? "h-4 w-4 data-[checked]:translate-x-4"
              : "h-5 w-5 data-[checked]:translate-x-5",
          )}
        />
      </BaseSwitch.Root>
      {(label || description) && (
        <span className="text-sm leading-snug text-[var(--zay-fg,#334155)]">
          {label && <span className="block">{label}</span>}
          {description && (
            <span className="block text-xs text-[var(--zay-fg-subtle,#94a3b8)]">{description}</span>
          )}
        </span>
      )}
    </label>
  );
});
