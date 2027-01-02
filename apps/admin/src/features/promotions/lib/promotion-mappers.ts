import { ADMIN_DEFAULTS } from "@zay/config/client";
import type { CampaignDTO, PromotionDTO } from "@zay/types";
import { formatMinorAmount } from "@/shared/lib/format";
import type { UpsertPromotionPayload } from "../api/promotions-api";
import type { PromotionFormValues } from "../schemas/promotion-schema";

export function buildPromotionPayload(values: PromotionFormValues): UpsertPromotionPayload {
  const currencyCode =
    values.valueType === "fixed"
      ? values.currencyCode.toLowerCase() || ADMIN_DEFAULTS.currencyCode
      : null;

  return {
    code: values.code,
    valueType: values.valueType,
    value: values.value,
    currencyCode,
    status: values.status,
    campaignId: values.campaignId || null,
    usageLimit: null,
  };
}

export function formatPromotionDiscount(promotion: PromotionDTO): string {
  if (promotion.valueType === "percentage") {
    return `${promotion.value}% OFF`;
  }

  return `${formatMinorAmount(promotion.value, promotion.currencyCode ?? ADMIN_DEFAULTS.currencyCode)} OFF`;
}

export function buildCampaignOptions(
  campaigns: readonly CampaignDTO[],
): Array<{ value: string; label: string }> {
  return [
    { value: "", label: "None" },
    ...campaigns.map((campaign) => ({
      value: campaign.id,
      label: `${campaign.name} (${campaign.budgetUsed} / ${campaign.budgetLimit ?? "∞"} ${campaign.budgetType})`,
    })),
  ];
}
