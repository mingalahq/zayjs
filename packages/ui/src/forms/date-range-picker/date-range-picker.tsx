import { Field as BaseField } from "@base-ui/react/field";
import { useState } from "react";
import { cn } from "#utils";
import { DatePicker } from "../date-picker/date-picker.js";

export interface DateRangeValue {
  from?: string;
  to?: string;
}

export interface DateRangePickerProps {
  value?: DateRangeValue;
  defaultValue?: DateRangeValue;
  onValueChange?: (range: DateRangeValue) => void;
  fromLabel?: string;
  toLabel?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
}

export function DateRangePicker({
  value,
  defaultValue,
  onValueChange,
  fromLabel = "Start date",
  toLabel = "End date",
  disabled,
  invalid,
  className,
}: DateRangePickerProps) {
  const [internal, setInternal] = useState<DateRangeValue>(defaultValue ?? {});
  const current = value ?? internal;

  const update = (next: DateRangeValue) => {
    if (value === undefined) {
      setInternal(next);
    }

    onValueChange?.(next);
  };

  // A `Field` supports one control, so each input gets its own scope to keep its id unique.
  return (
    <div className={cn("flex flex-col gap-2 sm:flex-row sm:items-center", className)}>
      <BaseField.Root className="w-full min-w-0">
        <DatePicker
          aria-label={fromLabel}
          value={current.from ?? ""}
          max={current.to || undefined}
          disabled={disabled}
          invalid={invalid}
          onValueChange={(from) => update({ ...current, from })}
        />
      </BaseField.Root>
      <span
        aria-hidden="true"
        className="hidden text-xs text-[var(--zay-fg-subtle,#94a3b8)] sm:inline"
      >
        →
      </span>
      <BaseField.Root className="w-full min-w-0">
        <DatePicker
          aria-label={toLabel}
          value={current.to ?? ""}
          min={current.from || undefined}
          disabled={disabled}
          invalid={invalid}
          onValueChange={(to) => update({ ...current, to })}
        />
      </BaseField.Root>
    </div>
  );
}
