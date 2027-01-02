import { z } from "zod";
import { boundedMetadataSchema } from "./commerce.js";
import { validateDateWindow } from "./date-window.js";

// ============================================================================
// 8. Promotion Module
// ============================================================================

export type PromotionType = "standard" | "buyget";
export type PromotionValueType = "percentage" | "fixed";
export type PromotionStatus = "active" | "draft" | "inactive";

export interface PromotionDTO {
  id: string;
  code: string;
  type: PromotionType;
  valueType: PromotionValueType;
  /** Percentage (e.g. 10 = 10%) or minor currency units for fixed */
  value: number;
  currencyCode: string | null;
  status: PromotionStatus;
  usageLimit: number | null;
  usageCount: number;
  startsAt: string | null;
  endsAt: string | null;
  campaignId?: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

const basePromotionSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .transform((v) => v.toUpperCase()),
  type: z.enum(["standard", "buyget"]).optional().default("standard"),
  valueType: z.enum(["percentage", "fixed"]),
  value: z.number().int().positive(),
  currencyCode: z
    .string()
    .length(3)
    .transform((v) => v.toLowerCase())
    .nullable()
    .optional(),
  status: z.enum(["active", "draft", "inactive"]).optional().default("active"),
  usageLimit: z.number().int().positive().nullable().optional(),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  campaignId: z.string().trim().min(1).nullable().optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const createPromotionSchema = basePromotionSchema.superRefine((data, ctx) => {
  validateDateWindow(data, ctx);

  if (data.valueType === "fixed" && !data.currencyCode) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["currencyCode"],
      message: "Currency is required for fixed-amount promotions",
    });
  }

  if (data.valueType === "percentage" && data.value > 100) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["value"],
      message: "Percentage discount cannot exceed 100",
    });
  }
});

export const updatePromotionSchema = basePromotionSchema.partial().superRefine((data, ctx) => {
  validateDateWindow(data, ctx);

  if (data.valueType === "fixed" && data.currencyCode === null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["currencyCode"],
      message: "Currency is required for fixed-amount promotions",
    });
  }

  if (data.valueType === "percentage" && data.value !== undefined && data.value > 100) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["value"],
      message: "Percentage discount cannot exceed 100",
    });
  }
});

export type CreatePromotionInput = z.input<typeof createPromotionSchema>;
export type UpdatePromotionInput = z.input<typeof updatePromotionSchema>;

// ============================================================================
// 9. Cart Module
// ============================================================================

export interface CheckoutAddressDTO {
  firstName?: string | null;
  lastName?: string | null;
  address1: string;
  address2?: string | null;
  city: string;
  province?: string | null;
  postalCode?: string | null;
  countryCode: string;
  phone?: string | null;
}

export const checkoutAddressSchema = z.object({
  firstName: z.string().nullable().optional(),
  lastName: z.string().nullable().optional(),
  address1: z.string().min(1),
  address2: z.string().nullable().optional(),
  city: z.string().min(1),
  province: z.string().nullable().optional(),
  postalCode: z.string().nullable().optional(),
  countryCode: z
    .string()
    .length(2)
    .transform((v) => v.toLowerCase()),
  phone: z.string().nullable().optional(),
});

export interface CartLineItemDTO {
  id: string;
  cartId: string;
  productId: string;
  variantId: string;
  title: string;
  variantTitle: string | null;
  sku: string | null;
  unitPrice: number;
  quantity: number;
  subtotal: number;
  metadata: Record<string, unknown> | null;
}

export interface CartShippingMethodDTO {
  id: string;
  cartId: string;
  providerId: string;
  name: string;
  amount: number;
}

export interface CartDTO {
  id: string;
  regionId: string;
  salesChannelId: string | null;
  customerId: string | null;
  email: string | null;
  currencyCode: string;
  shippingAddress: CheckoutAddressDTO | null;
  billingAddress: CheckoutAddressDTO | null;
  promoCodes: string[];
  items: CartLineItemDTO[];
  shippingMethods: CartShippingMethodDTO[];
  subtotal: number;
  discountTotal: number;
  shippingTotal: number;
  taxTotal: number;
  total: number;
  completedAt: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export const createCartSchema = z.object({
  regionId: z.string().min(1),
  salesChannelId: z.string().nullable().optional(),
  customerId: z.string().nullable().optional(),
  email: z.string().email().nullable().optional(),
  metadata: boundedMetadataSchema.optional(),
});

export const updateCartSchema = z.object({
  email: z.string().email().nullable().optional(),
  customerId: z.string().nullable().optional(),
  shippingAddress: checkoutAddressSchema.nullable().optional(),
  billingAddress: checkoutAddressSchema.nullable().optional(),
  metadata: boundedMetadataSchema.optional(),
});

const MAX_MINOR_UNIT_AMOUNT = 2_147_483_647;
const MAX_LINE_ITEM_QUANTITY = 10_000;

export const addCartLineItemSchema = z.object({
  variantId: z.string().min(1),
  quantity: z.number().int().positive().max(MAX_LINE_ITEM_QUANTITY).default(1),
});

export const updateCartLineItemSchema = z.object({
  quantity: z.number().int().positive().max(MAX_LINE_ITEM_QUANTITY),
});

export const addCartShippingMethodSchema = z.object({
  shippingOptionId: z.string().min(1).optional(),
  providerId: z.string().min(1).optional().default("flat-rate"),
  name: z.string().min(1).optional().default("Standard Shipping"),
});

export const applyCartPromoSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .transform((v) => v.toUpperCase()),
});

export type CreateCartInput = z.input<typeof createCartSchema>;
export type UpdateCartInput = z.input<typeof updateCartSchema>;
export type AddCartLineItemInput = z.input<typeof addCartLineItemSchema>;
export type UpdateCartLineItemInput = z.input<typeof updateCartLineItemSchema>;
export type AddCartShippingMethodInput = z.input<typeof addCartShippingMethodSchema>;
export type ApplyCartPromoInput = z.input<typeof applyCartPromoSchema>;

// ============================================================================
// 10. Payment, Fulfillment & Order Modules
// ============================================================================

export type PaymentCollectionStatus =
  | "not_paid"
  | "authorized"
  | "partially_captured"
  | "captured"
  | "partially_refunded"
  | "refunded"
  | "canceled";

export interface PaymentRefundDTO {
  id: string;
  paymentId: string;
  amount: number;
  reason: string | null;
  createdAt: string;
}

export interface PaymentRecordDTO {
  id: string;
  paymentCollectionId: string;
  providerId: string;
  externalTransactionId: string;
  currencyCode: string;
  amount: number;
  capturedAmount: number;
  refundedAmount: number;
  status: string;
  refunds: PaymentRefundDTO[];
  createdAt: string;
}

export interface PaymentCollectionDTO {
  id: string;
  currencyCode: string;
  amount: number;
  authorizedAmount: number;
  capturedAmount: number;
  refundedAmount: number;
  status: PaymentCollectionStatus;
  payments: PaymentRecordDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface FulfillmentItemSnapshot {
  orderItemId: string;
  variantId?: string | null;
  sku: string | null;
  title: string;
  quantity: number;
}

export interface FulfillmentDTO {
  id: string;
  providerId: string;
  locationId: string | null;
  externalShipmentId: string | null;
  trackingNumber: string | null;
  status: "created" | "shipped" | "delivered" | "canceled";
  items: FulfillmentItemSnapshot[];
  shippingAddress: CheckoutAddressDTO | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  canceledAt: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export type OrderStatus = "pending" | "completed" | "canceled" | "archived";
export type OrderFulfillmentStatus =
  | "not_fulfilled"
  | "partially_fulfilled"
  | "fulfilled"
  | "partially_shipped"
  | "shipped"
  | "partially_delivered"
  | "delivered"
  | "canceled";

export interface OrderItemDTO {
  id: string;
  orderId: string;
  productId: string;
  variantId: string;
  title: string;
  variantTitle: string | null;
  sku: string | null;
  unitPrice: number;
  quantity: number;
  fulfilledQuantity: number;
  returnedQuantity: number;
  subtotal: number;
}

export interface OrderReturnDTO {
  id: string;
  orderId: string;
  items: Array<{ orderItemId: string; quantity: number }>;
  refundAmount: number;
  reason: string | null;
  status: "requested" | "received" | "canceled";
  createdAt: string;
}

export interface OrderDTO {
  id: string;
  displayId: number;
  status: OrderStatus;
  paymentStatus: PaymentCollectionStatus;
  fulfillmentStatus: OrderFulfillmentStatus;
  regionId: string;
  salesChannelId: string | null;
  customerId: string | null;
  email: string | null;
  currencyCode: string;
  subtotal: number;
  discountTotal: number;
  shippingTotal: number;
  taxTotal: number;
  total: number;
  shippingAddress: CheckoutAddressDTO | null;
  billingAddress: CheckoutAddressDTO | null;
  items: OrderItemDTO[];
  returns: OrderReturnDTO[];
  paymentCollections?: PaymentCollectionDTO[];
  fulfillments?: FulfillmentDTO[];
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export const refundOrderSchema = z.object({
  paymentId: z.string().min(1).optional(),
  amount: z.number().int().positive().max(MAX_MINOR_UNIT_AMOUNT),
  reason: z.string().optional(),
});

export const createOrderFulfillmentSchema = z.object({
  locationId: z.string().nullable().optional(),
  providerId: z.string().min(1).optional().default("flat-rate"),
  items: z
    .array(
      z.object({
        orderItemId: z.string().min(1),
        quantity: z.number().int().positive().max(MAX_LINE_ITEM_QUANTITY),
      }),
    )
    .optional(),
});

export const createOrderReturnSchema = z.object({
  items: z
    .array(
      z.object({
        orderItemId: z.string().min(1),
        quantity: z.number().int().positive().max(MAX_LINE_ITEM_QUANTITY),
      }),
    )
    .min(1),
  reason: z.string().optional(),
});

export type RefundOrderInput = z.input<typeof refundOrderSchema>;
export type CreateOrderFulfillmentInput = z.input<typeof createOrderFulfillmentSchema>;
export type CreateOrderReturnInput = z.input<typeof createOrderReturnSchema>;
