import { Input as BaseInput } from "@base-ui/react/input";
import { Popover as BasePopover } from "@base-ui/react/popover";
import {
  IconCalendar as Calendar,
  IconChevronLeft as ChevronLeft,
  IconChevronRight as ChevronRight,
  IconX as X,
} from "@tabler/icons-react";
import {
  type FocusEvent,
  forwardRef,
  type InputHTMLAttributes,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { CONTROL_BASE_CLASSES, getInvalidProps, getLabelProps } from "#primitives/input/input";
import { cn } from "#utils";
import { CalendarGrid } from "./calendar-grid.js";
import {
  buildCalendarDays,
  createLocalDate,
  type DatePickerMode,
  formatDateValue,
  isDateValueInvalid,
  isSupportedYear,
  MONTHS,
  normalizeHours,
  normalizeMinutes,
  type ParsedDateTime,
  parseDateValue,
  toDayKey,
} from "./date-value.js";
import { TimeControls } from "./time-controls.js";

export interface DatePickerProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    "type" | "value" | "defaultValue" | "onChange"
  > {
  mode?: DatePickerMode;
  /** Controlled value as `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`. */
  value?: string;
  defaultValue?: string;
  /**
   * Receives the raw text while typing, including incomplete or out-of-range dates.
   * Such text marks the field invalid once it loses focus.
   */
  onValueChange?: (value: string) => void;
  /** Earliest selectable day, as `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`. */
  min?: string;
  /** Latest selectable day, as `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm`. */
  max?: string;
  invalid?: boolean;
}

const NAV_BUTTON_CLASSES =
  "flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--zay-fg-muted,#475569)] transition hover:bg-[var(--zay-bg-muted,#f1f5f9)] hover:text-[var(--zay-fg,#0f172a)]";

const FOOTER_BUTTON_CLASSES =
  "cursor-pointer rounded-lg px-2 py-1 text-xs font-medium text-[var(--zay-fg-muted,#475569)] transition hover:bg-[var(--zay-bg-muted,#f1f5f9)] hover:text-[var(--zay-fg,#0f172a)]";

const DEFAULT_TIME: Pick<ParsedDateTime, "hours" | "minutes"> = { hours: 9, minutes: 0 };

const MODE_LABELS: Record<
  DatePickerMode,
  { placeholder: string; triggerLabel: string; popupLabel: string }
> = {
  date: {
    placeholder: "YYYY-MM-DD",
    triggerLabel: "Open date picker",
    popupLabel: "Choose date",
  },
  datetime: {
    placeholder: "YYYY-MM-DD HH:mm",
    triggerLabel: "Open date and time picker",
    popupLabel: "Choose date and time",
  },
};

function isAriaInvalidProp(invalid: boolean | undefined, ariaInvalid: unknown): boolean {
  return Boolean(invalid || ariaInvalid === true || ariaInvalid === "true");
}

function toDayKeyOrNull(rawValue: string | undefined): string | null {
  const parsedValue = parseDateValue(rawValue);

  return parsedValue ? toDayKey(parsedValue.year, parsedValue.month, parsedValue.day) : null;
}

function isDayKeyOutOfRange(
  dayKey: string,
  minDayKey: string | null,
  maxDayKey: string | null,
): boolean {
  return (minDayKey !== null && dayKey < minDayKey) || (maxDayKey !== null && dayKey > maxDayKey);
}

function resolveDefaultDay(
  today: Pick<ParsedDateTime, "year" | "month" | "day">,
  todayKey: string,
  minDayKey: string | null,
  maxDayKey: string | null,
): Pick<ParsedDateTime, "year" | "month" | "day"> {
  if (minDayKey !== null && todayKey < minDayKey) {
    return parseDateValue(minDayKey) ?? today;
  }

  if (maxDayKey !== null && todayKey > maxDayKey) {
    return parseDateValue(maxDayKey) ?? today;
  }

  return today;
}

export const DatePicker = forwardRef<HTMLInputElement, DatePickerProps>(function DatePicker(
  {
    mode = "date",
    className,
    value,
    defaultValue,
    onValueChange,
    min,
    max,
    disabled,
    readOnly,
    onBlur,
    placeholder,
    invalid,
    "aria-invalid": ariaInvalid,
    ...props
  },
  ref,
) {
  const inputRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => inputRef.current as HTMLInputElement, []);
  const [hasBlurred, setHasBlurred] = useState(false);
  const isLocked = Boolean(disabled || readOnly);
  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState(defaultValue ?? "");
  const currentValue = isControlled ? value : internalValue;

  const parsed = useMemo(() => parseDateValue(currentValue), [currentValue]);
  const now = new Date();
  const today = {
    year: now.getFullYear(),
    month: now.getMonth(),
    day: now.getDate(),
    hours: now.getHours(),
    minutes: now.getMinutes(),
  };

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(parsed?.year ?? today.year);
  const [viewMonth, setViewMonth] = useState(parsed?.month ?? today.month);

  useEffect(() => {
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
    }
  }, [parsed]);

  const minDayKey = useMemo(() => toDayKeyOrNull(min), [min]);
  const maxDayKey = useMemo(() => toDayKeyOrNull(max), [max]);

  const isInvalid =
    isAriaInvalidProp(invalid, ariaInvalid) ||
    (hasBlurred && isDateValueInvalid(currentValue, minDayKey, maxDayKey));

  const emitValue = (next: string) => {
    if (!isControlled) {
      setInternalValue(next);
    }

    onValueChange?.(next);
  };

  const days = useMemo(() => buildCalendarDays(viewYear, viewMonth), [viewYear, viewMonth]);
  const selectedKey = parsed ? toDayKey(parsed.year, parsed.month, parsed.day) : null;
  const todayKey = toDayKey(today.year, today.month, today.day);

  const selectedHours = parsed?.hours ?? DEFAULT_TIME.hours;
  const selectedMinutes = parsed?.minutes ?? DEFAULT_TIME.minutes;

  const closeIfDateMode = () => {
    if (mode === "date") {
      setOpen(false);
    }
  };

  const shiftMonth = (delta: number) => {
    const next = createLocalDate(viewYear, viewMonth + delta, 1);

    if (!isSupportedYear(next.getFullYear())) {
      return;
    }

    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const selectDay = (year: number, month: number, day: number) => {
    emitValue(
      formatDateValue({ year, month, day, hours: selectedHours, minutes: selectedMinutes }, mode),
    );
    setViewYear(year);
    setViewMonth(month);
    closeIfDateMode();
  };

  const updateTime = (hours: number, minutes: number) => {
    const base = parsed ?? resolveDefaultDay(today, todayKey, minDayKey, maxDayKey);
    emitValue(
      formatDateValue(
        {
          year: base.year,
          month: base.month,
          day: base.day,
          hours: normalizeHours(hours),
          minutes: normalizeMinutes(minutes),
        },
        "datetime",
      ),
    );
  };

  const isTodayOutOfRange = isDayKeyOutOfRange(todayKey, minDayKey, maxDayKey);

  const setTodayOrNow = () => {
    if (isTodayOutOfRange) {
      return;
    }

    const now = new Date();
    const next: ParsedDateTime = {
      year: now.getFullYear(),
      month: now.getMonth(),
      day: now.getDate(),
      hours: now.getHours(),
      minutes: now.getMinutes(),
    };
    emitValue(formatDateValue(next, mode));
    setViewYear(next.year);
    setViewMonth(next.month);
    closeIfDateMode();
  };

  const clearValue = () => {
    emitValue("");
  };

  const clearFromInput = () => {
    clearValue();
    inputRef.current?.focus();
  };

  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    setHasBlurred(true);
    onBlur?.(event);
  };

  const modeLabels = MODE_LABELS[mode];

  return (
    <BasePopover.Root open={open} onOpenChange={(nextOpen) => !isLocked && setOpen(nextOpen)}>
      <div className="relative flex w-full items-center">
        <BaseInput
          ref={inputRef}
          type="text"
          value={currentValue}
          disabled={disabled}
          placeholder={placeholder ?? modeLabels.placeholder}
          readOnly={readOnly}
          onChange={(event) => {
            setHasBlurred(false);
            emitValue(event.target.value);
          }}
          onBlur={handleBlur}
          {...getInvalidProps(isInvalid)}
          className={cn(
            CONTROL_BASE_CLASSES,
            "w-full py-2 pl-3.5 text-sm font-normal tabular-nums",
            currentValue && !isLocked ? "pr-16" : "pr-10",
            className,
          )}
          {...getLabelProps(props)}
          {...props}
        />

        <div className="absolute right-1.5 flex items-center gap-0.5">
          {currentValue && !isLocked && (
            <button
              type="button"
              aria-label="Clear date"
              onClick={clearFromInput}
              className={cn(NAV_BUTTON_CLASSES, "h-6 w-6")}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <BasePopover.Trigger
            type="button"
            disabled={isLocked}
            aria-label={modeLabels.triggerLabel}
            className={cn(NAV_BUTTON_CLASSES, "disabled:cursor-not-allowed disabled:opacity-40")}
          >
            <Calendar className="h-4 w-4" />
          </BasePopover.Trigger>
        </div>
      </div>

      <BasePopover.Portal>
        <BasePopover.Positioner
          side="bottom"
          align="start"
          sideOffset={8}
          className="z-50 outline-none"
        >
          <BasePopover.Popup
            aria-label={modeLabels.popupLabel}
            className="w-[296px] max-w-[calc(100vw-2rem)] rounded-2xl bg-[var(--zay-bg,#ffffff)] p-3.5 text-[var(--zay-fg,#0f172a)] shadow-xl ring-1 ring-[var(--zay-border,rgba(15,23,42,0.1))] outline-none"
          >
            <div className="flex items-center justify-between gap-2 pb-2.5">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => shiftMonth(-1)}
                className={NAV_BUTTON_CLASSES}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span
                aria-live="polite"
                className="text-xs font-semibold text-[var(--zay-fg,#0f172a)]"
              >
                {MONTHS[viewMonth]} {viewYear}
              </span>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => shiftMonth(1)}
                className={NAV_BUTTON_CLASSES}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <CalendarGrid
              days={days}
              selectedKey={selectedKey}
              todayKey={todayKey}
              minDayKey={minDayKey}
              maxDayKey={maxDayKey}
              onSelect={selectDay}
            />

            {mode === "datetime" && (
              <TimeControls hours={selectedHours} minutes={selectedMinutes} onChange={updateTime} />
            )}

            <div className="mt-3 flex items-center justify-between border-t border-[var(--zay-border-subtle,rgba(15,23,42,0.06))] pt-2.5">
              <button type="button" onClick={clearValue} className={FOOTER_BUTTON_CLASSES}>
                Clear
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isTodayOutOfRange}
                  onClick={setTodayOrNow}
                  className={cn(
                    FOOTER_BUTTON_CLASSES,
                    isTodayOutOfRange && "cursor-not-allowed opacity-40",
                  )}
                >
                  {mode === "datetime" ? "Now" : "Today"}
                </button>
                {mode === "datetime" && (
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="cursor-pointer rounded-lg bg-[var(--zay-primary,#0f172a)] px-2.5 py-1 text-xs font-medium text-[var(--zay-primary-fg,#ffffff)] transition hover:opacity-90"
                  >
                    Done
                  </button>
                )}
              </div>
            </div>
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    </BasePopover.Root>
  );
});

export type DateTimePickerProps = Omit<DatePickerProps, "mode">;

export const DateTimePicker = forwardRef<HTMLInputElement, DateTimePickerProps>(
  function DateTimePicker(props, ref) {
    return <DatePicker ref={ref} mode="datetime" {...props} />;
  },
);
