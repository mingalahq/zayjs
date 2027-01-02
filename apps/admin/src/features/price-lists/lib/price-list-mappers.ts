import type { ProductVariantDTO } from "@zay/types";
import type {
  AddPriceOverrideFormValues,
  CreatePriceListFormValues,
} from "../schemas/price-list-schema";

export function buildCreatePriceListPayload(values: CreatePriceListFormValues) {
  return {
    title: values.title,
    description: values.description || null,
    type: values.type,
    status: values.status,
    startsAt: values.startsAt ? new Date(values.startsAt).toISOString() : null,
    endsAt: values.endsAt ? new Date(values.endsAt).toISOString() : null,
  };
}

export function buildAddPriceOverridePayload(values: AddPriceOverrideFormValues) {
  return [
    {
      priceSetId: values.priceSetId,
      currencyCode: values.currencyCode.toLowerCase(),
      amount: values.amount,
    },
  ];
}

export function buildVariantPriceSetOptions(
  variants: readonly ProductVariantDTO[],
): Array<{ value: string; label: string }> {
  return variants
    .map((variant) => ({
      value: typeof variant.metadata?.priceSetId === "string" ? variant.metadata.priceSetId : "",
      label: `${variant.title} (${variant.sku ?? "No SKU"})`,
    }))
    .filter((option) => option.value !== "");
}
