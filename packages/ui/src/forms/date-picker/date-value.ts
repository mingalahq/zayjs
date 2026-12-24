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

const MIN_YEAR = 0;
const MAX_YEAR = 9999;

export function isSupportedYear(year: number): boolean {
  return year >= MIN_YEAR && year <= MAX_YEAR;
}

/** Builds a local date without the `Date` constructor's remapping of years 0-99 to 1900-1999. */
export function createLocalDate(year: number, month: number, day: number): Date {
  const date = new Date(2000, 0, 1);
  date.setFullYear(year, month, day);

  return date;
}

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

  const check = createLocalDate(year, month, day);

  if (check.getFullYear() !== year || check.getMonth() !== month || check.getDate() !== day) {
    return null;
  }

  return { year, month, day, hours, minutes };
}

/** Serializes parts back into the picker's controlled value format. */
export function formatDateValue(parsed: ParsedDateTime, mode: DatePickerMode): string {
  const datePart = toDayKey(parsed.year, parsed.month, parsed.day);

  if (mode === "date") {
    return datePart;
  }

  return `${datePart}T${padTwoDigits(parsed.hours)}:${padTwoDigits(parsed.minutes)}`;
}

/** Stable `YYYY-MM-DD` key used for selection, min/max comparisons, and React keys. */
export function toDayKey(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${padTwoDigits(month + 1)}-${padTwoDigits(day)}`;
}

/** True when non-empty text is not a real date or falls on a day outside the min/max bounds. */
export function isDateValueInvalid(
  raw: string,
  minDayKey: string | null,
  maxDayKey: string | null,
): boolean {
  if (!raw.trim()) {
    return false;
  }

  const parsed = parseDateValue(raw);

  if (!parsed) {
    return true;
  }

  const key = toDayKey(parsed.year, parsed.month, parsed.day);

  return (minDayKey !== null && key < minDayKey) || (maxDayKey !== null && key > maxDayKey);
}

/** Builds a 6x7 grid covering the view month plus leading/trailing adjacent days. */
export function buildCalendarDays(viewYear: number, viewMonth: number): CalendarCell[] {
  const firstOfMonth = createLocalDate(viewYear, viewMonth, 1);
  const startDow = firstOfMonth.getDay();
  const daysInMonth = createLocalDate(viewYear, viewMonth + 1, 0).getDate();
  const prevMonthDays = createLocalDate(viewYear, viewMonth, 0).getDate();

  const cells: CalendarCell[] = [];

  for (let i = startDow - 1; i >= 0; i--) {
    const prevDate = createLocalDate(viewYear, viewMonth - 1, prevMonthDays - i);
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
    const nextDate = createLocalDate(viewYear, viewMonth + 1, day);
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
