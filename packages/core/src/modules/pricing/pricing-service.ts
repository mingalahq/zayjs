import type { PricingRepository } from "@zay/db/internal";
import {
  type CalculatedPriceDTO,
  type CreatePriceListInput,
  createPriceListSchema,
  dateWindowSchema,
  type PriceContext,
  type PriceDTO,
  type PriceInput,
  type PriceListDTO,
  type PriceSetDTO,
  priceInputSchema,
  type UpdatePriceListInput,
  updatePriceListSchema,
} from "@zay/types";

function matchesQuantityTier(price: PriceDTO, quantity: number): boolean {
  if (price.minQuantity !== null && quantity < price.minQuantity) {
    return false;
  }

  if (price.maxQuantity !== null && quantity > price.maxQuantity) {
    return false;
  }

  return true;
}

function pickLowest(candidates: PriceDTO[]): PriceDTO | null {
  if (candidates.length === 0) {
    return null;
  }

  return candidates.reduce((best, curr) => (curr.amount < best.amount ? curr : best));
}

/**
 * Isolated Pricing Engine with price-list & rule resolution semantics:
 * - PriceSet holds multi-currency + quantity-tiered base prices.
 * - PriceLists ("sale" or "override") apply when status === "active" and within [startsAt, endsAt].
 * - "override" replaces originalAmount; "sale" compares against base originalAmount and applies the lowest price.
 */
export class PricingService {
  constructor(private readonly repo: PricingRepository) {}

  createPriceSet(rawPrices: PriceInput[]): Promise<PriceSetDTO> {
    const parsed = rawPrices.map((p) => priceInputSchema.parse(p));
    return this.repo.createPriceSet(parsed);
  }

  findPriceSetsByIds(ids: string[]): Promise<PriceSetDTO[]> {
    return this.repo.findPriceSetsByIds(ids);
  }

  replacePriceSetPrices(priceSetId: string, rawPrices: PriceInput[]): Promise<PriceSetDTO | null> {
    const parsed = rawPrices.map((p) => priceInputSchema.parse(p));
    return this.repo.replacePriceSetPrices(priceSetId, parsed);
  }

  deletePriceSet(id: string): Promise<boolean> {
    return this.repo.deletePriceSet(id);
  }

  listPriceLists(): Promise<PriceListDTO[]> {
    return this.repo.listPriceLists();
  }

  retrievePriceList(id: string): Promise<PriceListDTO | null> {
    return this.repo.findPriceListById(id);
  }

  createPriceList(rawInput: CreatePriceListInput): Promise<PriceListDTO> {
    const parsed = createPriceListSchema.parse(rawInput);
    return this.repo.createPriceList(parsed);
  }

  async updatePriceList(id: string, rawInput: UpdatePriceListInput): Promise<PriceListDTO | null> {
    const parsed = updatePriceListSchema.parse(rawInput);

    // Stored windows are re-checked only when a date changes, so legacy rows stay editable.
    if (parsed.startsAt !== undefined || parsed.endsAt !== undefined) {
      const existing = await this.repo.findPriceListById(id);

      if (!existing) {
        return null;
      }

      dateWindowSchema.parse({
        startsAt: parsed.startsAt === undefined ? existing.startsAt : parsed.startsAt,
        endsAt: parsed.endsAt === undefined ? existing.endsAt : parsed.endsAt,
      });
    }

    return this.repo.updatePriceList(id, parsed);
  }

  addPricesToPriceList(
    priceListId: string,
    entries: Array<PriceInput & { priceSetId: string }>,
  ): Promise<PriceListDTO | null> {
    const parsed = entries.map((e) => ({
      ...priceInputSchema.parse(e),
      priceSetId: e.priceSetId,
    }));

    return this.repo.addPricesToPriceList(priceListId, parsed);
  }

  deletePriceList(id: string): Promise<boolean> {
    return this.repo.deletePriceList(id);
  }

  private partitionActivePriceListCandidates(
    currencyPrices: PriceDTO[],
    activeListMap: Map<string, PriceListDTO>,
  ): {
    activeOverrideCandidates: Array<{ price: PriceDTO; list: PriceListDTO }>;
    activeSaleCandidates: Array<{ price: PriceDTO; list: PriceListDTO }>;
  } {
    const activeOverrideCandidates: Array<{ price: PriceDTO; list: PriceListDTO }> = [];
    const activeSaleCandidates: Array<{ price: PriceDTO; list: PriceListDTO }> = [];

    for (const price of currencyPrices) {
      if (!price.priceListId) {
        continue;
      }

      const list = activeListMap.get(price.priceListId);

      if (!list) {
        continue;
      }

      if (list.type === "override") {
        activeOverrideCandidates.push({ price, list });
      } else {
        activeSaleCandidates.push({ price, list });
      }
    }

    return { activeOverrideCandidates, activeSaleCandidates };
  }

  async calculatePrices(
    priceSetIds: string[],
    context: PriceContext,
  ): Promise<Map<string, CalculatedPriceDTO>> {
    const result = new Map<string, CalculatedPriceDTO>();

    if (priceSetIds.length === 0) {
      return result;
    }

    const currencyCode = context.currencyCode.toLowerCase();
    const quantity = context.quantity ?? 1;
    const now = context.now ?? new Date();

    const [sets, activeLists] = await Promise.all([
      this.repo.findPriceSetsByIds(priceSetIds),
      this.repo.findActivePriceLists(now),
    ]);

    const activeListMap = new Map<string, PriceListDTO>();

    for (const pl of activeLists) {
      activeListMap.set(pl.id, pl);
    }

    for (const set of sets) {
      const currencyPrices = set.prices.filter(
        (p) => p.currencyCode.toLowerCase() === currencyCode && matchesQuantityTier(p, quantity),
      );

      const baseCandidates = currencyPrices.filter((p) => p.priceListId === null);
      const bestBase = pickLowest(baseCandidates);
      const { activeOverrideCandidates, activeSaleCandidates } =
        this.partitionActivePriceListCandidates(currencyPrices, activeListMap);

      if (activeOverrideCandidates.length > 0) {
        const bestOverride = activeOverrideCandidates.reduce((best, curr) =>
          curr.price.amount < best.price.amount ? curr : best,
        );
        result.set(set.id, {
          priceSetId: set.id,
          currencyCode,
          calculatedAmount: bestOverride.price.amount,
          originalAmount: bestOverride.price.amount,
          priceListId: bestOverride.list.id,
          priceListType: "override",
        });
        continue;
      }

      const bestSale =
        activeSaleCandidates.length > 0
          ? activeSaleCandidates.reduce((best, curr) =>
              curr.price.amount < best.price.amount ? curr : best,
            )
          : null;

      if (bestSale && (bestBase === null || bestSale.price.amount <= bestBase.amount)) {
        result.set(set.id, {
          priceSetId: set.id,
          currencyCode,
          calculatedAmount: bestSale.price.amount,
          originalAmount: bestBase ? bestBase.amount : bestSale.price.amount,
          priceListId: bestSale.list.id,
          priceListType: "sale",
        });
        continue;
      }

      result.set(set.id, {
        priceSetId: set.id,
        currencyCode,
        calculatedAmount: bestBase ? bestBase.amount : null,
        originalAmount: bestBase ? bestBase.amount : null,
        priceListId: null,
        priceListType: null,
      });
    }

    return result;
  }
}
