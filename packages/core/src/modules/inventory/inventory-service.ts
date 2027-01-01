import type {
  AllocateReservationItemInput,
  CommitShipmentInput,
  CommitShipmentResult,
  InventoryRepository,
  ShipmentCommitment,
  ShipmentCommitmentRecord,
} from "@zay/db/internal";
import {
  adjustInventoryLevelSchema,
  type CreateInventoryItemInput,
  type CreateReservationInput,
  createInventoryItemSchema,
  createReservationSchema,
  type EventBusLike,
  type InventoryItemDTO,
  type InventoryLevelDTO,
  type ReservationItemDTO,
  type UpsertInventoryLevelInput,
  upsertInventoryLevelSchema,
} from "@zay/types";
import { createStep, stepResponse } from "#workflow/builders";

export class InventoryService {
  constructor(
    private readonly repo: InventoryRepository,
    private readonly events?: EventBusLike,
  ) {}

  listItems(): Promise<InventoryItemDTO[]> {
    return this.repo.listItems();
  }

  listItemsPaginated(params: {
    q?: string;
    limit: number;
    offset: number;
  }): Promise<{ items: InventoryItemDTO[]; count: number }> {
    return this.repo.listItemsPaginated(params);
  }

  retrieveItem(id: string): Promise<InventoryItemDTO | null> {
    return this.repo.findItemById(id);
  }

  findItemsByIds(ids: string[]): Promise<InventoryItemDTO[]> {
    return this.repo.findItemsByIds(ids);
  }

  createItem(rawInput: CreateInventoryItemInput): Promise<InventoryItemDTO> {
    const parsed = createInventoryItemSchema.parse(rawInput);
    return this.repo.createItem(parsed);
  }

  deleteItem(id: string): Promise<boolean> {
    return this.repo.deleteItem(id);
  }

  upsertLevel(
    inventoryItemId: string,
    rawInput: UpsertInventoryLevelInput,
  ): Promise<InventoryLevelDTO> {
    const parsed = upsertInventoryLevelSchema.parse(rawInput);
    return this.repo.upsertLevel(inventoryItemId, parsed);
  }

  adjustLevel(
    inventoryItemId: string,
    locationId: string,
    rawInput: { delta: number },
  ): Promise<InventoryLevelDTO | null> {
    const { delta } = adjustInventoryLevelSchema.parse(rawInput);
    return this.repo.adjustLevel(inventoryItemId, locationId, delta);
  }

  /** Adds returned units to a level, creating or reactivating it when needed. */
  restockLevel(
    inventoryItemId: string,
    locationId: string,
    quantity: number,
  ): Promise<InventoryLevelDTO> {
    return this.repo.restockLevel(inventoryItemId, locationId, quantity);
  }

  listReservations(filters?: {
    inventoryItemId?: string;
    lineItemId?: string;
  }): Promise<ReservationItemDTO[]> {
    return this.repo.listReservations(filters);
  }

  async createReservation(rawInput: CreateReservationInput): Promise<ReservationItemDTO> {
    const parsed = createReservationSchema.parse(rawInput);
    const reservation = await this.repo.createReservation(parsed);
    await this.events?.emit("inventory.reserved", {
      reservationId: reservation.id,
      inventoryItemId: reservation.inventoryItemId,
      quantity: reservation.quantity,
    });

    return reservation;
  }

  rebindReservationLineItem(reservationId: string, lineItemId: string): Promise<void> {
    return this.repo.rebindReservationLineItem(reservationId, lineItemId);
  }

  async deleteReservation(id: string): Promise<boolean> {
    const deleted = await this.repo.deleteReservation(id);

    if (deleted) {
      await this.events?.emit("inventory.released", { reservationId: id });
    }

    return deleted;
  }

  findShipmentCommitment(shipmentId: string): Promise<ShipmentCommitment | null> {
    return this.repo.findShipmentCommitment(shipmentId);
  }

  commitShipment(input: CommitShipmentInput): Promise<CommitShipmentResult> {
    return this.repo.commitShipment(input);
  }

  restoreShipment(
    shipmentId: string,
    legacyRecords?: ShipmentCommitmentRecord[],
  ): Promise<boolean> {
    return this.repo.restoreShipment(shipmentId, legacyRecords);
  }

  async allocateAndReserve(inputs: AllocateReservationItemInput[]): Promise<ReservationItemDTO[]> {
    const created = await this.repo.allocateAndReserve(inputs);

    for (const reservation of created) {
      await this.events?.emit("inventory.reserved", {
        reservationId: reservation.id,
        inventoryItemId: reservation.inventoryItemId,
        quantity: reservation.quantity,
      });
    }

    return created;
  }
}

/**
 * Reusable atomic warehouse-allocating Saga step:
 * Locks/checks inventory across candidate warehouses transactionally, reserves stock,
 * and releases every reservation in LIFO order if a downstream step fails.
 */
export function createAllocateAndReserveStep(inventoryService: InventoryService) {
  return createStep(
    "allocate-and-reserve-step",
    async (inputs: AllocateReservationItemInput[]) => {
      const created = await inventoryService.allocateAndReserve(inputs);
      return stepResponse(
        created,
        created.map((r) => r.id),
      );
    },
    async (reservationIds) => {
      for (let i = reservationIds.length - 1; i >= 0; i--) {
        await inventoryService.deleteReservation(reservationIds[i]!);
      }
    },
  );
}

/**
 * Reusable Saga step for checkout workflows (`completeCartWorkflow`):
 * Reserves all requested inventory items atomically; if any item fails or any
 * downstream step fails, releases every reservation created in LIFO order.
 */
export function createReserveInventoryStep(inventoryService: InventoryService) {
  return createStep(
    "reserve-inventory-step",
    async (inputs: CreateReservationInput[]) => {
      const created: ReservationItemDTO[] = [];

      try {
        for (const item of inputs) {
          const reservation = await inventoryService.createReservation(item);
          created.push(reservation);
        }
      } catch (err) {
        // Roll back any reservations already acquired in this step before rethrowing
        for (const reservation of [...created].reverse()) {
          await inventoryService.deleteReservation(reservation.id);
        }

        throw err;
      }

      return stepResponse(
        created,
        created.map((r) => r.id),
      );
    },
    async (reservationIds) => {
      for (let i = reservationIds.length - 1; i >= 0; i--) {
        await inventoryService.deleteReservation(reservationIds[i]!);
      }
    },
  );
}
