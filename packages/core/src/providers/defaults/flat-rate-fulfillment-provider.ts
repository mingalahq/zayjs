import { generateEntityId } from "@zay/db";
import type {
  CreateShipmentInput,
  FulfillmentProvider,
  FulfillmentRateInput,
  FulfillmentRateResult,
  ShipmentResult,
} from "@zay/types";

/**
 * Built-in zero-plugin Flat-Rate Fulfillment Provider.
 */
export class FlatRateFulfillmentProvider implements FulfillmentProvider {
  readonly id = "flat-rate";
  private readonly shipments = new Map<string, ShipmentResult>();

  constructor(private readonly flatAmount = 500) {}

  async calculateRate(input: FulfillmentRateInput): Promise<FulfillmentRateResult> {
    return {
      amount: this.flatAmount,
      currencyCode: input.currencyCode,
      estimatedDays: 3,
    };
  }

  async createShipment(input: CreateShipmentInput): Promise<ShipmentResult> {
    const shipmentId = generateEntityId("shp");
    const result: ShipmentResult = {
      shipmentId,
      trackingNumber: `ZAY-${shipmentId.slice(-8)}`,
      status: "created",
      raw: { orderId: input.orderId, itemCount: input.items.length },
    };
    this.shipments.set(shipmentId, result);

    return result;
  }

  async cancelShipment(shipmentId: string): Promise<ShipmentResult> {
    const existing = this.shipments.get(shipmentId);

    if (!existing) {
      throw new Error(`Shipment "${shipmentId}" not found`);
    }

    existing.status = "canceled";

    return existing;
  }

  async getTracking(shipmentId: string): Promise<ShipmentResult> {
    const existing = this.shipments.get(shipmentId);

    if (!existing) {
      throw new Error(`Shipment "${shipmentId}" not found`);
    }

    return existing;
  }
}
