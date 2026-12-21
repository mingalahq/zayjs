import { describe, expect, it } from "vitest";
import {
  COUNTRY_OPTIONS,
  COUNTRY_PRESETS,
  CURRENCY_OPTIONS,
  DEFAULT_COUNTRY_CODE,
  DEFAULT_CURRENCY_CODE,
  DEFAULT_CURRENCY_CODES,
  getCountryPreset,
  getSuggestedCurrencyForCountry,
  toRegionCountryInput,
} from "../src/locale.js";

describe("locale country and currency presets", () => {
  it("keeps ISO2, ISO3, currencyCode, and phoneCallingCode strictly distinct", () => {
    expect(COUNTRY_PRESETS.mm).toEqual({
      iso2: "mm",
      iso3: "mmr",
      name: "Myanmar",
      currencyCode: "mmk",
      phoneCallingCode: "+95",
    });
    expect(COUNTRY_PRESETS.th).toEqual({
      iso2: "th",
      iso3: "tha",
      name: "Thailand",
      currencyCode: "thb",
      phoneCallingCode: "+66",
    });

    for (const preset of Object.values(COUNTRY_PRESETS)) {
      expect(preset.iso2).toMatch(/^[a-z]{2}$/);
      expect(preset.iso3).toMatch(/^[a-z]{3}$/);
      expect(preset.currencyCode).toMatch(/^[a-z]{3}$/);
      expect(preset.phoneCallingCode).toMatch(/^\+\d+$/);
    }
  });

  it("uses Myanmar-first defaults", () => {
    expect(DEFAULT_COUNTRY_CODE).toBe("mm");
    expect(DEFAULT_CURRENCY_CODE).toBe("mmk");
    expect(DEFAULT_CURRENCY_CODES).toEqual(["mmk", "usd"]);
  });

  it("resolves country presets and suggested currencies case-insensitively", () => {
    expect(getCountryPreset("MM")?.iso3).toBe("mmr");
    expect(getSuggestedCurrencyForCountry("TH")).toBe("thb");
    expect(getSuggestedCurrencyForCountry("us")).toBe("usd");
    expect(getSuggestedCurrencyForCountry("unknown")).toBeUndefined();
  });

  it("builds region country inputs with ISO3 for known presets and graceful fallback otherwise", () => {
    expect(toRegionCountryInput("mm")).toEqual({
      iso2: "mm",
      iso3: "mmr",
      name: "Myanmar",
      displayName: "Myanmar",
    });
    expect(toRegionCountryInput("la")).toEqual({
      iso2: "la",
      iso3: "lao",
      name: "Laos",
      displayName: "Laos",
    });
    expect(toRegionCountryInput("zz", "Unknownland")).toEqual({
      iso2: "zz",
      name: "Unknownland",
      displayName: "Unknownland",
    });
  });

  it("exposes UI select options for countries and currencies", () => {
    expect(COUNTRY_OPTIONS[0]).toEqual({ value: "mm", label: "Myanmar (MM)" });
    expect(CURRENCY_OPTIONS[0]).toEqual({
      value: "mmk",
      label: "MMK — Myanmar Kyat (Ks)",
    });
  });
});
