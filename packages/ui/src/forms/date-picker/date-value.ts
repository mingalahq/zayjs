/**
 * Pure date parsing and calendar helpers for `DatePicker`.
 * Kept free of React so they can be unit tested directly.
 */

export type DatePickerMode = "date" | "datetime";

export interface ParsedDateTime {
  year: number;
  /** Zero-based month (0-11). */
  month: number;
  day: number;
  hours: number;
  minutes: number;
}

export interface CalendarCell {
  year: number;
  month: number;
  day: number;
  inMonth: boolean;
}

export const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** Six calendar rows keep the popover height stable between months. */
const CALENDAR_CELL_COUNT = 42;

const ISO_VALUE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2}))?$/;

export function padTwoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

/** Parses `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm` into parts, rejecting invalid dates. */
export function parseDateValue(raw: string | undefined): ParsedDateTime | null {
  if (!raw?.trim()) {
    return null;
  }

  const match = ISO_VALUE_PATTERN.exec(raw.trim());

  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const hours = match[4] !== undefined ? Number(match[4]) : 0;
  const minutes = match[5] !== undefined ? Number(match[5]) : 0;

  if (month < 0 || month > 11 || day < 1 || day > 31 || hours > 23 || minutes > 59) {
    return null;
  }

  const check = new Date(year, month, day);

  if (check.getFullYear() !== year || check.getMonth() !== month || check.getDate() !== day) {
    return null;
  }

  return { year, month, day, hours, minutes };
}

/** Serializes parts back into the picker's controlled value format. */
export function formatDateValue(parsed: ParsedDateTime, mode: DatePickerMode): string {
  const datePart = `${parsed.year}-${padTwoDigits(parsed.month + 1)}-${padTwoDigits(parsed.day)}`;

  if (mode === "date") {
    return datePart;
  }

  return `${datePart}T${padTwoDigits(parsed.hours)}:${padTwoDigits(parsed.minutes)}`;
}

/** Stable `YYYY-MM-DD` key used for selection, min/max comparisons, and React keys. */
export function toDayKey(year: number, month: number, day: number): string {
  return `${year}-${padTwoDigits(month + 1)}-${padTwoDigits(day)}`;
}

/** Builds a 6x7 grid covering the view month plus leading/trailing adjacent days. */
export function buildCalendarDays(viewYear: number, viewMonth: number): CalendarCell[] {
  const firstOfMonth = new Date(viewYear, viewMonth, 1);
  const startDow = firstOfMonth.getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();

  const cells: CalendarCell[] = [];

  for (let i = startDow - 1; i >= 0; i--) {
    const prevDate = new Date(viewYear, viewMonth - 1, prevMonthDays - i);
    cells.push({
      year: prevDate.getFullYear(),
      month: prevDate.getMonth(),
      day: prevDate.getDate(),
      inMonth: false,
    });
  }

  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ year: viewYear, month: viewMonth, day, inMonth: true });
  }

  for (let day = 1; cells.length < CALENDAR_CELL_COUNT; day++) {
    const nextDate = new Date(viewYear, viewMonth + 1, day);
    cells.push({
      year: nextDate.getFullYear(),
      month: nextDate.getMonth(),
      day: nextDate.getDate(),
      inMonth: false,
    });
  }

  return cells;
}

/** Normalizes a 24-hour clock reading, wrapping negative and out-of-range input. */
export function normalizeHours(hours: number): number {
  return ((hours % 24) + 24) % 24;
}

/** Normalizes minute readings, wrapping negative and out-of-range input. */
export function normalizeMinutes(minutes: number): number {
  return ((minutes % 60) + 60) % 60;
}
