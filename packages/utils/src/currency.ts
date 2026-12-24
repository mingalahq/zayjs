/**
 * Zero-decimal currencies stored in whole units (divisor = 1).
 * Includes MMK per Myanmar e-commerce convention alongside ISO-4217 zero-decimal currencies.
 */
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

/**
 * Three-decimal currencies stored in 1/1000 minor units (divisor = 1000).
 */
export const THREE_DECIMAL_CURRENCIES: ReadonlySet<string> = new Set([
  "BHD",
  "IQD",
  "JOD",
  "KWD",
  "LYD",
  "OMR",
  "TND",
]);

export function getCurrencyDecimals(currencyCode: string): number {
  const upper = currencyCode.trim().toUpperCase();

  if (ZERO_DECIMAL_CURRENCIES.has(upper)) {
    return 0;
  }

  if (THREE_DECIMAL_CURRENCIES.has(upper)) {
    return 3;
  }

  return 2;
}

/** Converts minor units to a major amount. Non-finite input returns `0`, like `toMinorAmount`. */
export function toMajorAmount(minorAmount: number, currencyCode: string): number {
  if (!Number.isFinite(minorAmount)) {
    return 0;
  }

  const decimals = getCurrencyDecimals(currencyCode);
  return minorAmount / 10 ** decimals;
}

/**
 * Converts a major amount to integer minor units, rounding halves up (toward positive infinity).
 * Non-finite input returns `0`.
 *
 * @throws {RangeError} When the result exceeds `Number.MAX_SAFE_INTEGER` and would lose precision.
 */
export function toMinorAmount(majorAmount: number, currencyCode: string): number {
  if (!Number.isFinite(majorAmount)) {
    return 0;
  }

  const decimals = getCurrencyDecimals(currencyCode);
  const scaled = decimals === 0 ? majorAmount : Number(`${majorAmount}e${decimals}`);
  const rounded = Math.round(Number.isFinite(scaled) ? scaled : majorAmount * 10 ** decimals);

  if (!Number.isSafeInteger(rounded)) {
    throw new RangeError(`Amount is too large to convert to ${currencyCode} minor units.`);
  }

  return rounded === 0 ? 0 : rounded;
}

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

/** The highest precision accepted by every `Intl.NumberFormat` version. */
const MAX_DECIMAL_DIGITS = 20;

function isValidPrecision(digits: number | undefined): digits is number {
  return (
    digits !== undefined && Number.isInteger(digits) && digits >= 0 && digits <= MAX_DECIMAL_DIGITS
  );
}

export interface FormatCurrencyOptions {
  /**
   * Overrides the currency-derived minor-unit precision. Values other than whole numbers from
   * 0 to 20 are ignored, because scaling by them would show a wrong amount.
   */
  decimalDigits?: number;
  locale?: string;
}

/**
 * Formats a minor-unit commerce amount for any ISO-4217 currency using `Intl.NumberFormat`.
 * Safely handles null/undefined/NaN, zero-decimal (MMK, JPY, KRW, VND), 3-decimal (KWD, BHD),
 * negative values, thousands separators, and unknown custom currency codes. A blank currency
 * code formats as USD.
 */
export function formatCurrencyAmount(
  amount: number | null | undefined,
  currencyCode = "usd",
  options: FormatCurrencyOptions = {},
): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return "—";
  }

  const upper = (currencyCode || "usd").trim().toUpperCase() || "USD";
  const locale = options.locale ?? "en-US";
  const decimals = isValidPrecision(options.decimalDigits)
    ? options.decimalDigits
    : getCurrencyDecimals(upper);
  const rawMajor = amount / 10 ** decimals;
  const major = rawMajor === 0 ? 0 : rawMajor;

  // Keep familiar Myanmar e-commerce formatting ("45,000 MMK", "-5,000 MMK")
  if (upper === "MMK" && decimals === 0) {
    const formatted = getCachedDecimalFormatter(0, locale).format(major);
    return `${formatted} MMK`;
  }

  const formatter = getCachedCurrencyFormatter(upper, decimals, locale);

  if (formatter) {
    return formatter.format(major);
  }

  // Fallback for non-ISO custom currency codes or invalid locale
  const fallbackNumber = getCachedDecimalFormatter(decimals, locale).format(major);

  return `${fallbackNumber} ${upper}`;
}
