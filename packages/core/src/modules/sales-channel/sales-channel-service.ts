import type { SalesChannelRepository } from "@zay/db/internal";
import {
  type CreateSalesChannelInput,
  createSalesChannelSchema,
  type EventBusLike,
  type SalesChannelDTO,
  type UpdateSalesChannelInput,
  updateSalesChannelSchema,
} from "@zay/types";

export class SalesChannelService {
  constructor(
    private readonly repo: SalesChannelRepository,
    private readonly events?: EventBusLike,
  ) {}

  list(): Promise<SalesChannelDTO[]> {
    return this.repo.list();
  }

  retrieve(id: string): Promise<SalesChannelDTO | null> {
    return this.repo.findById(id);
  }

  findByIds(ids: string[]): Promise<SalesChannelDTO[]> {
    return this.repo.findByIds(ids);
  }

  findDefault(): Promise<SalesChannelDTO | null> {
    return this.repo.findDefault();
  }

  async create(rawInput: CreateSalesChannelInput): Promise<SalesChannelDTO> {
    const parsed = createSalesChannelSchema.parse(rawInput);
    const channel = await this.repo.create(parsed);
    await this.events?.emit("sales_channel.created", {
      salesChannelId: channel.id,
      name: channel.name,
    });

    return channel;
  }

  async update(id: string, rawInput: UpdateSalesChannelInput): Promise<SalesChannelDTO | null> {
    const parsed = updateSalesChannelSchema.parse(rawInput);
    return this.repo.update(id, parsed);
  }

  delete(id: string): Promise<boolean> {
    return this.repo.softDelete(id);
  }
}
