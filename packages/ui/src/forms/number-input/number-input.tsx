import { NumberField as BaseNumberField } from "@base-ui/react/number-field";
import { IconMinus as Minus, IconPlus as Plus } from "@tabler/icons-react";
import { cn } from "#utils";

export interface NumberInputProps {
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean;
  id?: string;
  name?: string;
  placeholder?: string;
  "aria-label"?: string;
  className?: string;
  value?: number | null;
  defaultValue?: number;
  min?: number;
  max?: number;
  step?: number;
  onValueChange?: (value: number | null) => void;
}

export function NumberInput({
  disabled,
  required,
  invalid,
  id,
  name,
  placeholder,
  "aria-label": ariaLabel,
  className,
  value,
  defaultValue,
  min,
  max,
  step = 1,
  onValueChange,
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
        className="flex w-full items-center overflow-hidden rounded-xl bg-surface-subtle ring-1 ring-border focus-within:bg-surface focus-within:ring-2 focus-within:ring-ring data-[invalid]:ring-danger"
      >
        <BaseNumberField.Decrement
          aria-label="Decrease value"
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center text-fg-muted transition hover:bg-surface-muted hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Minus className="h-3.5 w-3.5" />
        </BaseNumberField.Decrement>
        <BaseNumberField.Input
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          placeholder={placeholder}
          className="h-9 w-full min-w-0 bg-transparent px-2 text-center text-sm text-fg tabular-nums outline-none placeholder:text-fg-subtle disabled:cursor-not-allowed disabled:opacity-50"
        />
        <BaseNumberField.Increment
          aria-label="Increase value"
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center text-fg-muted transition hover:bg-surface-muted hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
        </BaseNumberField.Increment>
      </BaseNumberField.Group>
    </BaseNumberField.Root>
  );
}
