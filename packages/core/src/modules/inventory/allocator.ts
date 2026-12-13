import type { AllocateReservationItemInput, LinkRegistry } from "@zay/db/internal";
import type { StockLocationService } from "../stock-location/service.js";

export interface PrioritizedLocationsInput {
  salesChannelId?: string | null;
  linkRegistry: LinkRegistry;
  stockLocationService: StockLocationService;
}

/**
 * Returns candidate stock location IDs sorted by `SalesChannel <-> StockLocation`
 * priority metadata ascending (`priority ?? 100`), falling back to global stock locations
 * when the sales channel has no linked warehouses.
 */
export async function resolvePrioritizedLocationIds(
  input: PrioritizedLocationsInput,
): Promise<string[]> {
  if (input.salesChannelId) {
    const { recordsBySource } = await input.linkRegistry.findLinkedRecords(
      "sales_channel",
      "stock_location",
      [input.salesChannelId],
    );
    const linked = recordsBySource.get(input.salesChannelId) ?? [];

    if (linked.length > 0) {
      const sorted = [...linked].sort((a, b) => {
        const pa = typeof a.metadata?.priority === "number" ? a.metadata.priority : 100;
        const pb = typeof b.metadata?.priority === "number" ? b.metadata.priority : 100;

        if (pa !== pb) {
          return pa - pb;
        }

        return a.createdAt.getTime() - b.createdAt.getTime();
      });

      return sorted.map((rec) => (rec.leftId === input.salesChannelId ? rec.rightId : rec.leftId));
    }
  }

  const allLocations = await input.stockLocationService.list();

  return allLocations.map((loc) => loc.id);
}

export interface AllocationLineRequest {
  variantId: string;
  quantity: number;
  lineItemId?: string | null;
  locationId?: string | null;
}

export interface BuildAtomicAllocationRequestsInput {
  items: AllocationLineRequest[];
  orderedLocationIds: string[];
  linkRegistry: LinkRegistry;
  explicitLocationId?: string | null;
  description?: string;
}

/**
 * Resolves `product_variant -> inventory_item` links and constructs candidate warehouse
 * lists so `InventoryService.allocateAndReserve()` can lock and allocate stock atomically
 * inside a single DB transaction (`SELECT ... FOR UPDATE`).
 */
export async function buildAtomicAllocationRequests(
  input: BuildAtomicAllocationRequestsInput,
): Promise<AllocateReservationItemInput[]> {
  const variantIds = Array.from(new Set(input.items.map((i) => i.variantId)));

  if (variantIds.length === 0) {
    return [];
  }

  const { map: variantInvMap } = await input.linkRegistry.findLinkedIds(
    "product_variant",
    "inventory_item",
    variantIds,
  );

  const requests: AllocateReservationItemInput[] = [];

  for (const line of input.items) {
    const invItemId = variantInvMap.get(line.variantId)?.[0];

    if (!invItemId || line.quantity <= 0) {
      continue;
    }

    const preferredLoc = line.locationId ?? input.explicitLocationId ?? null;
    const candidateLocationIds = preferredLoc
      ? [preferredLoc, ...input.orderedLocationIds.filter((id) => id !== preferredLoc)]
      : [...input.orderedLocationIds];

    if (candidateLocationIds.length === 0) {
      continue;
    }

    requests.push({
      inventoryItemId: invItemId,
      candidateLocationIds,
      quantity: line.quantity,
      lineItemId: line.lineItemId,
      description: input.description,
    });
  }

  return requests;
}
