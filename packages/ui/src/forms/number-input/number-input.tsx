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
        className="flex w-full items-center overflow-hidden rounded-xl bg-slate-50 ring-1 ring-slate-900/10 focus-within:bg-white focus-within:ring-2 focus-within:ring-slate-900 data-[invalid]:ring-rose-500"
      >
        <BaseNumberField.Decrement
          aria-label="Decrease value"
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Minus className="h-3.5 w-3.5" />
        </BaseNumberField.Decrement>
        <BaseNumberField.Input
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          placeholder={placeholder}
          className="h-9 w-full min-w-0 bg-transparent px-2 text-center text-sm text-slate-900 tabular-nums outline-none placeholder:text-slate-400 disabled:cursor-not-allowed disabled:opacity-50"
        />
        <BaseNumberField.Increment
          aria-label="Increase value"
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" />
        </BaseNumberField.Increment>
      </BaseNumberField.Group>
    </BaseNumberField.Root>
  );
}
