import { IconClock as Clock } from "@tabler/icons-react";
import { cn } from "#utils";
import { normalizeHours, padTwoDigits } from "./date-value.js";

const HOURS_12 = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
const MINUTES = Array.from({ length: 60 }, (_, minute) => minute);

const SELECT_CLASSES =
  "h-7 cursor-pointer rounded-lg bg-[var(--zay-bg-muted,#f1f5f9)] px-1.5 text-xs font-medium tabular-nums text-[var(--zay-fg,#0f172a)] outline-none focus:ring-2 focus:ring-[var(--zay-ring,#0f172a)]";

export interface TimeControlsProps {
  /** 24-hour clock hours (0-23). */
  hours: number;
  minutes: number;
  onChange: (hours: number, minutes: number) => void;
  className?: string;
}

/** Hour, minute, and AM/PM controls used by `datetime` mode. */
export function TimeControls({ hours, minutes, onChange, className }: TimeControlsProps) {
  const isPm = hours >= 12;
  const displayHour12 = hours % 12 === 0 ? 12 : hours % 12;

  return (
    <div
      className={cn(
        "mt-3 flex items-center justify-between gap-2 border-t border-[var(--zay-border-subtle,rgba(15,23,42,0.06))] pt-3",
        className,
      )}
    >
      <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--zay-fg-muted,#475569)]">
        <Clock className="h-3.5 w-3.5" />
        <span>Time</span>
      </div>
      <div className="flex items-center gap-1">
        <select
          aria-label="Hour"
          value={displayHour12}
          onChange={(event) => {
            const hour12 = Number(event.target.value);
            let nextHours = hour12;

            if (isPm) {
              nextHours = hour12 === 12 ? 12 : hour12 + 12;
            } else if (hour12 === 12) {
              nextHours = 0;
            }

            onChange(nextHours, minutes);
          }}
          className={SELECT_CLASSES}
        >
          {HOURS_12.map((hour) => (
            <option key={hour} value={hour}>
              {padTwoDigits(hour)}
            </option>
          ))}
        </select>
        <span className="text-xs font-semibold text-[var(--zay-fg-subtle,#94a3b8)]">:</span>
        <select
          aria-label="Minute"
          value={minutes}
          onChange={(event) => onChange(hours, Number(event.target.value))}
          className={SELECT_CLASSES}
        >
          {MINUTES.map((minute) => (
            <option key={minute} value={minute}>
              {padTwoDigits(minute)}
            </option>
          ))}
        </select>
        <div className="flex overflow-hidden rounded-lg bg-[var(--zay-bg-muted,#f1f5f9)] p-0.5 text-[11px] font-medium">
          <button
            type="button"
            aria-pressed={!isPm}
            onClick={() => {
              if (isPm) {
                onChange(normalizeHours(hours - 12), minutes);
              }
            }}
            className={cn(
              "cursor-pointer rounded-md px-1.5 py-0.5 transition",
              !isPm
                ? "bg-[var(--zay-primary,#0f172a)] text-[var(--zay-primary-fg,#ffffff)]"
                : "text-[var(--zay-fg-muted,#475569)] hover:text-[var(--zay-fg,#0f172a)]",
            )}
          >
            AM
          </button>
          <button
            type="button"
            aria-pressed={isPm}
            onClick={() => {
              if (!isPm) {
                onChange(normalizeHours(hours + 12), minutes);
              }
            }}
            className={cn(
              "cursor-pointer rounded-md px-1.5 py-0.5 transition",
              isPm
                ? "bg-[var(--zay-primary,#0f172a)] text-[var(--zay-primary-fg,#ffffff)]"
                : "text-[var(--zay-fg-muted,#475569)] hover:text-[var(--zay-fg,#0f172a)]",
            )}
          >
            PM
          </button>
        </div>
      </div>
    </div>
  );
}
