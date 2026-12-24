/**
 * Currency precision and formatting helpers for `@zay/ui` commerce components.
 *
 * `@zay/ui` is a Layer-1 leaf package (enforced by `scripts/check-imports.mjs`)
 * with zero `@zay/*` dependencies, so the ISO-4217 minor-unit table and
 * narrowSymbol/LRU formatting logic from `@zay/utils` are mirrored here.
 */

/** Currencies whose minor unit is the whole unit (divisor = 1). */
export const ZERO_DECIMAL_CURRENCIES: ReadonlySet<string> = new Set([
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "IDR",
  "ISK",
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
  "IQD",
  "JOD",
  "KWD",
  "LYD",
  "OMR",
  "TND",
]);

const EM_DASH = "—";
/** Highest precision every supported `Intl.NumberFormat` implementation accepts. */
const MAX_DECIMAL_DIGITS = 20;
const MAX_FORMATTER_CACHE_SIZE = 128;
const formatterCache = new Map<string, Intl.NumberFormat>();

function setCachedFormatter(key: string, fmt: Intl.NumberFormat): Intl.NumberFormat {
  if (formatterCache.size >= MAX_FORMATTER_CACHE_SIZE) {
    const oldestKey = formatterCache.keys().next().value;

    if (oldestKey !== undefined) {
      formatterCache.delete(oldestKey);
    }
  }

  formatterCache.set(key, fmt);

  return fmt;
}

function getCachedCurrencyFormatter(
  currencyCode: string,
  decimals: number,
  locale: string,
): Intl.NumberFormat | null {
  const key = `currency:${locale}:${currencyCode}:${decimals}`;
  const cached = formatterCache.get(key);

  if (cached) {
    return cached;
  }

  try {
    const fmt = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: currencyCode,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });

    return setCachedFormatter(key, fmt);
  } catch {
    return null;
  }
}

function getCachedDecimalFormatter(decimals: number, locale: string): Intl.NumberFormat {
  const key = `decimal:${locale}:${decimals}`;
  const cached = formatterCache.get(key);

  if (cached) {
    return cached;
  }

  try {
    const fmt = new Intl.NumberFormat(locale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });

    return setCachedFormatter(key, fmt);
  } catch {
    const fallbackKey = `decimal:en-US:${decimals}`;
    const cachedFallback = formatterCache.get(fallbackKey);

    if (cachedFallback) {
      return cachedFallback;
    }

    const fmt = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });

    return setCachedFormatter(fallbackKey, fmt);
  }
}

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

function isValidPrecision(digits: number | undefined): digits is number {
  return (
    digits !== undefined && Number.isInteger(digits) && digits >= 0 && digits <= MAX_DECIMAL_DIGITS
  );
}

export interface FormatMinorUnitsOptions {
  /**
   * Overrides the currency-derived precision. Values other than whole numbers from 0 to 20
   * are ignored, because scaling by them would show a wrong amount.
   */
  decimalDigits?: number;
  locale?: string;
}

/**
 * Formats a minor-unit amount into a localized currency string.
 *
 * Handles zero-decimal (`MMK`, `JPY`), three-decimal (`KWD`, `BHD`), negative
 * amounts (normalizing `-0` to `0`), custom currency codes, and
 * non-finite amounts or blank currency codes (`—`). Invalid locales fall back to `en-US` digits
 * followed by the currency code.
 */
export function formatMinorUnits(
  minorAmount: number,
  currencyCode: string,
  options: FormatMinorUnitsOptions = {},
): string {
  const upper = currencyCode.trim().toUpperCase();

  if (!Number.isFinite(minorAmount) || !upper) {
    return EM_DASH;
  }

  const locale = options.locale ?? "en-US";
  const decimalDigits = isValidPrecision(options.decimalDigits)
    ? options.decimalDigits
    : getCurrencyDecimalDigits(upper);
  const rawMajor = minorAmount / 10 ** decimalDigits;
  const majorAmount = rawMajor === 0 ? 0 : rawMajor;

  // Keep familiar Myanmar e-commerce formatting ("45,000 MMK") without fractions.
  if (upper === "MMK" && decimalDigits === 0) {
    const formatted = getCachedDecimalFormatter(0, locale).format(majorAmount);
    return `${formatted} MMK`;
  }

  const formatter = getCachedCurrencyFormatter(upper, decimalDigits, locale);

  if (formatter) {
    return formatter.format(majorAmount);
  }

  const formatted = getCachedDecimalFormatter(decimalDigits, locale).format(majorAmount);

  return `${formatted} ${upper}`;
}
