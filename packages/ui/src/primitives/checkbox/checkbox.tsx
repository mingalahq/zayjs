import { Checkbox as BaseCheckbox } from "@base-ui/react/checkbox";
import { IconCheck as Check, IconMinus as Minus } from "@tabler/icons-react";
import { forwardRef, type ReactNode, useId } from "react";
import { cn } from "#utils";

export interface CheckboxProps {
  id?: string;
  name?: string;
  value?: string;
  checked?: boolean;
  defaultChecked?: boolean;
  indeterminate?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  label?: ReactNode;
  description?: string;
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean;
  "aria-label"?: string;
  className?: string;
}

export const Checkbox = forwardRef<HTMLButtonElement, CheckboxProps>(function Checkbox(
  {
    id,
    name,
    value,
    checked,
    defaultChecked,
    indeterminate,
    onCheckedChange,
    label,
    description,
    disabled,
    required,
    invalid,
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
        "inline-flex cursor-pointer items-start gap-2.5 select-none",
        disabled && "cursor-not-allowed opacity-50",
        className,
      )}
    >
      <BaseCheckbox.Root
        ref={ref}
        id={controlId}
        name={name}
        value={value}
        checked={checked}
        defaultChecked={defaultChecked}
        indeterminate={indeterminate}
        onCheckedChange={(next) => onCheckedChange?.(Boolean(next))}
        disabled={disabled}
        required={required}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        data-invalid={invalid ? "" : undefined}
        className={cn(
          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-md bg-white ring-1 ring-slate-300 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 data-[checked]:bg-slate-900 data-[checked]:ring-slate-900 data-[indeterminate]:bg-slate-900 data-[indeterminate]:ring-slate-900 data-[invalid]:ring-rose-500",
        )}
      >
        <BaseCheckbox.Indicator
          keepMounted={false}
          className="flex items-center justify-center text-white"
        >
          {indeterminate ? (
            <Minus className="h-3 w-3 stroke-[2.5]" />
          ) : (
            <Check className="h-3 w-3 stroke-[2.5]" />
          )}
        </BaseCheckbox.Indicator>
      </BaseCheckbox.Root>
      {(label || description) && (
        <span className="text-sm leading-snug text-slate-700">
          {label && <span className="block">{label}</span>}
          {description && <span className="block text-xs text-slate-400">{description}</span>}
        </span>
      )}
    </label>
  );
});

export { BaseCheckbox };
