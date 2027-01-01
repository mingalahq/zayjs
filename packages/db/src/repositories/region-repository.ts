import type {
  CreateRegionInput,
  CurrencyDTO,
  RegionCountryDTO,
  RegionDTO,
  RemoteQueryFindAllOptions,
  UpdateRegionInput,
} from "@zay/types";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { withPersistenceErrors } from "../errors.js";
import { generateEntityId } from "../id.js";
import { currencies, regionCountries, regions } from "../schemas/region.js";

export interface RegionRepository {
  listCurrencies(): Promise<CurrencyDTO[]>;
  upsertCurrency(currency: CurrencyDTO): Promise<CurrencyDTO>;
  list(options?: RemoteQueryFindAllOptions): Promise<RegionDTO[]>;
  findById(id: string): Promise<RegionDTO | null>;
  findByIds(ids: string[]): Promise<RegionDTO[]>;
  create(
    input: Required<Omit<CreateRegionInput, "metadata">> & { metadata?: Record<string, unknown> },
  ): Promise<RegionDTO>;
  update(id: string, input: UpdateRegionInput): Promise<RegionDTO | null>;
  softDelete(id: string): Promise<boolean>;
}

export class PostgresRegionRepository implements RegionRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  async listCurrencies(): Promise<CurrencyDTO[]> {
    return this.db.select().from(currencies);
  }

  async upsertCurrency(currency: CurrencyDTO): Promise<CurrencyDTO> {
    const normalized = { ...currency, code: currency.code.toLowerCase() };
    await this.db
      .insert(currencies)
      .values(normalized)
      .onConflictDoUpdate({
        target: currencies.code,
        set: {
          symbol: normalized.symbol,
          symbolNative: normalized.symbolNative,
          name: normalized.name,
          decimalDigits: normalized.decimalDigits,
        },
      });

    return normalized;
  }

  private async hydrateRegions(rows: Array<typeof regions.$inferSelect>): Promise<RegionDTO[]> {
    if (rows.length === 0) {
      return [];
    }

    const regionIds = rows.map((r) => r.id);
    const countryRows = await this.db
      .select()
      .from(regionCountries)
      .where(inArray(regionCountries.regionId, regionIds));

    const countriesByRegion = new Map<string, RegionCountryDTO[]>();

    for (const c of countryRows) {
      if (!c.regionId) {
        continue;
      }

      const list = countriesByRegion.get(c.regionId) ?? [];
      list.push(c);
      countriesByRegion.set(c.regionId, list);
    }

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      currencyCode: r.currencyCode,
      taxInclusive: r.taxInclusive,
      automaticTaxes: r.automaticTaxes,
      paymentProviderIds: r.paymentProviderIds,
      fulfillmentProviderIds: r.fulfillmentProviderIds,
      countries: countriesByRegion.get(r.id) ?? [],
      metadata: r.metadata ?? null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  async list(options: RemoteQueryFindAllOptions = {}): Promise<RegionDTO[]> {
    const query = this.db.select().from(regions).where(isNull(regions.deletedAt)).$dynamic();
    const rows = await (options.limit === undefined ? query : query.limit(options.limit));
    return this.hydrateRegions(rows);
  }

  async findById(id: string): Promise<RegionDTO | null> {
    const rows = await this.db
      .select()
      .from(regions)
      .where(and(eq(regions.id, id), isNull(regions.deletedAt)))
      .limit(1);
    const hydrated = await this.hydrateRegions(rows);

    return hydrated[0] ?? null;
  }

  async findByIds(ids: string[]): Promise<RegionDTO[]> {
    if (ids.length === 0) {
      return [];
    }

    const rows = await this.db
      .select()
      .from(regions)
      .where(and(inArray(regions.id, ids), isNull(regions.deletedAt)));

    return this.hydrateRegions(rows);
  }

  async create(
    input: Required<Omit<CreateRegionInput, "metadata">> & {
      metadata?: Record<string, unknown>;
    },
  ): Promise<RegionDTO> {
    const currencyCode = input.currencyCode.toLowerCase();
    await this.db
      .insert(currencies)
      .values({
        code: currencyCode,
        symbol: currencyCode.toUpperCase(),
        symbolNative: currencyCode.toUpperCase(),
        name: currencyCode.toUpperCase(),
        decimalDigits: 2,
      })
      .onConflictDoNothing();

    const id = generateEntityId("reg");
    const [inserted] = await this.db
      .insert(regions)
      .values({
        id,
        name: input.name,
        currencyCode,
        taxInclusive: input.taxInclusive,
        automaticTaxes: input.automaticTaxes,
        paymentProviderIds: input.paymentProviderIds,
        fulfillmentProviderIds: input.fulfillmentProviderIds,
        metadata: input.metadata ?? null,
      })
      .returning();

    for (const c of input.countries) {
      await this.db
        .insert(regionCountries)
        .values({
          iso2: c.iso2.toLowerCase(),
          iso3: (c.iso3 ?? `${c.iso2}x`).toLowerCase(),
          name: c.name.toUpperCase(),
          displayName: c.displayName ?? c.name,
          regionId: id,
        })
        .onConflictDoUpdate({
          target: regionCountries.iso2,
          set: { regionId: id },
        });
    }

    const hydrated = await this.hydrateRegions(inserted ? [inserted] : []);

    return hydrated[0]!;
  }

  async update(id: string, input: UpdateRegionInput): Promise<RegionDTO | null> {
    return withPersistenceErrors(async () => {
      const updateValues: Partial<typeof regions.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (input.name !== undefined) {
        updateValues.name = input.name;
      }

      if (input.currencyCode !== undefined) {
        updateValues.currencyCode = input.currencyCode.toLowerCase();
      }

      if (input.taxInclusive !== undefined) {
        updateValues.taxInclusive = input.taxInclusive;
      }

      if (input.automaticTaxes !== undefined) {
        updateValues.automaticTaxes = input.automaticTaxes;
      }

      if (input.paymentProviderIds !== undefined) {
        updateValues.paymentProviderIds = input.paymentProviderIds;
      }

      if (input.fulfillmentProviderIds !== undefined) {
        updateValues.fulfillmentProviderIds = input.fulfillmentProviderIds;
      }

      if (input.metadata !== undefined) {
        updateValues.metadata = input.metadata;
      }

      const rows = await this.db
        .update(regions)
        .set(updateValues)
        .where(and(eq(regions.id, id), isNull(regions.deletedAt)))
        .returning();

      const hydrated = await this.hydrateRegions(rows);

      return hydrated[0] ?? null;
    });
  }

  async softDelete(id: string): Promise<boolean> {
    const rows = await this.db
      .update(regions)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(regions.id, id), isNull(regions.deletedAt)))
      .returning({ id: regions.id });

    return rows.length > 0;
  }
}
