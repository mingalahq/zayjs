import type {
  CreateFulfillmentRecordInput,
  FulfillmentRepository,
  LinkRegistry,
  ShipmentCommitmentRecord,
} from "@zay/db/internal";
import type { EventBusLike, FulfillmentDTO, ProviderRegistryLike } from "@zay/types";
import { ConflictError, NotFoundError } from "#http/utils";
import { logNonCriticalError } from "#kernel/logger";
import type { InventoryService } from "../inventory/inventory-service.js";

export type ShipmentStockCommitmentRecord = ShipmentCommitmentRecord;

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
   * Commits inventory decrements for a fulfillment at most once, even under concurrent calls.
   * The inventory shipment ledger is authoritative; `metadata.stockCommittedAt` mirrors it for
   * display and marks fulfillments committed before the ledger existed.
   */
  async commitStockForShipment(
    id: string,
  ): Promise<{ committed: boolean; records: ShipmentStockCommitmentRecord[] }> {
    const existing = await this.repo.findById(id);

    if (!existing) {
      throw new NotFoundError(`Fulfillment "${id}" not found.`);
    }

    if (existing.status === "canceled") {
      throw new ConflictError(`Fulfillment "${id}" is canceled and cannot commit stock.`);
    }

    if (!this.inventoryService || !this.linkRegistry) {
      return { committed: false, records: [] };
    }

    if (
      existing.metadata?.stockCommittedAt &&
      !(await this.inventoryService.findShipmentCommitment(id))
    ) {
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

    const result = await this.inventoryService.commitShipment({
      shipmentId: id,
      locationId: existing.locationId,
      lines: existing.items.map((item) => ({
        lineItemId: item.orderItemId,
        inventoryItemId: item.variantId ? (variantInvMap.get(item.variantId)?.[0] ?? null) : null,
        quantity: item.quantity,
      })),
    });

    if (!result.committed) {
      return { committed: false, records: [] };
    }

    try {
      await this.repo.updateMetadata(id, {
        stockCommittedAt: new Date().toISOString(),
        stockCommitment: result.records,
      });
    } catch (err) {
      await this.inventoryService.restoreShipment(id);
      throw err;
    }

    return result;
  }

  /**
   * Restores committed stock at most once. Goods that already left the warehouse stay committed.
   */
  async rollbackStockForShipment(id: string): Promise<void> {
    const existing = await this.repo.findById(id);

    if (
      !this.inventoryService ||
      existing?.status === "shipped" ||
      existing?.status === "delivered"
    ) {
      return;
    }

    const legacyRecords = existing?.metadata?.stockCommitment as
      | ShipmentStockCommitmentRecord[]
      | null
      | undefined;
    const restored = await this.inventoryService.restoreShipment(id, legacyRecords ?? []);

    if (restored && existing) {
      await this.repo.updateMetadata(id, {
        stockCommittedAt: null,
        stockCommitment: null,
      });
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
      throw new ConflictError(`Fulfillment "${id}" is canceled and cannot be shipped.`);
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
      throw new ConflictError(`Fulfillment "${id}" is canceled and cannot be shipped.`);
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
      throw new ConflictError(
        `Fulfillment "${id}" must be in "shipped" status before delivery (current: "${existing.status}").`,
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
      throw new ConflictError(
        `Fulfillment "${id}" is already ${existing.status} and cannot be canceled.`,
      );
    }

    if (existing.externalShipmentId) {
      const provider = this.providers.get("fulfillment", existing.providerId);
      await provider
        .cancelShipment(existing.externalShipmentId)
        .catch((err) => logNonCriticalError("fulfillment", err));
    }

    // A crash between committing stock and marking the shipment shipped leaves stock committed.
    // Restore first so a failure keeps the fulfillment cancelable and the call retryable.
    await this.rollbackStockForShipment(id);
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
