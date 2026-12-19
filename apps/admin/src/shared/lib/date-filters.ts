export type DateFilterPresetKey =
  | "today"
  | "last_7_days"
  | "last_30_days"
  | "last_90_days"
  | "last_12_months"
  | "custom";

export interface DateFilterPresetOption {
  key: DateFilterPresetKey;
  label: string;
}

export const DATE_FILTER_PRESETS: readonly DateFilterPresetOption[] = [
  { key: "today", label: "Today" },
  { key: "last_7_days", label: "Last 7 days" },
  { key: "last_30_days", label: "Last 30 days" },
  { key: "last_90_days", label: "Last 90 days" },
  { key: "last_12_months", label: "Last 12 months" },
  { key: "custom", label: "Custom" },
];

function padTwo(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatIsoDateLocal(date: Date): string {
  return `${date.getFullYear()}-${padTwo(date.getMonth() + 1)}-${padTwo(date.getDate())}`;
}

export function resolveDatePresetRange(
  preset: Exclude<DateFilterPresetKey, "custom">,
  now: Date = new Date(),
): { after: string; before: string } {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = new Date(end);

  if (preset === "last_7_days") {
    start.setDate(start.getDate() - 6);
  } else if (preset === "last_30_days") {
    start.setDate(start.getDate() - 29);
  } else if (preset === "last_90_days") {
    start.setDate(start.getDate() - 89);
  } else if (preset === "last_12_months") {
    start.setFullYear(start.getFullYear() - 1);
  }

  return {
    after: formatIsoDateLocal(start),
    before: formatIsoDateLocal(end),
  };
}

function formatShortDate(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00`);

  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }

  return parsed.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatDateFilterValueLabel(
  preset: string | undefined,
  after: string | undefined,
  before: string | undefined,
): string {
  const matchedPreset = DATE_FILTER_PRESETS.find((p) => p.key === preset && p.key !== "custom");

  if (matchedPreset) {
    return matchedPreset.label;
  }

  if (after && before) {
    return `${formatShortDate(after)} – ${formatShortDate(before)}`;
  }

  if (after) {
    return `From ${formatShortDate(after)}`;
  }

  if (before) {
    return `Until ${formatShortDate(before)}`;
  }

  if (preset === "custom") {
    return "Custom";
  }

  return "";
}
