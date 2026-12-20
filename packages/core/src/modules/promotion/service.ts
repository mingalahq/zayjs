import type { PromotionRepository } from "@zay/db/internal";
import {
  type CreatePromotionInput,
  createPromotionSchema,
  type PromotionDTO,
  type UpdatePromotionInput,
  updatePromotionSchema,
} from "@zay/types";

export class PromotionService {
  constructor(private readonly repo: PromotionRepository) {}

  list(): Promise<PromotionDTO[]> {
    return this.repo.list();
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

  create(rawInput: CreatePromotionInput): Promise<PromotionDTO> {
    const parsed = createPromotionSchema.parse(rawInput);
    return this.repo.create(parsed);
  }

  update(id: string, rawInput: UpdatePromotionInput): Promise<PromotionDTO | null> {
    const parsed = updatePromotionSchema.parse(rawInput);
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

  async calculateDiscount(
    promoCodes: string[],
    subtotal: number,
    currencyCode: string,
    now = new Date(),
  ): Promise<{ discountTotal: number; appliedPromotions: PromotionDTO[] }> {
    let remaining = Math.max(0, subtotal);
    let totalDiscount = 0;
    const appliedPromotions: PromotionDTO[] = [];

    if (promoCodes.length === 0) {
      return { discountTotal: 0, appliedPromotions };
    }

    const promoByCode = new Map<string, PromotionDTO>();

    if (this.repo.findByCodes) {
      const loaded = await this.repo.findByCodes(promoCodes);

      for (const promo of loaded) {
        promoByCode.set(promo.code.trim().toUpperCase(), promo);
      }
    }

    for (const code of promoCodes) {
      const normalized = code.trim().toUpperCase();
      const promo = this.repo.findByCodes
        ? (promoByCode.get(normalized) ?? null)
        : await this.repo.findByCode(code);

      if (!promo || !this.isEligible(promo, currencyCode, now)) {
        continue;
      }

      const discount =
        promo.valueType === "percentage"
          ? Math.round((remaining * Math.min(100, promo.value)) / 100)
          : Math.min(remaining, promo.value);

      if (discount > 0) {
        totalDiscount += discount;
        remaining -= discount;
        appliedPromotions.push(promo);
      }
    }

    return { discountTotal: totalDiscount, appliedPromotions };
  }
}
