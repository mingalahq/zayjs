import type { StockLocationRepository } from "@zay/db/internal";
import {
  type CreateStockLocationInput,
  createStockLocationSchema,
  type EventBusLike,
  type StockLocationDTO,
  type UpdateStockLocationInput,
  updateStockLocationSchema,
} from "@zay/types";

export class StockLocationService {
  constructor(
    private readonly repo: StockLocationRepository,
    private readonly events?: EventBusLike,
  ) {}

  list(): Promise<StockLocationDTO[]> {
    return this.repo.list();
  }

  retrieve(id: string): Promise<StockLocationDTO | null> {
    return this.repo.findById(id);
  }

  findByIds(ids: string[]): Promise<StockLocationDTO[]> {
    return this.repo.findByIds(ids);
  }

  async create(rawInput: CreateStockLocationInput): Promise<StockLocationDTO> {
    const parsed = createStockLocationSchema.parse(rawInput);
    const location = await this.repo.create(parsed);
    await this.events?.emit("stock_location.created", {
      locationId: location.id,
      name: location.name,
    });

    return location;
  }

  async update(id: string, rawInput: UpdateStockLocationInput): Promise<StockLocationDTO | null> {
    const parsed = updateStockLocationSchema.parse(rawInput);
    return this.repo.update(id, parsed);
  }

  delete(id: string): Promise<boolean> {
    return this.repo.softDelete(id);
  }
}
