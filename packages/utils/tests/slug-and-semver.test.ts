import { describe, expect, it } from "vitest";
import {
  compareSemver,
  isValidHandle,
  parseSemver,
  satisfiesSemverRange,
  slugifyHandle,
} from "../src/index.js";

describe("Unicode slugifyHandle & isValidHandle", () => {
  it("preserves ASCII, accented Latin, Myanmar with combining marks, and Japanese", () => {
    expect(slugifyHandle("Organic Cotton Tee (2026)")).toBe("organic-cotton-tee-2026");
    expect(slugifyHandle("Café & Crème Brûlée")).toBe("café-crème-brûlée");
    expect(slugifyHandle("မြန်မာ့ လက်ဖက် (၁၀၀g)")).toBe("မြန်မာ့-လက်ဖက်-၁၀၀g");
    expect(slugifyHandle("抹茶 ラテ 250g")).toBe("抹茶-ラテ-250g");

    expect(isValidHandle("organic-cotton-tee-2026")).toBe(true);
    expect(isValidHandle("မြန်မာ့-လက်ဖက်-၁၀၀g")).toBe(true);
    expect(isValidHandle("café-crème")).toBe(true);
    expect(isValidHandle("ကာ")).toBe(true);
    expect(isValidHandle("-leading-hyphen")).toBe(false);
    expect(isValidHandle("trailing-hyphen-")).toBe(false);
    expect(isValidHandle("double--hyphen")).toBe(false);
    expect(isValidHandle("has space")).toBe(false);
    expect(isValidHandle("UPPER-Case")).toBe(false);
    expect(isValidHandle("Café")).toBe(false);
  });

  it("strips orphaned leading combining marks and falls back cleanly for symbol-only titles", () => {
    const cleaned = slugifyHandle("\u102Cmyanmar");
    expect(cleaned).toBe("myanmar");
    expect(isValidHandle(cleaned)).toBe(true);

    const fallback = slugifyHandle("!!! ??? ---", "Bad Prefix!");
    expect(fallback.startsWith("bad-prefix-")).toBe(true);
    expect(isValidHandle(fallback)).toBe(true);
  });
});

describe("SemVer parser & range evaluator", () => {
  it("evaluates caret, tilde, wildcard, comparator, and OR clauses accurately", () => {
    expect(parseSemver("1.2.3-beta.1")?.prerelease).toEqual(["beta", "1"]);
    expect(compareSemver("1.0.0-alpha.1", "1.0.0")).toBeLessThan(0);

    expect(satisfiesSemverRange("0.1.5", "^0.1.0")).toBe(true);
    expect(satisfiesSemverRange("0.2.0", "^0.1.0")).toBe(false);
    expect(satisfiesSemverRange("1.9.0", "^1.2.0")).toBe(true);
    expect(satisfiesSemverRange("2.0.0", "^1.2.0")).toBe(false);
    expect(satisfiesSemverRange("1.2.9", "~1.2.3")).toBe(true);
    expect(satisfiesSemverRange("1.3.0", "~1.2.3")).toBe(false);
    expect(satisfiesSemverRange("0.1.4", "0.1.x")).toBe(true);
    expect(satisfiesSemverRange("0.1.4", "0.1.X")).toBe(true);
    expect(satisfiesSemverRange("1.4.0", "1.X")).toBe(true);
    expect(satisfiesSemverRange("2.0.0", "1.X")).toBe(false);
    expect(satisfiesSemverRange("0.2.0", ">=0.1.0 <0.3.0")).toBe(true);
    expect(satisfiesSemverRange("1.0.0", ">= 1.0.0 < 2.0.0")).toBe(true);
    expect(satisfiesSemverRange("1.0.0", "^0.1.0 || ^1.0.0")).toBe(true);
    expect(satisfiesSemverRange("2.0.0-alpha.1", "^1.0.0")).toBe(false);
    expect(satisfiesSemverRange("1.3.0-alpha.1", "~1.2.0")).toBe(false);
    expect(satisfiesSemverRange("1.0.0-alpha.2", "^1.0.0-alpha.1")).toBe(true);
    expect(satisfiesSemverRange("1.0.0", "||")).toBe(false);
    expect(compareSemver("1.0.0-B", "1.0.0-a")).toBeLessThan(0);
    expect(parseSemver("1.0.0-01")).toBeNull();
    expect(satisfiesSemverRange("bad-version", "^0.1.0")).toBe(false);
  });
});
