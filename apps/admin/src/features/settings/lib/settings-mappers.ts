import { DEFAULT_COUNTRY_CODE, getCountryPreset } from "@zay/utils";
import type {
  FulfillmentSetFormValues,
  RegionFormValues,
  SalesChannelFormValues,
  ServiceZoneFormValues,
  ShippingOptionFormValues,
  StockLocationFormValues,
  StoreFormValues,
  TaxRateFormValues,
  TaxRegionFormValues,
} from "../schemas/settings-schema";

export function buildStoreSettingsPayload(values: StoreFormValues) {
  const defaultCurrencyCode = values.defaultCurrencyCode.toLowerCase();
  const supportedCurrencyCodes = Array.from(
    new Set([
      defaultCurrencyCode,
      ...values.supportedCurrencyCodes.map((code) => code.toLowerCase()),
    ]),
  );

  return {
    name: values.name,
    defaultCurrencyCode,
    supportedCurrencyCodes,
    defaultRegionId: values.defaultRegionId || null,
    defaultSalesChannelId: values.defaultSalesChannelId || null,
    defaultLocationId: values.defaultLocationId || null,
  };
}

export function buildRegionCountries(iso2Codes: string[]) {
  return iso2Codes
    .map((raw) => raw.trim().toLowerCase().slice(0, 2))
    .filter((iso2) => iso2.length === 2)
    .map((iso2) => {
      const preset = getCountryPreset(iso2);
      const name = preset?.name ?? iso2.toUpperCase();
      return { iso2, iso3: preset?.iso3, name, displayName: name };
    });
}

export function buildRegionPayload(values: RegionFormValues) {
  return {
    name: values.name,
    currencyCode: values.currencyCode.toLowerCase(),
    taxInclusive: values.taxInclusive,
    automaticTaxes: values.automaticTaxes,
    countries: buildRegionCountries(values.countryCodes),
  };
}

export function buildTaxRegionPayload(values: TaxRegionFormValues) {
  return {
    countryCode: values.countryCode.toLowerCase(),
    provinceCode: values.provinceCode?.trim() || null,
    defaultRate: values.defaultRate,
    isTaxInclusive: values.isTaxInclusive,
  };
}

export function buildTaxRatePayload(values: TaxRateFormValues) {
  const rules =
    values.ruleReference !== "none" && values.ruleReferenceId?.trim()
      ? [{ reference: values.ruleReference, referenceId: values.ruleReferenceId.trim() }]
      : [];

  return {
    name: values.name,
    code: values.code || null,
    rate: values.rate,
    isDefault: values.isDefault,
    rules,
  };
}

export function buildStockLocationPayload(values: StockLocationFormValues) {
  const address =
    values.address1 && values.city
      ? {
          address1: values.address1,
          city: values.city,
          countryCode: values.countryCode.toLowerCase() || DEFAULT_COUNTRY_CODE,
        }
      : null;

  return {
    name: values.name,
    address,
  };
}

export function buildSalesChannelPayload(values: SalesChannelFormValues) {
  return {
    name: values.name,
    description: values.description || null,
    isDefault: values.isDefault,
  };
}

export function buildFulfillmentSetPayload(values: FulfillmentSetFormValues) {
  return {
    name: values.name,
    type: values.type,
    stockLocationId: values.stockLocationId || undefined,
  };
}

export function buildServiceZonePayload(values: ServiceZoneFormValues) {
  const countryCodes = values.countryCodes
    .map((code) => code.trim().toLowerCase())
    .filter((code) => code.length === 2);

  if (countryCodes.length === 0) {
    return null;
  }

  return {
    name: values.name,
    geoZones: countryCodes.map((countryCode) => ({ type: "country" as const, countryCode })),
  };
}

export function buildShippingOptionPayload(
  serviceZoneId: string,
  values: ShippingOptionFormValues,
) {
  return {
    serviceZoneId,
    name: values.name,
    amount: values.amount,
    currencyCode: values.currencyCode.toLowerCase(),
    shippingProfileId: values.shippingProfileId || null,
  };
}

export function buildOptionalSelectOptions<T extends { id: string; name: string }>(
  items: readonly T[],
): Array<{ value: string; label: string }> {
  return [
    { value: "", label: "None" },
    ...items.map((item) => ({ value: item.id, label: item.name })),
  ];
}

export function computeChannelSyncDiff(
  previousChannelIds: readonly string[],
  nextChannelIds: readonly string[],
): { add: string[]; remove: string[] } {
  const previousSet = new Set(previousChannelIds);
  const nextSet = new Set(nextChannelIds);

  return {
    add: nextChannelIds.filter((id) => !previousSet.has(id)),
    remove: Array.from(previousSet).filter((id) => !nextSet.has(id)),
  };
}

export function buildCreateWebhookPayload(values: {
  url: string;
  description?: string;
  events: string[];
}) {
  return {
    url: values.url,
    description: values.description || null,
    events: values.events,
    isActive: true,
  };
}

export function buildCreateCampaignPayload(values: {
  name: string;
  campaignIdentifier: string;
  description?: string;
  budgetType: "usage" | "spend";
  budgetLimit?: number | null;
}) {
  return {
    name: values.name,
    campaignIdentifier: values.campaignIdentifier,
    description: values.description || null,
    budgetType: values.budgetType,
    budgetLimit: values.budgetLimit ?? null,
  };
}
