import { NumberField as BaseNumberField } from "@base-ui/react/number-field";
import { IconMinus as Minus, IconPlus as Plus } from "@tabler/icons-react";
import { cn } from "#utils";

export interface NumberInputProps {
  id?: string;
  name?: string;
  value?: number | null;
  defaultValue?: number;
  onValueChange?: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean;
  placeholder?: string;
  "aria-label"?: string;
  className?: string;
}

export function NumberInput({
  id,
  name,
  value,
  defaultValue,
  onValueChange,
  min,
  max,
  step = 1,
  disabled,
  required,
  invalid,
  placeholder,
  "aria-label": ariaLabel,
  className,
}: NumberInputProps) {
  return (
    <BaseNumberField.Root
      id={id}
      name={name}
      value={value}
      defaultValue={defaultValue}
      onValueChange={(next) => onValueChange?.(next)}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      required={required}
      className={cn("inline-flex w-full items-center", className)}
    >
      <BaseNumberField.Group
        data-invalid={invalid ? "" : undefined}
        className="flex w-full items-center overflow-hidden rounded-xl bg-[var(--zay-bg-subtle,#f8fafc)] ring-1 ring-[var(--zay-border,rgba(15,23,42,0.1))] focus-within:bg-[var(--zay-bg,#ffffff)] focus-within:ring-2 focus-within:ring-[var(--zay-ring,#0f172a)] data-[invalid]:ring-[var(--zay-danger,#f43f5e)]"
      >
        <BaseNumberField.Decrement
          aria-label="Decrease value"
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center text-[var(--zay-fg-muted,#64748b)] transition hover:bg-[var(--zay-bg-muted,#f1f5f9)] hover:text-[var(--zay-fg,#0f172a)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Minus className="h-3.5 w-3.5" />
        </BaseNumberField.Decrement>
        <BaseNumberField.Input
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          placeholder={placeholder}
          className="h-9 w-full min-w-0 bg-transparent px-2 text-center text-sm text-[var(--zay-fg,#0f172a)] tabular-nums outline-none placeholder:text-[var(--zay-fg-subtle,#94a3b8)] disabled:cursor-not-allowed disabled:opacity-50"
        />
        <BaseNumberField.Increment
          aria-label="Increase value"
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center text-[var(--zay-fg-muted,#64748b)] transition hover:bg-[var(--zay-bg-muted,#f1f5f9)] hover:text-[var(--zay-fg,#0f172a)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
        </BaseNumberField.Increment>
      </BaseNumberField.Group>
    </BaseNumberField.Root>
  );
}
