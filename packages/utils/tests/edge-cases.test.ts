import { describe, expect, it } from "vitest";
import {
  CURRENCY_OPTIONS,
  formatDateTime,
  formatOrderNumber,
  getCountryPreset,
  isValidHandle,
  matchPermission,
  slugifyHandle,
} from "../src/index.js";

describe("formatDateTime fallbacks", () => {
  const instant = "2026-12-03T20:30:00.000Z";

  it("keeps the requested time zone when the locale is invalid", () => {
    const options = { timeZone: "Asia/Tokyo" };

    expect(formatDateTime(instant, { ...options, locale: "bad_locale!" })).toBe(
      formatDateTime(instant, { ...options, locale: "en-US" }),
    );
  });

  it("does not throw for an invalid time zone", () => {
    expect(formatDateTime(instant, { locale: "en-US", timeZone: "Bad/Zone" })).toContain("2026");
  });
});

describe("Unicode handles", () => {
  it.each(["မြန်မာ လက်ဖက်", "İstanbul", "Straße 5", "ᾳ ǅ", "नमस्ते दुनिया", "ภาษาไทย", "ⓐbc"])(
    "creates a valid, stable handle from %j",
    (title) => {
      const handle = slugifyHandle(title);

      expect(isValidHandle(handle)).toBe(true);
      expect(slugifyHandle(handle)).toBe(handle);
    },
  );

  it("rejects empty, mark-first, and multi-line handles", () => {
    for (const handle of ["", "\u102C", "a\nb", "a\n", "a_b", "a/b"]) {
      expect(isValidHandle(handle)).toBe(false);
    }
  });
});

describe("permission wildcard boundaries", () => {
  it.each([
    ["products:*", "products", false],
    ["products:*", "products:", false],
    ["products:*", "products-extra:read", false],
    ["products:*", "products:variants:read", true],
    ["products:read", "*", false],
    ["*:read", "products:read", false],
    [":*", ":read", false],
  ])("matchPermission(%j, %j) is %s", (granted, required, expected) => {
    expect(matchPermission(granted, required)).toBe(expected);
  });
});

describe("order numbers and presets", () => {
  it("normalizes unusual order numbers", () => {
    expect(formatOrderNumber(-5)).toBe("#0000");
    expect(formatOrderNumber(42.9)).toBe("#0042");
    expect(formatOrderNumber(Number.NaN)).toBe("#0000");
  });

  it("does not resolve inherited object keys and keeps currency options unique", () => {
    expect(getCountryPreset("constructor")).toBeUndefined();
    expect(getCountryPreset("")).toBeUndefined();
    expect(new Set(CURRENCY_OPTIONS.map((option) => option.value)).size).toBe(
      CURRENCY_OPTIONS.length,
    );
  });
});
