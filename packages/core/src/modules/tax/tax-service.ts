import type { TaxRepository } from "@zay/db/internal";
import {
  type CreateTaxRateInput,
  type CreateTaxRegionInput,
  createTaxRateSchema,
  createTaxRegionSchema,
  type TaxCalculationInput,
  type TaxCalculationResult,
  type TaxProvider,
  type TaxRateDTO,
  type TaxRegionDTO,
  type UpdateTaxRateInput,
  type UpdateTaxRegionInput,
  updateTaxRateSchema,
  updateTaxRegionSchema,
  ZAY_ERROR_CODES,
} from "@zay/types";
import { ZayHttpError } from "#http/utils";

export class TaxService {
  constructor(private readonly repo: TaxRepository) {}

  listRegions(): Promise<TaxRegionDTO[]> {
    return this.repo.listRegions();
  }

  retrieveRegion(id: string): Promise<TaxRegionDTO | null> {
    return this.repo.findRegionById(id);
  }

  findRegionByCountry(
    countryCode: string,
    provinceCode?: string | null,
  ): Promise<TaxRegionDTO | null> {
    return this.repo.findRegionByCountry(countryCode, provinceCode);
  }

  createRegion(rawInput: CreateTaxRegionInput): Promise<TaxRegionDTO> {
    const parsed = createTaxRegionSchema.parse(rawInput);
    return this.repo.createRegion(parsed);
  }

  updateRegion(id: string, rawInput: UpdateTaxRegionInput): Promise<TaxRegionDTO | null> {
    const parsed = updateTaxRegionSchema.parse(rawInput);
    return this.repo.updateRegion(id, parsed);
  }

  deleteRegion(id: string): Promise<boolean> {
    return this.repo.deleteRegion(id);
  }

  async createRate(regionId: string, rawInput: CreateTaxRateInput): Promise<TaxRateDTO> {
    const region = await this.repo.findRegionById(regionId);

    if (!region) {
      throw new ZayHttpError(404, ZAY_ERROR_CODES.NOT_FOUND, `Tax region "${regionId}" not found`);
    }

    const parsed = createTaxRateSchema.parse(rawInput);

    return this.repo.createRate(regionId, parsed);
  }

  updateRate(rateId: string, rawInput: UpdateTaxRateInput): Promise<TaxRateDTO | null> {
    const parsed = updateTaxRateSchema.parse(rawInput);
    return this.repo.updateRate(rateId, parsed);
  }

  deleteRate(rateId: string): Promise<boolean> {
    return this.repo.deleteRate(rateId);
  }
}

/**
 * Region-aware TaxProvider reading configured Tax Regions & Override Rates from DB,
 * falling back transparently to the built-in FlatRateTaxProvider when a country has no Tax Region.
 */
export class DatabaseTaxProvider implements TaxProvider {
  readonly id = "tax-region";

  constructor(
    private readonly taxService: TaxService,
    private readonly fallback: TaxProvider,
  ) {}

  async calculateTaxLines(input: TaxCalculationInput): Promise<TaxCalculationResult> {
    const countryCode = input.countryCode?.toLowerCase();

    if (!countryCode) {
      return this.fallback.calculateTaxLines(input);
    }

    const region = await this.taxService.findRegionByCountry(countryCode);

    if (!region) {
      return this.fallback.calculateTaxLines(input);
    }

    const defaultRateRow = region.rates.find((r) => r.isDefault);
    const defaultRatePct = defaultRateRow?.rate ?? region.defaultRate;
    const defaultTaxName = defaultRateRow?.name ?? `${region.countryCode.toUpperCase()} Tax`;
    const isInclusive = input.taxInclusive ?? region.isTaxInclusive;

    const lines = input.items.map((item) => {
      const override = region.rates.find(
        (r) =>
          !r.isDefault &&
          r.rules.some(
            (rule) =>
              rule.referenceId === item.id || (item.taxCode && rule.referenceId === item.taxCode),
          ),
      );
      const effectivePct = override ? override.rate : defaultRatePct;
      const rateDecimal = effectivePct / 100;
      const lineTotal = item.amount * item.quantity;
      const amount = isInclusive
        ? Math.round(lineTotal - lineTotal / (1 + rateDecimal))
        : Math.round(lineTotal * rateDecimal);

      return {
        itemId: item.id,
        rate: rateDecimal,
        amount,
        name: override ? override.name : defaultTaxName,
      };
    });

    const shippingBase = input.shippingAmount ?? 0;
    const shippingRateDecimal = defaultRatePct / 100;
    let shippingTaxAmount = 0;

    if (shippingBase > 0) {
      shippingTaxAmount = isInclusive
        ? Math.round(shippingBase - shippingBase / (1 + shippingRateDecimal))
        : Math.round(shippingBase * shippingRateDecimal);
    }

    const totalTaxAmount = lines.reduce((sum, l) => sum + l.amount, 0) + shippingTaxAmount;

    return { lines, shippingTaxAmount, totalTaxAmount };
  }
}
