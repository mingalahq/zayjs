import { IconClock as Clock } from "@tabler/icons-react";
import { cn } from "#utils";
import { normalizeHours, padTwoDigits } from "./date-value.js";

export interface TimeControlsProps {
  className?: string;
  /** 24-hour clock hours (0-23). */
  hours: number;
  minutes: number;
  onChange: (hours: number, minutes: number) => void;
}

const HOURS_12 = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;

const MINUTES = Array.from({ length: 60 }, (_, minute) => minute);

const SELECT_CLASSES =
  "h-7 cursor-pointer rounded-lg bg-surface-muted px-1.5 text-xs font-medium tabular-nums text-fg outline-none focus:ring-2 focus:ring-ring";

/** Hour, minute, and AM/PM controls used by `datetime` mode. */
export function TimeControls({ className, hours, minutes, onChange }: TimeControlsProps) {
  const isPm = hours >= 12;
  const displayHour12 = hours % 12 === 0 ? 12 : hours % 12;

  return (
    <div
      className={cn(
        "mt-3 flex items-center justify-between gap-2 border-t border-border-subtle pt-3",
        className,
      )}
    >
      <div className="flex items-center gap-1.5 text-xs font-medium text-fg-muted">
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
        <span className="text-xs font-semibold text-fg-subtle">:</span>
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
        <div className="flex overflow-hidden rounded-lg bg-surface-muted p-0.5 text-[11px] font-medium">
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
              !isPm ? "bg-primary text-primary-fg" : "text-fg-muted hover:text-fg",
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
              isPm ? "bg-primary text-primary-fg" : "text-fg-muted hover:text-fg",
            )}
          >
            PM
          </button>
        </div>
      </div>
    </div>
  );
}
