import { cn } from "#utils";
import { type CalendarCell, isSupportedYear, MONTHS, toDayKey, WEEKDAYS } from "./date-value.js";

export interface CalendarGridProps {
  selectedKey: string | null;
  todayKey: string;
  minDayKey: string | null;
  maxDayKey: string | null;
  days: CalendarCell[];
  onSelect: (year: number, month: number, day: number) => void;
}

/** Weekday header plus the 6x7 day grid rendered inside the picker popover. */
export function CalendarGrid({
  selectedKey,
  todayKey,
  minDayKey,
  maxDayKey,
  days,
  onSelect,
}: CalendarGridProps) {
  return (
    <div className="grid grid-cols-7 gap-0.5 text-center">
      {WEEKDAYS.map((day) => (
        <span key={day} className="py-1 text-[11px] font-medium text-fg-subtle">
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

        let dayStateClass = "text-fg-subtle hover:bg-surface-subtle";

        if (isSelected) {
          dayStateClass = "bg-primary font-semibold text-primary-fg";
        } else if (isToday) {
          dayStateClass = "bg-surface-muted font-semibold text-fg hover:bg-surface-subtle";
        } else if (cell.inMonth) {
          dayStateClass = "text-fg hover:bg-surface-muted";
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
