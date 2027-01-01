import { Radio } from "@base-ui/react/radio";
import { RadioGroup as BaseRadioGroup } from "@base-ui/react/radio-group";
import { forwardRef, type ReactNode, useId } from "react";
import { cn } from "#utils";

export interface RadioGroupProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  name?: string;
  disabled?: boolean;
  required?: boolean;
  orientation?: "vertical" | "horizontal";
  "aria-label"?: string;
  className?: string;
  children: ReactNode;
}

export interface RadioGroupItemProps {
  value: string;
  id?: string;
  label?: ReactNode;
  description?: string;
  disabled?: boolean;
  className?: string;
}

export const RadioGroup = forwardRef<HTMLDivElement, RadioGroupProps>(function RadioGroup(
  {
    value,
    defaultValue,
    onValueChange,
    name,
    disabled,
    required,
    orientation = "vertical",
    "aria-label": ariaLabel,
    className,
    children,
  },
  ref,
) {
  return (
    <BaseRadioGroup
      ref={ref}
      value={value}
      defaultValue={defaultValue}
      onValueChange={(next) => {
        if (next !== null && next !== undefined) {
          onValueChange?.(String(next));
        }
      }}
      name={name}
      disabled={disabled}
      required={required}
      aria-label={ariaLabel}
      className={cn(
        "flex gap-2.5",
        orientation === "vertical" ? "flex-col" : "flex-row flex-wrap items-center gap-4",
        className,
      )}
    >
      {children}
    </BaseRadioGroup>
  );
});

export const RadioGroupItem = forwardRef<HTMLButtonElement, RadioGroupItemProps>(
  function RadioGroupItem({ value, id, label, description, disabled, className }, ref) {
    const generatedId = useId();
    const controlId = id ?? generatedId;

    return (
      <label
        htmlFor={controlId}
        className={cn(
          "inline-flex cursor-pointer items-start gap-2.5 select-none",
          disabled && "cursor-not-allowed opacity-50",
          className,
        )}
      >
        <Radio.Root
          ref={ref}
          id={controlId}
          value={value}
          disabled={disabled}
          className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-surface ring-1 ring-fg-subtle transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[checked]:ring-ring"
        >
          <Radio.Indicator className="h-2 w-2 rounded-full bg-primary" />
        </Radio.Root>
        {(label || description) && (
          <span className="text-sm leading-snug text-fg">
            {label && <span className="block">{label}</span>}
            {description && <span className="block text-xs text-fg-subtle">{description}</span>}
          </span>
        )}
      </label>
    );
  },
);
