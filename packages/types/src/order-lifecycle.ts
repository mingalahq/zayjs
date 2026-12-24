import { z } from "zod";
import type { CheckoutAddressDTO } from "./checkout-order.js";
import { safeMediaUrlSchema } from "./commerce.js";

// ============================================================================
// Return/Refund Reasons, Return Receiving, Draft Orders & Order Edits
// ============================================================================

export interface ReturnReasonDTO {
  id: string;
  value: string;
  label: string;
  description: string | null;
  createdAt: string;
}

export interface RefundReasonDTO {
  id: string;
  label: string;
  description: string | null;
  createdAt: string;
}

export type DraftOrderStatus = "open" | "completed" | "canceled";

export interface DraftOrderItemDTO {
  id: string;
  productId: string | null;
  variantId: string | null;
  title: string;
  variantTitle: string | null;
  sku: string | null;
  unitPrice: number;
  quantity: number;
  subtotal: number;
}

export interface DraftOrderDTO {
  id: string;
  displayId: number;
  status: DraftOrderStatus;
  regionId: string;
  salesChannelId: string | null;
  customerId: string | null;
  email: string | null;
  currencyCode: string;
  items: DraftOrderItemDTO[];
  shippingAddress: CheckoutAddressDTO | null;
  shippingTotal: number;
  subtotal: number;
  taxTotal: number;
  total: number;
  orderId: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export type OrderChangeActionType = "item_add" | "item_update" | "item_remove";

export interface OrderChangeActionDTO {
  type: OrderChangeActionType;
  orderItemId?: string;
  variantId?: string;
  productId?: string;
  title?: string;
  variantTitle?: string | null;
  sku?: string | null;
  unitPrice?: number;
  quantity?: number;
}

export interface OrderChangeDTO {
  id: string;
  orderId: string;
  status: "requested" | "confirmed" | "canceled";
  actions: OrderChangeActionDTO[];
  differenceAmount: number;
  createdBy: string | null;
  confirmedAt: string | null;
  createdAt: string;
}

export const createReturnReasonSchema = z.object({
  value: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .transform((v) => v.toLowerCase().replace(/[^a-z0-9_]+/g, "_"))
    .pipe(
      z
        .string()
        .regex(/^[a-z0-9][a-z0-9_]*$/, "Return reason value must start with a letter or digit"),
    ),
  label: z.string().trim().min(1, "Label is required").max(120),
  description: z.string().trim().nullable().optional(),
});

export const createRefundReasonSchema = z.object({
  label: z.string().trim().min(1, "Label is required").max(120),
  description: z.string().trim().nullable().optional(),
});

export const receiveReturnSchema = z.object({
  locationId: z.string().trim().nullable().optional(),
  restock: z.boolean().optional().default(true),
  items: z
    .array(
      z.object({
        orderItemId: z.string().trim().min(1),
        quantity: z.number().int().positive(),
      }),
    )
    .optional(),
});

export const createDraftOrderSchema = z.object({
  regionId: z.string().trim().min(1, "Region is required"),
  salesChannelId: z.string().trim().nullable().optional(),
  customerId: z.string().trim().nullable().optional(),
  email: z.string().trim().email().nullable().optional(),
  currencyCode: z
    .string()
    .trim()
    .length(3)
    .transform((v) => v.toLowerCase()),
  shippingTotal: z.number().int().min(0).optional().default(0),
  note: z.string().trim().max(500).nullable().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().nullable().optional(),
        variantId: z.string().nullable().optional(),
        title: z.string().trim().min(1),
        variantTitle: z.string().nullable().optional(),
        sku: z.string().nullable().optional(),
        unitPrice: z.number().int().min(0),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1, "Add at least one line item"),
});

export const createOrderEditSchema = z.object({
  actions: z
    .array(
      z.discriminatedUnion("type", [
        z.object({
          type: z.literal("item_add"),
          variantId: z.string().optional(),
          productId: z.string().optional(),
          title: z.string().trim().min(1, "Title is required"),
          variantTitle: z.string().nullable().optional(),
          sku: z.string().nullable().optional(),
          unitPrice: z.number().int().min(0),
          quantity: z.number().int().positive().optional().default(1),
        }),
        z.object({
          type: z.literal("item_update"),
          orderItemId: z.string().trim().min(1, "Order item is required"),
          /** New quantity; `0` removes the item. */
          quantity: z.number().int().min(0),
        }),
        z.object({
          type: z.literal("item_remove"),
          orderItemId: z.string().trim().min(1, "Order item is required"),
        }),
      ]),
    )
    .min(1, "Provide at least one edit action"),
});

export type CreateReturnReasonInput = z.input<typeof createReturnReasonSchema>;
export type CreateRefundReasonInput = z.input<typeof createRefundReasonSchema>;
export type ReceiveReturnInput = z.input<typeof receiveReturnSchema>;
export type CreateDraftOrderInput = z.input<typeof createDraftOrderSchema>;
export type CreateOrderEditInput = z.input<typeof createOrderEditSchema>;

// ============================================================================
// Order Exchanges & Damage / Missing-Item Claims
// ============================================================================

export type OrderExchangeStatus =
  | "requested"
  | "awaiting_return"
  | "shipped"
  | "completed"
  | "canceled";

export interface OrderExchangeReturnItemDTO {
  orderItemId: string;
  quantity: number;
  reason?: string | null;
}

export interface OrderExchangeAdditionalItemDTO {
  variantId: string;
  productId?: string | null;
  title: string;
  variantTitle?: string | null;
  sku?: string | null;
  unitPrice: number;
  quantity: number;
  locationId?: string | null;
}

export interface OrderExchangeDTO {
  id: string;
  orderId: string;
  status: OrderExchangeStatus;
  returnId: string | null;
  fulfillmentId: string | null;
  returnItems: OrderExchangeReturnItemDTO[];
  additionalItems: OrderExchangeAdditionalItemDTO[];
  /** Positive: additional customer charge; Negative: store refund owed; 0: even swap */
  differenceAmount: number;
  paymentCollectionId: string | null;
  refundId: string | null;
  note: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export type OrderClaimType = "refund" | "replace";
export type OrderClaimReason = "missing_item" | "damaged" | "wrong_item" | "other";
export type OrderClaimStatus = "open" | "resolved" | "canceled";

export interface OrderClaimItemDTO {
  orderItemId: string;
  quantity: number;
  reason: OrderClaimReason;
  note?: string | null;
  images?: string[];
}

export interface OrderClaimDTO {
  id: string;
  orderId: string;
  type: OrderClaimType;
  status: OrderClaimStatus;
  claimItems: OrderClaimItemDTO[];
  additionalItems: OrderExchangeAdditionalItemDTO[];
  refundAmount: number;
  refundId: string | null;
  fulfillmentId: string | null;
  note: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export const orderExchangeReturnItemSchema = z.object({
  orderItemId: z.string().trim().min(1),
  quantity: z.number().int().positive(),
  reason: z.string().trim().max(300).nullable().optional(),
});

export const orderExchangeAdditionalItemSchema = z.object({
  variantId: z.string().trim().min(1),
  productId: z.string().trim().nullable().optional(),
  title: z.string().trim().min(1).optional(),
  variantTitle: z.string().trim().nullable().optional(),
  sku: z.string().trim().nullable().optional(),
  unitPrice: z.number().int().min(0).optional(),
  quantity: z.number().int().positive(),
  locationId: z.string().trim().nullable().optional(),
});

export const createOrderExchangeSchema = z.object({
  returnItems: z.array(orderExchangeReturnItemSchema).min(1, "Select at least one item to return"),
  additionalItems: z
    .array(orderExchangeAdditionalItemSchema)
    .min(1, "Select at least one replacement item"),
  locationId: z.string().trim().nullable().optional(),
  autoCreateFulfillment: z.boolean().optional().default(true),
  autoSettlePayment: z.boolean().optional().default(true),
  paymentProviderId: z.string().trim().min(1).optional(),
  fulfillmentProviderId: z.string().trim().min(1).optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

export const orderClaimItemSchema = z.object({
  orderItemId: z.string().trim().min(1),
  quantity: z.number().int().positive(),
  reason: z.enum(["missing_item", "damaged", "wrong_item", "other"]),
  note: z.string().trim().max(500).nullable().optional(),
  images: z.array(safeMediaUrlSchema).optional().default([]),
});

export const createOrderClaimSchema = z.object({
  type: z.enum(["refund", "replace"]),
  claimItems: z.array(orderClaimItemSchema).min(1, "Select at least one claim item"),
  additionalItems: z.array(orderExchangeAdditionalItemSchema).optional().default([]),
  refundAmount: z.number().int().min(0).optional(),
  locationId: z.string().trim().nullable().optional(),
  autoFulfillReplacement: z.boolean().optional().default(true),
  paymentId: z.string().trim().optional(),
  fulfillmentProviderId: z.string().trim().min(1).optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

export const resolveOrderClaimSchema = z.object({
  note: z.string().trim().max(500).nullable().optional(),
});

export type CreateOrderExchangeInput = z.input<typeof createOrderExchangeSchema>;
export type CreateOrderClaimInput = z.input<typeof createOrderClaimSchema>;
export type ResolveOrderClaimInput = z.input<typeof resolveOrderClaimSchema>;
