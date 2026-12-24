import type { LinkRegistry, OrderLifecycleRepository } from "@zay/db/internal";
import type {
  CreateOrderExchangeInput,
  EventBusLike,
  OrderDTO,
  OrderExchangeAdditionalItemDTO,
} from "@zay/types";
import type { FulfillmentService } from "../modules/fulfillment/fulfillment-service.js";
import type { InventoryService } from "../modules/inventory/inventory-service.js";
import type { OrderService } from "../modules/order/order-service.js";
import type { PaymentService } from "../modules/payment/payment-service.js";
import type { PricingService } from "../modules/pricing/pricing-service.js";
import type { ProductService } from "../modules/product/product-service.js";
import type { RegionService } from "../modules/region/region-service.js";
import type { StockLocationService } from "../modules/stock-location/stock-location-service.js";

export interface ExchangeClaimWorkflowDeps {
  orderService: OrderService;
  orderLifecycleRepo: OrderLifecycleRepository;
  productService: ProductService;
  pricingService: PricingService;
  regionService: RegionService;
  inventoryService: InventoryService;
  stockLocationService: StockLocationService;
  paymentService: PaymentService;
  fulfillmentService: FulfillmentService;
  linkRegistry: LinkRegistry;
  events: EventBusLike;
}

export async function resolveAdditionalItems(
  items: CreateOrderExchangeInput["additionalItems"],
  order: OrderDTO,
  deps: Pick<
    ExchangeClaimWorkflowDeps,
    "productService" | "pricingService" | "regionService" | "linkRegistry"
  >,
): Promise<OrderExchangeAdditionalItemDTO[]> {
  if (items.length === 0) {
    return [];
  }

  const variantIds = Array.from(new Set(items.map((i) => i.variantId)));
  const variants = await deps.productService.findVariantsByIds(variantIds);
  const variantById = new Map(variants.map((v) => [v.id, v]));

  const { map: priceSetMap } = await deps.linkRegistry.findLinkedIds(
    "product_variant",
    "price_set",
    variantIds,
  );
  const priceSetIds = Array.from(
    new Set(
      variantIds.map((id) => priceSetMap.get(id)?.[0]).filter((id): id is string => Boolean(id)),
    ),
  );
  const region = await deps.regionService.retrieve(order.regionId);
  const calculatedPrices =
    priceSetIds.length > 0 && region
      ? await deps.pricingService.calculatePrices(priceSetIds, {
          currencyCode: order.currencyCode,
        })
      : new Map();

  return items.map((req) => {
    const variant = variantById.get(req.variantId);

    if (!variant && req.unitPrice === undefined) {
      throw new Error(`Replacement variant "${req.variantId}" not found`);
    }

    const priceSetId = priceSetMap.get(req.variantId)?.[0];
    const calculatedAmount = priceSetId
      ? calculatedPrices.get(priceSetId)?.calculatedAmount
      : undefined;

    if (req.unitPrice === undefined && calculatedAmount === undefined) {
      throw new Error(
        `No price configured for variant "${req.variantId}" in currency "${order.currencyCode}"`,
      );
    }

    const resolvedPrice = req.unitPrice ?? calculatedAmount ?? 0;

    return {
      variantId: req.variantId,
      productId: req.productId ?? variant?.productId ?? null,
      title: req.title ?? variant?.title ?? req.variantId,
      variantTitle: req.variantTitle ?? variant?.title ?? null,
      sku: req.sku ?? variant?.sku ?? null,
      unitPrice: resolvedPrice,
      quantity: req.quantity,
      locationId: req.locationId ?? null,
    };
  });
}

export async function resolveRefundTargetPaymentId(
  orderId: string,
  linkRegistry: LinkRegistry,
  paymentService: PaymentService,
  explicitPaymentId?: string,
): Promise<string | null> {
  const { map } = await linkRegistry.findLinkedIds("order", "payment_collection", [orderId]);
  const colIds = map.get(orderId) ?? [];

  if (colIds.length === 0) {
    if (explicitPaymentId) {
      throw new Error(`Payment "${explicitPaymentId}" does not belong to order "${orderId}"`);
    }

    return null;
  }

  const cols = await paymentService.findCollectionsByIds(colIds);
  const orderPayments = cols.flatMap((c) => c.payments);

  if (explicitPaymentId) {
    const matched = orderPayments.find((p) => p.id === explicitPaymentId);

    if (!matched) {
      throw new Error(`Payment "${explicitPaymentId}" does not belong to order "${orderId}"`);
    }

    return matched.id;
  }

  const captured = orderPayments.find((p) => p.capturedAmount > p.refundedAmount);

  return captured?.id ?? null;
}
