import type { CampaignRepository, PromotionRepository } from "@zay/db/internal";
import {
  type CampaignDTO,
  type CreatePromotionInput,
  createPromotionSchema,
  dateWindowSchema,
  type PromotionDTO,
  type PromotionRuleDTO,
  type RemoteQueryFindAllOptions,
  type UpdatePromotionInput,
  updatePromotionSchema,
} from "@zay/types";
import { ZodError } from "zod";

export interface PromotionEvaluationItem {
  productId: string;
  categoryIds?: string[];
  lineTotal: number;
}

export interface PromotionEvaluationContext {
  currencyCode: string;
  regionId?: string | null;
  salesChannelId?: string | null;
  customerId?: string | null;
  productIds?: string[];
  categoryIds?: string[];
  customerGroupIds?: string[];
  items?: PromotionEvaluationItem[];
  now?: Date;
}

function matchesItemRule(rule: PromotionRuleDTO, item: PromotionEvaluationItem): boolean {
  const ruleValues = rule.values.map((v) => v.toLowerCase());
  const targets =
    rule.attribute === "product_id"
      ? [item.productId.toLowerCase()]
      : (item.categoryIds ?? []).map((id) => id.toLowerCase());

  if (rule.operator === "ne") {
    return targets.every((t) => !ruleValues.includes(t));
  }

  return targets.some((t) => ruleValues.includes(t));
}

function computeDiscountableBase(
  rules: PromotionRuleDTO[],
  remaining: number,
  ctx: PromotionEvaluationContext,
): number {
  const itemRules = rules.filter(
    (r) => r.attribute === "product_id" || r.attribute === "category_id",
  );

  if (itemRules.length === 0 || !ctx.items || ctx.items.length === 0) {
    return remaining;
  }

  let eligibleTotal = 0;

  for (const item of ctx.items) {
    if (itemRules.every((rule) => matchesItemRule(rule, item))) {
      eligibleTotal += Math.max(0, item.lineTotal);
    }
  }

  return Math.min(remaining, eligibleTotal);
}

function matchesRule(rule: PromotionRuleDTO, ctx: PromotionEvaluationContext): boolean {
  const ruleValues = rule.values.map((v) => v.toLowerCase());
  let targets: string[] = [];

  switch (rule.attribute) {
    case "currency_code":
      targets = [ctx.currencyCode.toLowerCase()];
      break;
    case "product_id":
      targets = (ctx.productIds ?? []).map((id) => id.toLowerCase());
      break;
    case "category_id":
      targets = (ctx.categoryIds ?? []).map((id) => id.toLowerCase());
      break;
    case "customer_group_id":
      targets = (ctx.customerGroupIds ?? []).map((id) => id.toLowerCase());
      break;
    default:
      return true;
  }

  if (rule.operator === "ne") {
    return targets.every((t) => !ruleValues.includes(t));
  }

  return targets.some((t) => ruleValues.includes(t));
}

function promotionFieldError(
  field: "value" | "currencyCode" | "campaignId",
  message: string,
): ZodError {
  return new ZodError([{ code: "custom", path: [field], message }]);
}

export class PromotionService {
  constructor(
    private readonly repo: PromotionRepository,
    private readonly campaignRepo?: CampaignRepository,
  ) {}

  list(options?: RemoteQueryFindAllOptions): Promise<PromotionDTO[]> {
    return this.repo.list(options);
  }

  retrieve(id: string): Promise<PromotionDTO | null> {
    return this.repo.findById(id);
  }

  findByIds(ids: string[]): Promise<PromotionDTO[]> {
    return this.repo.findByIds(ids);
  }

  findByCode(code: string): Promise<PromotionDTO | null> {
    return this.repo.findByCode(code);
  }

  private async assertCampaignExists(campaignId: string | null | undefined): Promise<void> {
    if (!campaignId || !this.campaignRepo) {
      return;
    }

    const campaign = await this.campaignRepo.findCampaignById(campaignId);

    if (!campaign) {
      throw promotionFieldError("campaignId", "Campaign not found");
    }
  }

  async create(rawInput: CreatePromotionInput): Promise<PromotionDTO> {
    const parsed = createPromotionSchema.parse(rawInput);
    await this.assertCampaignExists(parsed.campaignId);
    return this.repo.create(parsed);
  }

  async update(id: string, rawInput: UpdatePromotionInput): Promise<PromotionDTO | null> {
    const parsed = updatePromotionSchema.parse(rawInput);
    const existing = await this.repo.findById(id);

    if (!existing) {
      return null;
    }

    const effectiveType = parsed.valueType ?? existing.valueType;
    const effectiveValue = parsed.value ?? existing.value;

    if (effectiveType === "percentage" && effectiveValue > 100) {
      throw promotionFieldError("value", "Percentage discount cannot exceed 100");
    }

    const changesDiscount =
      parsed.valueType !== undefined ||
      parsed.value !== undefined ||
      parsed.currencyCode !== undefined;
    const effectiveCurrency =
      parsed.currencyCode === undefined ? existing.currencyCode : parsed.currencyCode;

    // Checked only when the discount changes, so legacy promotions stay editable.
    if (changesDiscount && effectiveType === "fixed" && !effectiveCurrency) {
      throw promotionFieldError("currencyCode", "Currency is required for fixed-amount promotions");
    }

    // Stored windows are re-checked only when a date changes, so legacy rows stay editable.
    if (parsed.startsAt !== undefined || parsed.endsAt !== undefined) {
      dateWindowSchema.parse({
        startsAt: parsed.startsAt === undefined ? existing.startsAt : parsed.startsAt,
        endsAt: parsed.endsAt === undefined ? existing.endsAt : parsed.endsAt,
      });
    }

    if (parsed.campaignId !== undefined) {
      await this.assertCampaignExists(parsed.campaignId);
    }

    return this.repo.update(id, parsed);
  }

  incrementUsage(id: string): Promise<boolean> {
    return this.repo.incrementUsage(id);
  }

  decrementUsage(id: string): Promise<void> {
    return this.repo.decrementUsage(id);
  }

  delete(id: string): Promise<boolean> {
    return this.repo.softDelete(id);
  }

  async retrieveCampaign(campaignId: string): Promise<CampaignDTO | null> {
    if (!this.campaignRepo) {
      return null;
    }

    return this.campaignRepo.findCampaignById(campaignId);
  }

  async reserveCampaignBudget(campaignId: string, delta: number): Promise<boolean> {
    if (!this.campaignRepo || delta <= 0) {
      return true;
    }

    const updated = await this.campaignRepo.incrementBudgetUsed(campaignId, delta);
    return updated !== null;
  }

  async releaseCampaignBudget(campaignId: string, delta: number): Promise<void> {
    if (!this.campaignRepo || delta <= 0) {
      return;
    }

    await this.campaignRepo.incrementBudgetUsed(campaignId, -delta);
  }

  isEligible(promo: PromotionDTO, currencyCode: string, now = new Date()): boolean {
    if (promo.status !== "active") {
      return false;
    }

    if (promo.currencyCode && promo.currencyCode.toLowerCase() !== currencyCode.toLowerCase()) {
      return false;
    }

    if (promo.usageLimit !== null && promo.usageCount >= promo.usageLimit) {
      return false;
    }

    const ts = now.getTime();

    if (promo.startsAt && new Date(promo.startsAt).getTime() > ts) {
      return false;
    }

    if (promo.endsAt && new Date(promo.endsAt).getTime() < ts) {
      return false;
    }

    return true;
  }

  private isCampaignWithinWindowAndBudget(
    campaign: {
      startsAt?: string | null;
      endsAt?: string | null;
      budgetLimit: number | null;
      budgetUsed: number;
    },
    nowMs: number,
  ): boolean {
    if (campaign.startsAt && new Date(campaign.startsAt).getTime() > nowMs) {
      return false;
    }

    if (campaign.endsAt && new Date(campaign.endsAt).getTime() < nowMs) {
      return false;
    }

    return campaign.budgetLimit === null || campaign.budgetUsed < campaign.budgetLimit;
  }

  async isEligibleWithContext(
    promo: PromotionDTO,
    ctx: PromotionEvaluationContext,
  ): Promise<boolean> {
    const now = ctx.now ?? new Date();

    if (!this.isEligible(promo, ctx.currencyCode, now)) {
      return false;
    }

    if (!this.campaignRepo) {
      return true;
    }

    if (promo.campaignId) {
      const campaign = await this.campaignRepo.findCampaignById(promo.campaignId);

      if (campaign && !this.isCampaignWithinWindowAndBudget(campaign, now.getTime())) {
        return false;
      }
    }

    const rules = await this.campaignRepo.listRules(promo.id);

    return rules.every((rule) => matchesRule(rule, ctx));
  }

  async calculateDiscount(
    promoCodes: string[],
    subtotal: number,
    currencyCode: string,
    now = new Date(),
    context?: Omit<PromotionEvaluationContext, "currencyCode" | "now">,
  ): Promise<{
    discountTotal: number;
    appliedPromotions: PromotionDTO[];
    discountByPromotionId: Map<string, number>;
  }> {
    let remaining = Math.max(0, subtotal);
    let totalDiscount = 0;
    const appliedPromotions: PromotionDTO[] = [];
    const discountByPromotionId = new Map<string, number>();

    if (promoCodes.length === 0) {
      return { discountTotal: 0, appliedPromotions, discountByPromotionId };
    }

    const promoByCode = new Map<string, PromotionDTO>();

    if (this.repo.findByCodes) {
      const loaded = await this.repo.findByCodes(promoCodes);

      for (const promo of loaded) {
        promoByCode.set(promo.code.trim().toUpperCase(), promo);
      }
    }

    const evalCtx: PromotionEvaluationContext = {
      currencyCode,
      now,
      ...context,
    };

    const seenPromoIds = new Set<string>();

    for (const code of promoCodes) {
      const normalized = code.trim().toUpperCase();
      const promo = this.repo.findByCodes
        ? (promoByCode.get(normalized) ?? null)
        : await this.repo.findByCode(code);

      if (!promo || seenPromoIds.has(promo.id)) {
        continue;
      }

      if (!(await this.isEligibleWithContext(promo, evalCtx))) {
        continue;
      }

      seenPromoIds.add(promo.id);

      const rules = this.campaignRepo ? await this.campaignRepo.listRules(promo.id) : [];
      const discountableBase = computeDiscountableBase(rules, remaining, evalCtx);
      const discount =
        promo.valueType === "percentage"
          ? Math.round((discountableBase * Math.min(100, promo.value)) / 100)
          : Math.min(discountableBase, promo.value);

      if (discount > 0) {
        totalDiscount += discount;
        remaining -= discount;
        appliedPromotions.push(promo);
        discountByPromotionId.set(promo.id, discount);
      }
    }

    return { discountTotal: totalDiscount, appliedPromotions, discountByPromotionId };
  }
}
