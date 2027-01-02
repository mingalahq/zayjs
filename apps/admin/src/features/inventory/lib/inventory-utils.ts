import type { InventoryItemDTO } from "@zay/types";
import type { CreateInventoryItemFormValues } from "../schemas/inventory-schema";

export function summarizeInventoryLevels(
  levels: InventoryItemDTO["levels"],
  locationFilter: string,
) {
  const scopedLevels = locationFilter
    ? levels.filter((level) => level.locationId === locationFilter)
    : levels;

  let available = 0;
  let reserved = 0;
  let stocked = 0;
  let incoming = 0;

  for (const level of scopedLevels) {
    available += level.availableQuantity;
    reserved += level.reservedQuantity;
    stocked += level.stockedQuantity;
    incoming += level.incomingQuantity;
  }

  return { scopedLevels, available, reserved, stocked, incoming };
}

export function getAvailabilityTone(available: number): string {
  if (available <= 0) {
    return "text-rose-600";
  }

  if (available <= 5) {
    return "text-amber-700";
  }

  return "text-emerald-700";
}

export function buildCreateInventoryPayload(values: CreateInventoryItemFormValues) {
  return {
    title: values.title || null,
    sku: values.sku || null,
    requiresShipping: values.requiresShipping,
    ...(values.variantId ? { variantId: values.variantId } : {}),
  };
}
