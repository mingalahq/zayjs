import type { LinkRegistry } from "@zay/db/internal";
import type { FulfillmentDTO, OrderDTO, PaymentCollectionDTO } from "@zay/types";
import type { FulfillmentService } from "#modules/fulfillment/fulfillment-service";
import type { PaymentService } from "#modules/payment/payment-service";

export interface OrderHydrationDeps {
  linkRegistry: LinkRegistry;
  paymentService: PaymentService;
  fulfillmentService: FulfillmentService;
}

/**
 * Batched order hydration: eliminates N+1 queries by performing 2 link lookups
 * and 2 IN-clause entity queries for the entire page.
 */
export async function hydrateOrders(
  orders: OrderDTO[],
  deps: OrderHydrationDeps,
): Promise<OrderDTO[]> {
  if (orders.length === 0) {
    return [];
  }

  const orderIds = orders.map((o) => o.id);

  const [{ map: payMap }, { map: fulMap }] = await Promise.all([
    deps.linkRegistry.findLinkedIds("order", "payment_collection", orderIds),
    deps.linkRegistry.findLinkedIds("order", "fulfillment", orderIds),
  ]);

  const allPayIds = Array.from(new Set(Array.from(payMap.values()).flat()));
  const allFulIds = Array.from(new Set(Array.from(fulMap.values()).flat()));

  const [allCollections, allFulfillments] = await Promise.all([
    allPayIds.length > 0 ? deps.paymentService.findCollectionsByIds(allPayIds) : [],
    allFulIds.length > 0 ? deps.fulfillmentService.findByIds(allFulIds) : [],
  ]);

  const payById = new Map(allCollections.map((col) => [col.id, col]));
  const fulById = new Map(allFulfillments.map((f) => [f.id, f]));

  return orders.map((order) => ({
    ...order,
    paymentCollections: (payMap.get(order.id) ?? [])
      .map((id) => payById.get(id))
      .filter((col): col is PaymentCollectionDTO => Boolean(col)),
    fulfillments: (fulMap.get(order.id) ?? [])
      .map((id) => fulById.get(id))
      .filter((f): f is FulfillmentDTO => Boolean(f)),
  }));
}

export async function hydrateOrder(order: OrderDTO, deps: OrderHydrationDeps): Promise<OrderDTO> {
  const [hydrated] = await hydrateOrders([order], deps);

  return hydrated ?? order;
}
