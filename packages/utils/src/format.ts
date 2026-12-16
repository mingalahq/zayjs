import { getUserErrorMessage } from "./errors.js";

export interface FormatDateTimeOptions {
  locale?: string;
  timeZone?: string;
}

export function formatDateTime(
  iso: string | null | undefined,
  localeOrOptions?: string | FormatDateTimeOptions,
): string {
  if (!iso) {
    return "—";
  }

  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  const locale = typeof localeOrOptions === "string" ? localeOrOptions : localeOrOptions?.locale;
  const timeZone = typeof localeOrOptions === "object" ? localeOrOptions.timeZone : undefined;
  const formatOptions: Intl.DateTimeFormatOptions = {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  };

  try {
    return new Intl.DateTimeFormat(locale, formatOptions).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  }
}

export function formatPersonName(
  firstName: string | null | undefined,
  lastName: string | null | undefined,
  fallback = "",
): string {
  const nameParts = [firstName?.trim(), lastName?.trim()].filter(
    (part): part is string => Boolean(part),
  );

  return nameParts.join(" ") || fallback.trim();
}

export function getErrorMessage(
  error: unknown,
  fallback = "Something went wrong. Please try again.",
): string {
  return getUserErrorMessage(error, fallback);
}
