import type {
  CreateTaxRateInput,
  CreateTaxRegionInput,
  TaxRateDTO,
  TaxRateRuleDTO,
  TaxRegionDTO,
  TaxRuleReference,
  UpdateTaxRateInput,
  UpdateTaxRegionInput,
} from "@zay/types";
import { desc, eq, inArray } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { withPersistenceErrors } from "../errors.js";
import { generateEntityId } from "../id.js";
import { taxRateRules, taxRates, taxRegions } from "../schemas/tax.js";

export interface TaxRepository {
  listRegions(): Promise<TaxRegionDTO[]>;
  findRegionById(id: string): Promise<TaxRegionDTO | null>;
  findRegionByCountry(
    countryCode: string,
    provinceCode?: string | null,
  ): Promise<TaxRegionDTO | null>;
  createRegion(input: CreateTaxRegionInput): Promise<TaxRegionDTO>;
  updateRegion(id: string, input: UpdateTaxRegionInput): Promise<TaxRegionDTO | null>;
  deleteRegion(id: string): Promise<boolean>;
  createRate(regionId: string, input: CreateTaxRateInput): Promise<TaxRateDTO>;
  updateRate(rateId: string, input: UpdateTaxRateInput): Promise<TaxRateDTO | null>;
  deleteRate(rateId: string): Promise<boolean>;
}

export class PostgresTaxRepository implements TaxRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  private async hydrateRegions(
    regionRows: Array<typeof taxRegions.$inferSelect>,
  ): Promise<TaxRegionDTO[]> {
    if (regionRows.length === 0) {
      return [];
    }

    const regionIds = regionRows.map((r) => r.id);
    const rateRows = await this.db
      .select()
      .from(taxRates)
      .where(inArray(taxRates.taxRegionId, regionIds));

    const rateIds = rateRows.map((r) => r.id);
    const ruleRows =
      rateIds.length > 0
        ? await this.db.select().from(taxRateRules).where(inArray(taxRateRules.taxRateId, rateIds))
        : [];

    const rulesByRate = new Map<string, TaxRateRuleDTO[]>();

    for (const rule of ruleRows) {
      const list = rulesByRate.get(rule.taxRateId) ?? [];
      list.push({
        id: rule.id,
        reference: rule.reference as TaxRuleReference,
        referenceId: rule.referenceId,
      });
      rulesByRate.set(rule.taxRateId, list);
    }

    const ratesByRegion = new Map<string, TaxRateDTO[]>();

    for (const rate of rateRows) {
      const list = ratesByRegion.get(rate.taxRegionId) ?? [];
      list.push({
        id: rate.id,
        taxRegionId: rate.taxRegionId,
        name: rate.name,
        code: rate.code ?? null,
        rate: rate.rate,
        isDefault: rate.isDefault,
        isCombinable: rate.isCombinable,
        rules: rulesByRate.get(rate.id) ?? [],
        createdAt: rate.createdAt.toISOString(),
      });
      ratesByRegion.set(rate.taxRegionId, list);
    }

    return regionRows.map((r) => ({
      id: r.id,
      countryCode: r.countryCode,
      provinceCode: r.provinceCode ?? null,
      defaultRate: r.defaultRate,
      isTaxInclusive: r.isTaxInclusive,
      providerId: r.providerId,
      rates: ratesByRegion.get(r.id) ?? [],
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  async listRegions(): Promise<TaxRegionDTO[]> {
    const rows = await this.db.select().from(taxRegions).orderBy(desc(taxRegions.createdAt));
    return this.hydrateRegions(rows);
  }

  async findRegionById(id: string): Promise<TaxRegionDTO | null> {
    const rows = await this.db.select().from(taxRegions).where(eq(taxRegions.id, id)).limit(1);
    const [hydrated] = await this.hydrateRegions(rows);

    return hydrated ?? null;
  }

  async findRegionByCountry(
    countryCode: string,
    provinceCode?: string | null,
  ): Promise<TaxRegionDTO | null> {
    const cc = countryCode.toLowerCase();
    const pc = provinceCode?.toLowerCase() ?? null;
    const rows = await this.db.select().from(taxRegions).where(eq(taxRegions.countryCode, cc));

    if (rows.length === 0) {
      return null;
    }

    const exact = pc ? rows.find((r) => r.provinceCode === pc) : undefined;
    const fallback = rows.find((r) => r.provinceCode === null) ?? rows[0]!;
    const [hydrated] = await this.hydrateRegions([exact ?? fallback]);

    return hydrated ?? null;
  }

  async createRegion(input: CreateTaxRegionInput): Promise<TaxRegionDTO> {
    return withPersistenceErrors(async () => {
      const now = new Date();
      const [row] = await this.db
        .insert(taxRegions)
        .values({
          id: generateEntityId("txreg"),
          countryCode: input.countryCode.toLowerCase(),
          provinceCode: input.provinceCode ? input.provinceCode.toLowerCase() : null,
          defaultRate: input.defaultRate ?? 0,
          isTaxInclusive: input.isTaxInclusive ?? false,
          providerId: input.providerId ?? "system",
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      const [hydrated] = await this.hydrateRegions([row!]);

      return hydrated!;
    });
  }

  async updateRegion(id: string, input: UpdateTaxRegionInput): Promise<TaxRegionDTO | null> {
    const [row] = await this.db
      .update(taxRegions)
      .set({
        ...(input.defaultRate !== undefined ? { defaultRate: input.defaultRate } : {}),
        ...(input.isTaxInclusive !== undefined ? { isTaxInclusive: input.isTaxInclusive } : {}),
        ...(input.providerId !== undefined ? { providerId: input.providerId } : {}),
        updatedAt: new Date(),
      })
      .where(eq(taxRegions.id, id))
      .returning();

    if (!row) {
      return null;
    }

    const [hydrated] = await this.hydrateRegions([row]);

    return hydrated ?? null;
  }

  async deleteRegion(id: string): Promise<boolean> {
    const rows = await this.db
      .delete(taxRegions)
      .where(eq(taxRegions.id, id))
      .returning({ id: taxRegions.id });

    return rows.length > 0;
  }

  async createRate(regionId: string, input: CreateTaxRateInput): Promise<TaxRateDTO> {
    return withPersistenceErrors(() =>
      this.db.transaction(async (tx) => {
        const rateId = generateEntityId("txr");
        const [row] = await tx
          .insert(taxRates)
          .values({
            id: rateId,
            taxRegionId: regionId,
            name: input.name,
            code: input.code ?? null,
            rate: input.rate,
            isDefault: input.isDefault ?? false,
            isCombinable: input.isCombinable ?? false,
          })
          .returning();

        if (!row) {
          throw new Error("Failed to create tax rate.");
        }

        const ruleInputs = input.rules ?? [];
        const rules: TaxRateRuleDTO[] = ruleInputs.map((rule) => ({
          id: generateEntityId("txrr"),
          reference: rule.reference,
          referenceId: rule.referenceId,
        }));

        if (rules.length > 0) {
          await tx.insert(taxRateRules).values(
            rules.map((rule) => ({
              id: rule.id,
              taxRateId: rateId,
              reference: rule.reference,
              referenceId: rule.referenceId,
            })),
          );
        }

        return {
          id: row.id,
          taxRegionId: row.taxRegionId,
          name: row.name,
          code: row.code ?? null,
          rate: row.rate,
          isDefault: row.isDefault,
          isCombinable: row.isCombinable,
          rules,
          createdAt: row.createdAt.toISOString(),
        };
      }),
    );
  }

  private buildTaxRatePatch(input: UpdateTaxRateInput): Partial<typeof taxRates.$inferInsert> {
    const patch: Partial<typeof taxRates.$inferInsert> = {};

    if (input.name !== undefined) {
      patch.name = input.name;
    }

    if (input.code !== undefined) {
      patch.code = input.code;
    }

    if (input.rate !== undefined) {
      patch.rate = input.rate;
    }

    if (input.isDefault !== undefined) {
      patch.isDefault = input.isDefault;
    }

    if (input.isCombinable !== undefined) {
      patch.isCombinable = input.isCombinable;
    }

    return patch;
  }

  async updateRate(rateId: string, input: UpdateTaxRateInput): Promise<TaxRateDTO | null> {
    const patch = this.buildTaxRatePatch(input);

    return withPersistenceErrors(() =>
      this.db.transaction(async (tx) => {
        const [row] = await tx
          .update(taxRates)
          .set(patch)
          .where(eq(taxRates.id, rateId))
          .returning();

        if (!row) {
          return null;
        }

        if (input.rules) {
          await tx.delete(taxRateRules).where(eq(taxRateRules.taxRateId, rateId));

          if (input.rules.length > 0) {
            await tx.insert(taxRateRules).values(
              input.rules.map((rule) => ({
                id: generateEntityId("txrr"),
                taxRateId: rateId,
                reference: rule.reference,
                referenceId: rule.referenceId,
              })),
            );
          }
        }

        const ruleRows = await tx
          .select()
          .from(taxRateRules)
          .where(eq(taxRateRules.taxRateId, rateId));

        return {
          id: row.id,
          taxRegionId: row.taxRegionId,
          name: row.name,
          code: row.code ?? null,
          rate: row.rate,
          isDefault: row.isDefault,
          isCombinable: row.isCombinable,
          rules: ruleRows.map((ruleRow) => ({
            id: ruleRow.id,
            reference: ruleRow.reference as TaxRuleReference,
            referenceId: ruleRow.referenceId,
          })),
          createdAt: row.createdAt.toISOString(),
        };
      }),
    );
  }

  async deleteRate(rateId: string): Promise<boolean> {
    const rows = await this.db
      .delete(taxRates)
      .where(eq(taxRates.id, rateId))
      .returning({ id: taxRates.id });

    return rows.length > 0;
  }
}
