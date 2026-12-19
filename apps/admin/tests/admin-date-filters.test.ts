import { describe, expect, it } from "vitest";
import { formatDateFilterValueLabel, resolveDatePresetRange } from "../src/shared/lib/date-filters";

describe("date-filters", () => {
  const fixedNow = new Date(2026, 5, 15, 14, 30, 0);

  it("resolves preset ranges relative to the reference date", () => {
    expect(resolveDatePresetRange("today", fixedNow)).toEqual({
      after: "2026-06-15",
      before: "2026-06-15",
    });
    expect(resolveDatePresetRange("last_7_days", fixedNow)).toEqual({
      after: "2026-06-09",
      before: "2026-06-15",
    });
    expect(resolveDatePresetRange("last_30_days", fixedNow)).toEqual({
      after: "2026-05-17",
      before: "2026-06-15",
    });
    expect(resolveDatePresetRange("last_12_months", fixedNow)).toEqual({
      after: "2025-06-15",
      before: "2026-06-15",
    });
  });

  it("formats named presets and custom date ranges for filter chips", () => {
    expect(formatDateFilterValueLabel("last_7_days", "2026-06-09", "2026-06-15")).toBe(
      "Last 7 days",
    );
    expect(formatDateFilterValueLabel("custom", "2026-06-01", "2026-06-15")).toContain("2026");
    expect(formatDateFilterValueLabel("custom", "2026-06-01", undefined)).toMatch(/^From /);
    expect(formatDateFilterValueLabel("custom", undefined, "2026-06-15")).toMatch(/^Until /);
    expect(formatDateFilterValueLabel("custom", undefined, undefined)).toBe("Custom");
  });
});
