import { ADMIN_DEFAULTS } from "@zay/config/client";
import type { OrderDTO, RegionDTO } from "@zay/types";
import type { DraftOrderFormValues } from "../schemas/order-schema";

const NON_CANCELABLE_ORDER_STATUSES = new Set(["canceled", "completed", "archived"]);
const NON_CANCELABLE_PAYMENT_STATUSES = new Set(["captured", "partially_refunded", "refunded"]);
const CANCELABLE_FULFILLMENT_STATUSES = new Set(["not_fulfilled", "canceled"]);

export function isOrderCancelable(order: OrderDTO): boolean {
  if (NON_CANCELABLE_ORDER_STATUSES.has(order.status)) {
    return false;
  }

  if (NON_CANCELABLE_PAYMENT_STATUSES.has(order.paymentStatus)) {
    return false;
  }

  if (!CANCELABLE_FULFILLMENT_STATUSES.has(order.fulfillmentStatus)) {
    return false;
  }

  return (order.fulfillments ?? []).every((fulfillment) => fulfillment.status === "canceled");
}

export function computeOrderTotals(order: {
  total: number;
  paymentCollections?: Array<{ capturedAmount: number; refundedAmount: number }>;
}) {
  const paymentCollections = order.paymentCollections ?? [];
  const capturedTotal = paymentCollections.reduce((sum, col) => sum + col.capturedAmount, 0);
  const refundedTotal = paymentCollections.reduce((sum, col) => sum + col.refundedAmount, 0);

  return {
    capturedTotal,
    refundedTotal,
    remainingRefundable: Math.max(0, capturedTotal - refundedTotal),
    netTotal: Math.max(0, order.total - refundedTotal),
  };
}

export function buildCreateDraftOrderPayload(
  values: DraftOrderFormValues,
  regions: readonly RegionDTO[],
) {
  const matchedRegion = regions.find((region) => region.id === values.regionId) ?? regions[0];

  return {
    regionId: values.regionId,
    email: values.email,
    currencyCode: matchedRegion?.currencyCode ?? ADMIN_DEFAULTS.currencyCode,
    shippingTotal: values.shippingTotal,
    note: values.note || null,
    items: [
      {
        title: values.itemTitle,
        unitPrice: values.unitPrice,
        quantity: values.quantity,
      },
    ],
  };
}
