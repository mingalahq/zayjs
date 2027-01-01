import {
  type LinkRegistry,
  type ShippingOptionQuery,
  type ShippingRepository,
  stockLocationFulfillmentSetLink,
} from "@zay/db/internal";
import {
  type CreateFulfillmentSetInput,
  type CreateServiceZoneInput,
  type CreateShippingOptionInput,
  type CreateShippingProfileInput,
  createFulfillmentSetSchema,
  createServiceZoneSchema,
  createShippingOptionSchema,
  createShippingProfileSchema,
  type FulfillmentSetDTO,
  type ServiceZoneDTO,
  type ShippingOptionDTO,
  type ShippingProfileDTO,
  type UpdateShippingOptionInput,
  updateShippingOptionSchema,
} from "@zay/types";

export class ShippingService {
  constructor(
    private readonly repo: ShippingRepository,
    private readonly linkRegistry?: LinkRegistry,
  ) {}

  listProfiles(): Promise<ShippingProfileDTO[]> {
    return this.repo.listProfiles();
  }

  createProfile(rawInput: CreateShippingProfileInput): Promise<ShippingProfileDTO> {
    const parsed = createShippingProfileSchema.parse(rawInput);
    return this.repo.createProfile(parsed);
  }

  deleteProfile(id: string): Promise<boolean> {
    return this.repo.deleteProfile(id);
  }

  listFulfillmentSets(): Promise<FulfillmentSetDTO[]> {
    return this.repo.listFulfillmentSets();
  }

  async createFulfillmentSet(
    rawInput: CreateFulfillmentSetInput,
    stockLocationId?: string,
  ): Promise<FulfillmentSetDTO> {
    const parsed = createFulfillmentSetSchema.parse(rawInput);
    const fulfillmentSet = await this.repo.createFulfillmentSet(parsed);

    if (stockLocationId && this.linkRegistry) {
      await this.linkRegistry.createLink(
        stockLocationFulfillmentSetLink,
        stockLocationId,
        fulfillmentSet.id,
      );
    }

    return fulfillmentSet;
  }

  deleteFulfillmentSet(id: string): Promise<boolean> {
    return this.repo.deleteFulfillmentSet(id);
  }

  createServiceZone(
    fulfillmentSetId: string,
    rawInput: CreateServiceZoneInput,
  ): Promise<ServiceZoneDTO> {
    const parsed = createServiceZoneSchema.parse(rawInput);
    return this.repo.createServiceZone(fulfillmentSetId, parsed);
  }

  deleteServiceZone(id: string): Promise<boolean> {
    return this.repo.deleteServiceZone(id);
  }

  listShippingOptions(query?: ShippingOptionQuery): Promise<ShippingOptionDTO[]> {
    return this.repo.listShippingOptions(query);
  }

  retrieveShippingOption(id: string): Promise<ShippingOptionDTO | null> {
    return this.repo.findShippingOptionById(id);
  }

  createShippingOption(rawInput: CreateShippingOptionInput): Promise<ShippingOptionDTO> {
    const parsed = createShippingOptionSchema.parse(rawInput);
    return this.repo.createShippingOption(parsed);
  }

  updateShippingOption(
    id: string,
    rawInput: UpdateShippingOptionInput,
  ): Promise<ShippingOptionDTO | null> {
    const parsed = updateShippingOptionSchema.parse(rawInput);
    return this.repo.updateShippingOption(id, parsed);
  }

  deleteShippingOption(id: string): Promise<boolean> {
    return this.repo.deleteShippingOption(id);
  }
}
