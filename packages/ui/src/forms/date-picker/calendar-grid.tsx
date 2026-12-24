import { cn } from "#utils";
import { type CalendarCell, isSupportedYear, MONTHS, toDayKey, WEEKDAYS } from "./date-value.js";

export interface CalendarGridProps {
  days: CalendarCell[];
  selectedKey: string | null;
  todayKey: string;
  minDayKey: string | null;
  maxDayKey: string | null;
  onSelect: (year: number, month: number, day: number) => void;
}

/** Weekday header plus the 6x7 day grid rendered inside the picker popover. */
export function CalendarGrid({
  days,
  selectedKey,
  todayKey,
  minDayKey,
  maxDayKey,
  onSelect,
}: CalendarGridProps) {
  return (
    <div className="grid grid-cols-7 gap-0.5 text-center">
      {WEEKDAYS.map((day) => (
        <span
          key={day}
          className="py-1 text-[11px] font-medium text-[var(--zay-fg-subtle,#94a3b8)]"
        >
          {day}
        </span>
      ))}
      {days.map((cell) => {
        const key = toDayKey(cell.year, cell.month, cell.day);
        const isSelected = key === selectedKey;
        const isToday = key === todayKey;
        const isOutOfBounds =
          !isSupportedYear(cell.year) ||
          (minDayKey !== null && key < minDayKey) ||
          (maxDayKey !== null && key > maxDayKey);

        let dayStateClass =
          "text-[var(--zay-fg-subtle,#94a3b8)] hover:bg-[var(--zay-bg-subtle,#f8fafc)]";

        if (isSelected) {
          dayStateClass =
            "bg-[var(--zay-primary,#0f172a)] font-semibold text-[var(--zay-primary-fg,#ffffff)]";
        } else if (isToday) {
          dayStateClass =
            "bg-[var(--zay-bg-muted,#f1f5f9)] font-semibold text-[var(--zay-fg,#0f172a)] hover:bg-[var(--zay-bg-subtle,#f8fafc)]";
        } else if (cell.inMonth) {
          dayStateClass = "text-[var(--zay-fg,#0f172a)] hover:bg-[var(--zay-bg-muted,#f1f5f9)]";
        }

        return (
          <button
            key={key}
            type="button"
            disabled={isOutOfBounds}
            aria-label={`${MONTHS[cell.month]} ${cell.day}, ${cell.year}`}
            aria-pressed={isSelected}
            onClick={() => onSelect(cell.year, cell.month, cell.day)}
            className={cn(
              "flex h-8 w-full cursor-pointer items-center justify-center rounded-lg text-xs tabular-nums transition",
              dayStateClass,
              isOutOfBounds && "cursor-not-allowed opacity-30 hover:bg-transparent",
            )}
          >
            {cell.day}
          </button>
        );
      })}
    </div>
  );
}
