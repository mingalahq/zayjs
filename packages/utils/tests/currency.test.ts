import { describe, expect, it } from "vitest";
import { formatCurrencyAmount, toMajorAmount, toMinorAmount } from "../src/index.js";

describe("formatCurrencyAmount precision and fallbacks", () => {
  it.each([-1, 1.5, 21, 101, Number.NaN, Number.POSITIVE_INFINITY])(
    "ignores the invalid precision %s, including on the custom-code and locale fallbacks",
    (decimalDigits) => {
      expect(formatCurrencyAmount(1999, "usd", { decimalDigits })).toBe("$19.99");
      expect(formatCurrencyAmount(1999, "mmk", { decimalDigits })).toBe("1,999 MMK");
      expect(formatCurrencyAmount(1999, "ZAYCOIN", { decimalDigits })).toBe("19.99 ZAYCOIN");
      expect(formatCurrencyAmount(1999, "usd", { decimalDigits, locale: "bad_locale!" })).toBe(
        "19.99 USD",
      );
    },
  );

  it("honours a valid precision override", () => {
    expect(formatCurrencyAmount(1999, "usd", { decimalDigits: 0 })).toBe("$1,999");
    expect(formatCurrencyAmount(19990, "usd", { decimalDigits: 3 })).toBe("$19.990");
    expect(() => formatCurrencyAmount(1, "usd", { decimalDigits: 20 })).not.toThrow();
  });

  it("formats negative, extreme, and three-decimal amounts", () => {
    expect(formatCurrencyAmount(-1, "usd")).toBe("-$0.01");
    expect(formatCurrencyAmount(-12345, "kwd")).toMatch(/^-KWD\s12\.345$/);
    expect(formatCurrencyAmount(Number.MAX_SAFE_INTEGER, "jpy")).toBe("¥9,007,199,254,740,991");
    expect(formatCurrencyAmount(Number.NEGATIVE_INFINITY, "usd")).toBe("—");
  });

  it("keeps formatting USD for a blank currency code", () => {
    expect(formatCurrencyAmount(1999, "  ")).toBe("$19.99");
  });

  it("stays correct after many distinct formatters rotate through the cache", () => {
    for (let index = 0; index < 400; index++) {
      const code = `Q${String.fromCharCode(65 + (index % 26), 65 + Math.floor(index / 26))}`;
      formatCurrencyAmount(100, code);
    }

    expect(formatCurrencyAmount(1999, "usd")).toBe("$19.99");
    expect(formatCurrencyAmount(45000, "mmk")).toBe("45,000 MMK");
  });
});

describe("ISO decimal places for ISK, IQD, and LYD", () => {
  it.each([
    ["isk", 1000, 1000, "ISK 1,000"],
    ["iqd", 1000, 1, "IQD 1.000"],
    ["lyd", 1250, 1.25, "LYD 1.250"],
  ])("formats and converts %s", (currency, minor, major, formatted) => {
    expect(formatCurrencyAmount(minor, currency).replace("kr", "ISK ").replace(/\s+/g, " ")).toBe(
      formatted,
    );
    expect(toMajorAmount(minor, currency)).toBe(major);
    expect(toMinorAmount(major, currency)).toBe(minor);
  });
});

describe("minor and major conversion", () => {
  it.each([
    [2.5, "mmk", 3],
    [-2.5, "mmk", -2],
    [1.005, "usd", 101],
    [-1.005, "usd", -100],
    [8.165, "usd", 817],
    [1.0005, "kwd", 1001],
    [0.0000001, "usd", 0],
  ])("rounds %s %s to %s minor units", (major, currency, expected) => {
    expect(toMinorAmount(major, currency)).toBe(expected);
  });

  it.each([
    [1e308, "usd"],
    [1e21, "usd"],
    [1e15, "kwd"],
    [2 ** 53, "mmk"],
    [-1e21, "usd"],
  ])("rejects %s %s instead of returning an unsafe integer", (major, currency) => {
    expect(() => toMinorAmount(major, currency)).toThrow(RangeError);
  });

  it("accepts the largest safe amount", () => {
    expect(toMinorAmount(Number.MAX_SAFE_INTEGER, "mmk")).toBe(Number.MAX_SAFE_INTEGER);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    "converts the non-finite amount %s to 0 in both directions",
    (amount) => {
      expect(toMinorAmount(amount, "usd")).toBe(0);
      expect(toMajorAmount(amount, "usd")).toBe(0);
    },
  );

  it.each(["mmk", "usd", "kwd"])("round-trips %s minor units", (currency) => {
    for (const minor of [0, 1, 999, 1005, 123456789]) {
      expect(toMinorAmount(toMajorAmount(minor, currency), currency)).toBe(minor);
    }
  });
});
