import type {
  CreateFulfillmentRecordInput,
  FulfillmentRepository,
  LinkRegistry,
} from "@zay/db/internal";
import type { EventBusLike, FulfillmentDTO, ProviderRegistryLike } from "@zay/types";
import { logNonCriticalError } from "#kernel/logger";
import type { InventoryService } from "../inventory/inventory-service.js";

export interface ShipmentStockCommitmentRecord {
  inventoryItemId: string;
  locationId: string;
  lineItemId: string | null;
  quantity: number;
  consumedFromReservation: number;
}

export class FulfillmentService {
  constructor(
    private readonly repo: FulfillmentRepository,
    private readonly providers: ProviderRegistryLike,
    private readonly events?: EventBusLike,
    private readonly inventoryService?: InventoryService,
    private readonly linkRegistry?: LinkRegistry,
  ) {}

  findByIds(ids: string[]): Promise<FulfillmentDTO[]> {
    return this.repo.findByIds(ids);
  }

  retrieve(id: string): Promise<FulfillmentDTO | null> {
    return this.repo.findById(id);
  }

  async createShipment(
    input: Omit<CreateFulfillmentRecordInput, "externalShipmentId" | "trackingNumber"> & {
      orderId: string;
    },
  ): Promise<FulfillmentDTO> {
    const provider = this.providers.get("fulfillment", input.providerId);
    const shipment = await provider.createShipment({
      orderId: input.orderId,
      items: input.items.map((i) => ({
        sku: i.sku ?? i.orderItemId,
        quantity: i.quantity,
      })),
      destinationAddress: (input.shippingAddress ?? {}) as Record<string, unknown>,
    });

    return this.repo.create({
      providerId: provider.id,
      locationId: input.locationId ?? null,
      externalShipmentId: shipment.shipmentId,
      trackingNumber: shipment.trackingNumber ?? null,
      items: input.items,
      shippingAddress: input.shippingAddress ?? null,
    });
  }

  /**
   * Idempotently commits inventory decrements for a fulfillment gated independently by
   * `metadata.stockCommittedAt` (NOT `status === "shipped"`). Rolls back partial line-item
   * commits on failure so retries stay consistent and never skip un-committed decrements.
   */
  async commitStockForShipment(
    id: string,
  ): Promise<{ committed: boolean; records: ShipmentStockCommitmentRecord[] }> {
    const existing = await this.repo.findById(id);

    if (!existing) {
      throw new Error(`Fulfillment "${id}" not found`);
    }

    if (existing.status === "canceled") {
      throw new Error(`Fulfillment "${id}" is canceled and cannot commit stock`);
    }

    if (existing.metadata?.stockCommittedAt) {
      return { committed: false, records: [] };
    }

    if (!this.inventoryService || !this.linkRegistry) {
      return { committed: false, records: [] };
    }

    const variantIds = Array.from(
      new Set(existing.items.map((i) => i.variantId).filter((v): v is string => Boolean(v))),
    );
    const variantInvMap =
      variantIds.length > 0
        ? (await this.linkRegistry.findLinkedIds("product_variant", "inventory_item", variantIds))
            .map
        : new Map<string, string[]>();

    const committedRecords: ShipmentStockCommitmentRecord[] = [];

    try {
      for (const item of existing.items) {
        let remaining = item.quantity;
        const lineReservations = await this.inventoryService.listReservations({
          lineItemId: item.orderItemId,
        });

        const preferredReservations = existing.locationId
          ? [
              ...lineReservations.filter((r) => r.locationId === existing.locationId),
              ...lineReservations.filter((r) => r.locationId !== existing.locationId),
            ]
          : lineReservations;

        for (const res of preferredReservations) {
          if (remaining <= 0) {
            break;
          }

          const take = Math.min(res.quantity, remaining);
          const result = await this.inventoryService.commitShipmentStock({
            inventoryItemId: res.inventoryItemId,
            locationId: res.locationId,
            lineItemId: item.orderItemId,
            quantity: take,
          });
          committedRecords.push({
            inventoryItemId: res.inventoryItemId,
            locationId: res.locationId,
            lineItemId: item.orderItemId,
            quantity: take,
            consumedFromReservation: result.consumedFromReservations,
          });
          remaining -= take;
        }

        if (remaining > 0 && item.variantId && existing.locationId) {
          const invItemId = variantInvMap.get(item.variantId)?.[0];

          if (invItemId) {
            const result = await this.inventoryService.commitShipmentStock({
              inventoryItemId: invItemId,
              locationId: existing.locationId,
              lineItemId: item.orderItemId,
              quantity: remaining,
            });
            committedRecords.push({
              inventoryItemId: invItemId,
              locationId: existing.locationId,
              lineItemId: item.orderItemId,
              quantity: remaining,
              consumedFromReservation: result.consumedFromReservations,
            });
          }
        }
      }

      await this.repo.updateMetadata(id, {
        stockCommittedAt: new Date().toISOString(),
        stockCommitment: committedRecords,
      });

      return { committed: true, records: committedRecords };
    } catch (err) {
      await this.restoreCommittedRecords(committedRecords);
      throw err;
    }
  }

  async rollbackStockForShipment(
    id: string,
    records?: ShipmentStockCommitmentRecord[],
  ): Promise<void> {
    const existing = await this.repo.findById(id);
    const toRestore =
      records ??
      (existing?.metadata?.stockCommitment as ShipmentStockCommitmentRecord[] | undefined) ??
      [];

    if (toRestore.length > 0) {
      await this.restoreCommittedRecords(toRestore);
    }

    if (existing) {
      await this.repo.updateMetadata(id, {
        stockCommittedAt: null,
        stockCommitment: null,
      });
    }
  }

  private async restoreCommittedRecords(records: ShipmentStockCommitmentRecord[]): Promise<void> {
    if (!this.inventoryService) {
      return;
    }

    for (let i = records.length - 1; i >= 0; i--) {
      const rec = records[i]!;
      await this.inventoryService
        .restoreShipmentStock({
          inventoryItemId: rec.inventoryItemId,
          locationId: rec.locationId,
          lineItemId: rec.lineItemId,
          quantity: rec.quantity,
          restoreReservationQuantity: rec.consumedFromReservation,
        })
        .catch((err) => logNonCriticalError("fulfillment", err));
    }
  }

  async transitionToShipped(
    id: string,
    trackingNumber?: string,
    orderId?: string,
  ): Promise<FulfillmentDTO | null> {
    const existing = await this.repo.findById(id);

    if (!existing) {
      return null;
    }

    if (existing.status === "canceled") {
      throw new Error(`Fulfillment "${id}" is canceled and cannot be shipped`);
    }

    const alreadyShipped = existing.status === "shipped" || existing.status === "delivered";
    const updated = alreadyShipped ? existing : await this.repo.markShipped(id, trackingNumber);

    if (!alreadyShipped && updated) {
      await this.events?.emit("fulfillment.shipped", {
        shipmentId: updated.id,
        orderId: orderId ?? "",
        trackingNumber: updated.trackingNumber,
      });
    }

    return updated;
  }

  async markShipped(
    id: string,
    trackingNumber?: string,
    orderId?: string,
  ): Promise<FulfillmentDTO | null> {
    const existing = await this.repo.findById(id);

    if (!existing) {
      return null;
    }

    if (existing.status === "canceled") {
      throw new Error(`Fulfillment "${id}" is canceled and cannot be shipped`);
    }

    // Commit inventory BEFORE updating fulfillment status so failed commits keep
    // status `"created"` and retries never skip uncommitted inventory decrements.
    await this.commitStockForShipment(id);

    return this.transitionToShipped(id, trackingNumber, orderId);
  }

  async markDelivered(id: string, orderId?: string): Promise<FulfillmentDTO | null> {
    const existing = await this.repo.findById(id);

    if (!existing) {
      return null;
    }

    if (existing.status !== "shipped") {
      throw new Error(
        `Fulfillment "${id}" must be in "shipped" status before delivery (current: "${existing.status}")`,
      );
    }

    const updated = await this.repo.markDelivered(id);

    if (updated) {
      await this.events?.emit("fulfillment.delivered", {
        shipmentId: updated.id,
        orderId: orderId ?? "",
      });
    }

    return updated;
  }

  async cancelFulfillment(id: string, orderId?: string): Promise<FulfillmentDTO | null> {
    const existing = await this.repo.findById(id);

    if (!existing) {
      return null;
    }

    if (existing.status === "canceled") {
      return existing;
    }

    if (existing.status === "shipped" || existing.status === "delivered") {
      throw new Error(`Fulfillment "${id}" is already ${existing.status} and cannot be canceled`);
    }

    if (existing.externalShipmentId) {
      const provider = this.providers.get("fulfillment", existing.providerId);
      await provider
        .cancelShipment(existing.externalShipmentId)
        .catch((err) => logNonCriticalError("fulfillment", err));
    }

    const canceled = await this.repo.cancel(id);

    if (canceled) {
      await this.events?.emit("fulfillment.canceled", {
        shipmentId: canceled.id,
        orderId: orderId ?? "",
      });
    }

    return canceled;
  }
}
