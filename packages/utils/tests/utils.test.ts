import { describe, expect, it } from "vitest";
import {
  formatCurrencyAmount,
  formatDateTime,
  formatOrderNumber,
  formatPersonName,
  getCurrencyDecimals,
  getErrorMessage,
  isReservedExtensionNamespace,
  RESERVED_ADMIN_ROUTE_PREFIXES,
  RESERVED_PERMISSION_PREFIXES,
  RESERVED_STORE_ROUTE_PREFIXES,
  toMajorAmount,
  toMinorAmount,
} from "../src/index.js";

describe("@zay/utils", () => {
  it("formats standard 2-decimal, zero-decimal, and 3-decimal ISO currencies cleanly", () => {
    expect(formatCurrencyAmount(3500, "usd")).toBe("$35.00");
    expect(formatCurrencyAmount(1200050, "usd")).toBe("$12,000.50");
    expect(formatCurrencyAmount(-500, "usd")).toBe("-$5.00");

    expect(formatCurrencyAmount(45000, "mmk")).toBe("45,000 MMK");
    expect(formatCurrencyAmount(-2500, "mmk")).toBe("-2,500 MMK");

    expect(formatCurrencyAmount(120000, "thb")).toBe("฿1,200.00");
    expect(formatCurrencyAmount(5000, "eur")).toBe("€50.00");
    expect(formatCurrencyAmount(1500, "jpy")).toBe("¥1,500");
    expect(formatCurrencyAmount(12500, "kwd")).toContain("12.500");
  });

  it("handles null, undefined, NaN, custom codes, and major/minor conversions", () => {
    expect(formatCurrencyAmount(null, "usd")).toBe("—");
    expect(formatCurrencyAmount(undefined, "mmk")).toBe("—");
    expect(formatCurrencyAmount(Number.NaN, "usd")).toBe("—");
    expect(formatCurrencyAmount(1000, "ZAYCOIN")).toBe("10.00 ZAYCOIN");

    expect(getCurrencyDecimals("mmk")).toBe(0);
    expect(getCurrencyDecimals("jpy")).toBe(0);
    expect(getCurrencyDecimals("usd")).toBe(2);
    expect(getCurrencyDecimals("kwd")).toBe(3);
    expect(toMajorAmount(12500, "kwd")).toBe(12.5);
    expect(toMinorAmount(29.99, "usd")).toBe(2999);
    expect(toMinorAmount(1.005, "usd")).toBe(101);
    expect(Object.is(toMinorAmount(-0, "usd"), 0)).toBe(true);
    expect(toMinorAmount(Number.NaN, "usd")).toBe(0);
    expect(toMinorAmount(25000, "mmk")).toBe(25000);
    expect(formatCurrencyAmount(-0, "usd")).toBe("$0.00");
    expect(formatCurrencyAmount(1000, "mmk", { locale: "bad_locale!" })).toBe("1,000 MMK");
  });

  it("formats order numbers with 4-digit zero padding", () => {
    expect(formatOrderNumber(1)).toBe("#0001");
    expect(formatOrderNumber(5)).toBe("#0005");
    expect(formatOrderNumber(42)).toBe("#0042");
    expect(formatOrderNumber(9999)).toBe("#9999");
    expect(formatOrderNumber(12345)).toBe("#12345");
    expect(formatOrderNumber(5, 6)).toBe("#000005");
  });

  it("formats dates and extracts error messages safely", () => {
    expect(formatDateTime(null)).toBe("—");
    expect(formatDateTime("not-a-date")).toBe("—");
    expect(formatDateTime("2026-12-03T10:30:00.000Z", "en-US")).toContain("2026");
    expect(
      formatDateTime("2026-12-03T10:30:00.000Z", { locale: "en-US", timeZone: "UTC" }),
    ).toContain("10:30");
    expect(formatDateTime("2026-12-03T10:30:00.000Z", "bad_locale!")).toContain("2026");

    expect(getErrorMessage(new Error("Boom"))).toBe("Boom");
    expect(getErrorMessage("raw", "Fallback")).toBe("Fallback");
  });

  it("formats person names and falls back when names are blank", () => {
    expect(formatPersonName("Jane", "Doe")).toBe("Jane Doe");
    expect(formatPersonName("  Jane ", null)).toBe("Jane");
    expect(formatPersonName(null, "  ", "My Account")).toBe("My Account");
  });
});

describe("reserved extension namespaces", () => {
  it("flags every core permission and route prefix but not extension names", () => {
    for (const name of [
      ...RESERVED_PERMISSION_PREFIXES,
      ...RESERVED_ADMIN_ROUTE_PREFIXES,
      ...RESERVED_STORE_ROUTE_PREFIXES,
    ]) {
      expect(isReservedExtensionNamespace(name)).toBe(true);
    }

    expect(isReservedExtensionNamespace("acme-orders")).toBe(false);
    expect(isReservedExtensionNamespace("plugin-orders")).toBe(false);
    expect(isReservedExtensionNamespace("loyalty")).toBe(false);
  });

  it("keeps route prefixes as bare names without a leading slash", () => {
    for (const name of [...RESERVED_ADMIN_ROUTE_PREFIXES, ...RESERVED_STORE_ROUTE_PREFIXES]) {
      expect(name.startsWith("/")).toBe(false);
    }
  });
});
