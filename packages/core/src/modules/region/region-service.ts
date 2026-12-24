import type { RegionRepository } from "@zay/db/internal";
import {
  type CreateRegionInput,
  type CurrencyDTO,
  createRegionSchema,
  type EventBusLike,
  type RegionDTO,
  type RemoteQueryFindAllOptions,
  type UpdateRegionInput,
  updateRegionSchema,
} from "@zay/types";

export class RegionService {
  constructor(
    private readonly repo: RegionRepository,
    private readonly events?: EventBusLike,
  ) {}

  listCurrencies(): Promise<CurrencyDTO[]> {
    return this.repo.listCurrencies();
  }

  upsertCurrency(currency: CurrencyDTO): Promise<CurrencyDTO> {
    return this.repo.upsertCurrency(currency);
  }

  list(options?: RemoteQueryFindAllOptions): Promise<RegionDTO[]> {
    return this.repo.list(options);
  }

  retrieve(id: string): Promise<RegionDTO | null> {
    return this.repo.findById(id);
  }

  findByIds(ids: string[]): Promise<RegionDTO[]> {
    return this.repo.findByIds(ids);
  }

  async create(rawInput: CreateRegionInput): Promise<RegionDTO> {
    const parsed = createRegionSchema.parse(rawInput);
    const region = await this.repo.create(parsed);
    await this.events?.emit("region.created", {
      regionId: region.id,
      currencyCode: region.currencyCode,
    });

    return region;
  }

  async update(id: string, rawInput: UpdateRegionInput): Promise<RegionDTO | null> {
    const parsed = updateRegionSchema.parse(rawInput);
    return this.repo.update(id, parsed);
  }

  delete(id: string): Promise<boolean> {
    return this.repo.softDelete(id);
  }
}
