/**
 * Currency precision and formatting helpers for `@zay/ui` commerce components.
 *
 * `@zay/ui` is a leaf package with zero `@zay/*` dependencies, so the ISO-4217
 * minor-unit table from `@zay/utils` is mirrored here. `tests/pricing.test.tsx`
 * locks the mirrored values so the two copies cannot drift apart silently.
 */

/** Currencies whose minor unit is the whole unit (divisor = 1). */
export const ZERO_DECIMAL_CURRENCIES: ReadonlySet<string> = new Set([
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "IDR",
  "JPY",
  "KMF",
  "KRW",
  "MGA",
  "MMK",
  "PYG",
  "RWF",
  "UGX",
  "VND",
  "VUV",
  "XAF",
  "XOF",
  "XPF",
]);

/** Currencies stored in 1/1000 minor units (divisor = 1000). */
export const THREE_DECIMAL_CURRENCIES: ReadonlySet<string> = new Set([
  "BHD",
  "JOD",
  "KWD",
  "OMR",
  "TND",
]);

const EM_DASH = "—";

/**
 * Resolves how many decimal digits a currency is stored with in minor units.
 * Unknown or custom currency codes fall back to the ISO default of 2.
 */
export function getCurrencyDecimalDigits(currencyCode: string): number {
  const upper = currencyCode.trim().toUpperCase();

  if (ZERO_DECIMAL_CURRENCIES.has(upper)) {
    return 0;
  }

  if (THREE_DECIMAL_CURRENCIES.has(upper)) {
    return 3;
  }

  return 2;
}

export interface FormatMinorUnitsOptions {
  /** Overrides the currency-derived precision. */
  decimalDigits?: number;
  locale?: string;
}

function resolveOptions(currencyCode: string, options: FormatMinorUnitsOptions) {
  const upper = currencyCode.trim().toUpperCase() || "USD";
  const locale = options.locale ?? "en-US";
  const decimalDigits = options.decimalDigits ?? getCurrencyDecimalDigits(upper);

  return { upper, locale, decimalDigits };
}

/**
 * Formats a minor-unit amount into a localized currency string.
 *
 * Handles zero-decimal (`MMK`, `JPY`), three-decimal (`KWD`, `BHD`), negative
 * amounts, custom currency codes, and non-finite input (`—`).
 */
export function formatMinorUnits(
  minorAmount: number,
  currencyCode: string,
  options: FormatMinorUnitsOptions = {},
): string {
  if (!Number.isFinite(minorAmount)) {
    return EM_DASH;
  }

  const { upper, locale, decimalDigits } = resolveOptions(currencyCode, options);
  const majorAmount = minorAmount / 10 ** decimalDigits;

  // Keep familiar Myanmar e-commerce formatting ("45,000 MMK") without fractions.
  if (upper === "MMK" && decimalDigits === 0) {
    const formatted = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(majorAmount);

    return `${formatted} MMK`;
  }

  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: upper,
      minimumFractionDigits: decimalDigits,
      maximumFractionDigits: decimalDigits,
    }).format(majorAmount);
  } catch {
    const formatted = new Intl.NumberFormat(locale, {
      minimumFractionDigits: decimalDigits,
      maximumFractionDigits: decimalDigits,
    }).format(majorAmount);

    return `${formatted} ${upper}`;
  }
}
