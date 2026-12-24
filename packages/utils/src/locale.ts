/**
 * Shared ISO 3166-1 country, ISO 4217 currency, and E.164 calling-code presets.
 *
 * These are curated defaults for common markets, not complete ISO datasets.
 *
 * Keep these three concepts strictly separate across the framework:
 * - `iso2` / `countryCode`: ISO 3166-1 alpha-2 country code (lowercase, e.g. `"mm"`, `"th"`).
 * - `iso3`: ISO 3166-1 alpha-3 country code (lowercase, e.g. `"mmr"`, `"tha"`).
 * - `currencyCode`: ISO 4217 currency code (lowercase, e.g. `"mmk"`, `"thb"`).
 * - `phoneCallingCode`: International dialing prefix (e.g. `"+95"`, `"+66"`), never stored in `countryCode`.
 *
 * Country-to-currency mappings provide suggested defaults only; administrators
 * may always override a region or store currency manually.
 */

export interface CountryPreset {
  readonly iso2: string;
  readonly iso3: string;
  readonly name: string;
  readonly currencyCode: string;
  readonly phoneCallingCode: string;
}

export interface CurrencyOption {
  readonly value: string;
  readonly label: string;
}

export interface CountryOption {
  readonly value: string;
  readonly label: string;
}

export interface RegionCountryInput {
  iso2: string;
  iso3?: string;
  name: string;
  displayName: string;
}

export const COUNTRY_PRESETS = {
  mm: {
    iso2: "mm",
    iso3: "mmr",
    name: "Myanmar",
    currencyCode: "mmk",
    phoneCallingCode: "+95",
  },
  th: {
    iso2: "th",
    iso3: "tha",
    name: "Thailand",
    currencyCode: "thb",
    phoneCallingCode: "+66",
  },
  sg: {
    iso2: "sg",
    iso3: "sgp",
    name: "Singapore",
    currencyCode: "sgd",
    phoneCallingCode: "+65",
  },
  my: {
    iso2: "my",
    iso3: "mys",
    name: "Malaysia",
    currencyCode: "myr",
    phoneCallingCode: "+60",
  },
  vn: {
    iso2: "vn",
    iso3: "vnm",
    name: "Vietnam",
    currencyCode: "vnd",
    phoneCallingCode: "+84",
  },
  id: {
    iso2: "id",
    iso3: "idn",
    name: "Indonesia",
    currencyCode: "idr",
    phoneCallingCode: "+62",
  },
  ph: {
    iso2: "ph",
    iso3: "phl",
    name: "Philippines",
    currencyCode: "php",
    phoneCallingCode: "+63",
  },
  kh: {
    iso2: "kh",
    iso3: "khm",
    name: "Cambodia",
    currencyCode: "khr",
    phoneCallingCode: "+855",
  },
  la: {
    iso2: "la",
    iso3: "lao",
    name: "Laos",
    currencyCode: "lak",
    phoneCallingCode: "+856",
  },
  bn: {
    iso2: "bn",
    iso3: "brn",
    name: "Brunei",
    currencyCode: "bnd",
    phoneCallingCode: "+673",
  },
  jp: {
    iso2: "jp",
    iso3: "jpn",
    name: "Japan",
    currencyCode: "jpy",
    phoneCallingCode: "+81",
  },
  us: {
    iso2: "us",
    iso3: "usa",
    name: "United States",
    currencyCode: "usd",
    phoneCallingCode: "+1",
  },
} as const satisfies Record<string, CountryPreset>;

export type CountryPresetCode = keyof typeof COUNTRY_PRESETS;

export const DEFAULT_COUNTRY_CODE: CountryPresetCode = "mm";
export const DEFAULT_CURRENCY_CODE = "mmk";
export const DEFAULT_CURRENCY_CODES = ["mmk", "usd"] as const;

export const CURRENCY_OPTIONS: readonly CurrencyOption[] = [
  { value: "mmk", label: "MMK — Myanmar Kyat (Ks)" },
  { value: "thb", label: "THB — Thai Baht (฿)" },
  { value: "sgd", label: "SGD — Singapore Dollar (S$)" },
  { value: "myr", label: "MYR — Malaysian Ringgit (RM)" },
  { value: "vnd", label: "VND — Vietnamese Dong (₫)" },
  { value: "idr", label: "IDR — Indonesian Rupiah (Rp)" },
  { value: "php", label: "PHP — Philippine Peso (₱)" },
  { value: "khr", label: "KHR — Cambodian Riel (៛)" },
  { value: "lak", label: "LAK — Lao Kip (₭)" },
  { value: "bnd", label: "BND — Brunei Dollar (B$)" },
  { value: "jpy", label: "JPY — Japanese Yen (¥)" },
  { value: "usd", label: "USD — US Dollar ($)" },
  { value: "eur", label: "EUR — Euro (€)" },
];

export const COUNTRY_OPTIONS: readonly CountryOption[] = Object.values(COUNTRY_PRESETS).map(
  (country) => ({
    value: country.iso2,
    label: `${country.name} (${country.iso2.toUpperCase()})`,
  }),
);

/**
 * Looks up a known country preset by ISO 3166-1 alpha-2 code (case-insensitive).
 */
export function getCountryPreset(countryCode: string): CountryPreset | undefined {
  const normalized = countryCode.trim().toLowerCase();
  return Object.hasOwn(COUNTRY_PRESETS, normalized)
    ? COUNTRY_PRESETS[normalized as CountryPresetCode]
    : undefined;
}

/**
 * Returns the suggested ISO 4217 default currency code for a country (e.g. `"mm"` → `"mmk"`).
 * Intended as a non-locking suggestion that admins can override manually.
 */
export function getSuggestedCurrencyForCountry(countryCode: string): string | undefined {
  return getCountryPreset(countryCode)?.currencyCode;
}

/**
 * Builds a region country payload (`iso2`, `iso3`, `name`, `displayName`) from an ISO2 code.
 */
export function toRegionCountryInput(
  countryCode: string,
  fallbackName?: string,
): RegionCountryInput {
  const normalized = countryCode.trim().toLowerCase();
  const preset = getCountryPreset(normalized);

  if (preset) {
    return {
      iso2: preset.iso2,
      iso3: preset.iso3,
      name: preset.name,
      displayName: preset.name,
    };
  }

  const displayName = fallbackName?.trim() || normalized.toUpperCase();

  return {
    iso2: normalized,
    name: displayName,
    displayName,
  };
}
