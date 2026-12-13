import { useMemo } from "react";
import { useRegionsList, useStoreSettings } from "@/features/settings/hooks/useSettings";

export interface ActiveCurrency {
  code: string;
  isDefault: boolean;
  regionNames: string[];
}

const EMPTY_CODES: readonly string[] = [];

/**
 * Resolves the deduplicated, ordered list of active currencies from Store Settings
 * (`defaultCurrencyCode` + `supportedCurrencyCodes`), configured Regions, and any
 * existing price codes already saved on a variant.
 */
export function useActiveCurrencies(
  extraCurrencyCodes: readonly string[] = EMPTY_CODES,
  options?: { enabled?: boolean },
): {
  currencies: ActiveCurrency[];
  defaultCurrencyCode: string;
  isLoading: boolean;
} {
  const storeQuery = useStoreSettings({ enabled: options?.enabled ?? true });
  const regionsQuery = useRegionsList({ enabled: options?.enabled ?? true });

  const store = storeQuery.data?.store;
  const regions = regionsQuery.data?.regions ?? [];

  const currencies = useMemo<ActiveCurrency[]>(() => {
    const regionMap = new Map<string, string[]>();

    for (const region of regions) {
      const code = region.currencyCode.trim().toLowerCase();

      if (!code) {
        continue;
      }

      const list = regionMap.get(code) ?? [];
      list.push(region.name);
      regionMap.set(code, list);
    }

    const defaultCode = store?.defaultCurrencyCode?.trim().toLowerCase() ?? "";
    const orderedCodes: string[] = [];
    const seen = new Set<string>();

    const addCode = (raw: string | null | undefined) => {
      const code = raw?.trim().toLowerCase();

      if (!code || seen.has(code)) {
        return;
      }

      seen.add(code);
      orderedCodes.push(code);
    };

    addCode(defaultCode);

    for (const code of store?.supportedCurrencyCodes ?? []) {
      addCode(code);
    }

    for (const code of regionMap.keys()) {
      addCode(code);
    }

    for (const code of extraCurrencyCodes) {
      addCode(code);
    }

    if (orderedCodes.length === 0) {
      orderedCodes.push("usd");
    }

    return orderedCodes.map((code) => ({
      code,
      isDefault: code === defaultCode,
      regionNames: regionMap.get(code) ?? [],
    }));
  }, [extraCurrencyCodes, regions, store?.defaultCurrencyCode, store?.supportedCurrencyCodes]);

  return {
    currencies,
    defaultCurrencyCode:
      store?.defaultCurrencyCode?.trim().toLowerCase() || currencies[0]?.code || "usd",
    isLoading: storeQuery.isLoading || regionsQuery.isLoading,
  };
}

/**
 * Converts a form map of `{ [currencyCode]: rawInputString }` into API price entries.
 * Empty strings are omitted so merchants only save prices for currencies they sell in.
 */
export function buildPricesPayload(
  priceMap: Record<string, string | undefined>,
): Array<{ currencyCode: string; amount: number }> {
  const entries: Array<{ currencyCode: string; amount: number }> = [];

  for (const [rawCode, rawVal] of Object.entries(priceMap)) {
    const code = rawCode.trim().toLowerCase();
    const trimmed = (rawVal ?? "").trim();

    if (!code || trimmed === "") {
      continue;
    }

    const amount = Number(trimmed);

    if (!Number.isInteger(amount) || amount < 0) {
      continue;
    }

    entries.push({ currencyCode: code, amount });
  }

  return entries;
}
