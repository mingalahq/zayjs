import { z } from "zod";
import { boundedMetadataSchema } from "./commerce.js";

// ============================================================================
// 5. Stock Location Module
// ============================================================================

export interface StockLocationAddressDTO {
  address1: string;
  address2?: string | null;
  city: string;
  province?: string | null;
  postalCode?: string | null;
  countryCode: string;
}

export interface StockLocationDTO {
  id: string;
  name: string;
  address: StockLocationAddressDTO | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export const stockLocationAddressSchema = z.object({
  address1: z.string().min(1),
  address2: z.string().nullable().optional(),
  city: z.string().min(1),
  province: z.string().nullable().optional(),
  postalCode: z.string().nullable().optional(),
  countryCode: z
    .string()
    .length(2)
    .transform((v) => v.toLowerCase()),
});

export const createStockLocationSchema = z.object({
  name: z.string().min(1),
  address: stockLocationAddressSchema.nullable().optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const updateStockLocationSchema = createStockLocationSchema.partial();

export type CreateStockLocationInput = z.input<typeof createStockLocationSchema>;
export type UpdateStockLocationInput = z.input<typeof updateStockLocationSchema>;

// ============================================================================
// 6. Inventory & Reservations Module
// ============================================================================

export interface InventoryLevelDTO {
  id: string;
  inventoryItemId: string;
  locationId: string;
  stockedQuantity: number;
  reservedQuantity: number;
  incomingQuantity: number;
  availableQuantity: number;
}

export interface InventoryItemDTO {
  id: string;
  sku: string | null;
  title: string | null;
  description: string | null;
  requiresShipping: boolean;
  weight: number | null;
  hsCode: string | null;
  originCountry: string | null;
  levels: InventoryLevelDTO[];
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReservationItemDTO {
  id: string;
  inventoryItemId: string;
  locationId: string;
  lineItemId: string | null;
  quantity: number;
  description: string | null;
  allowBackorder: boolean;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export const createInventoryItemSchema = z.object({
  sku: z.string().min(1).nullable().optional(),
  title: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  requiresShipping: z.boolean().optional().default(true),
  weight: z.number().int().nonnegative().nullable().optional(),
  hsCode: z.string().nullable().optional(),
  originCountry: z.string().nullable().optional(),
  metadata: z.record(z.unknown()).optional(),
  /** Optional product variant ID to automatically link via `product_variant ↔ inventory_item`. */
  variantId: z.string().min(1).optional(),
});

export const upsertInventoryLevelSchema = z.object({
  locationId: z.string().min(1),
  /** Omitted quantities stay unchanged on an existing level and start at 0 on a new one. */
  stockedQuantity: z.number().int().nonnegative().optional(),
  incomingQuantity: z.number().int().nonnegative().optional(),
});

export const adjustInventoryLevelSchema = z.object({
  delta: z.number().int(),
});

export const createReservationSchema = z.object({
  inventoryItemId: z.string().min(1),
  locationId: z.string().min(1),
  quantity: z.number().int().positive(),
  lineItemId: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  allowBackorder: z.boolean().optional().default(false),
  metadata: z.record(z.unknown()).optional(),
});

export type CreateInventoryItemInput = z.input<typeof createInventoryItemSchema>;
export type UpsertInventoryLevelInput = z.input<typeof upsertInventoryLevelSchema>;
export type AdjustInventoryLevelInput = z.input<typeof adjustInventoryLevelSchema>;
export type CreateReservationInput = z.input<typeof createReservationSchema>;

// ============================================================================
// 7. Customer & Customer Groups Module
// ============================================================================

export interface CustomerAddressDTO {
  id: string;
  customerId: string;
  addressName: string | null;
  isDefaultShipping: boolean;
  isDefaultBilling: boolean;
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  address1: string;
  address2: string | null;
  city: string;
  countryCode: string;
  province: string | null;
  postalCode: string | null;
  phone: string | null;
  metadata: Record<string, unknown> | null;
}

export interface CustomerGroupDTO {
  id: string;
  name: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerDTO {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  companyName: string | null;
  hasAccount: boolean;
  authUserId: string | null;
  addresses: CustomerAddressDTO[];
  groups: CustomerGroupDTO[];
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export const createCustomerSchema = z.object({
  email: z
    .string()
    .email()
    .transform((v) => v.toLowerCase()),
  firstName: z.string().nullable().optional(),
  lastName: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  companyName: z.string().nullable().optional(),
  hasAccount: z.boolean().optional().default(false),
  authUserId: z.string().nullable().optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const updateCustomerSchema = createCustomerSchema.partial();

export const updateSelfCustomerSchema = createCustomerSchema
  .pick({
    firstName: true,
    lastName: true,
    phone: true,
    companyName: true,
  })
  .partial();

export const createCustomerAddressSchema = z.object({
  addressName: z.string().nullable().optional(),
  isDefaultShipping: z.boolean().optional().default(false),
  isDefaultBilling: z.boolean().optional().default(false),
  firstName: z.string().nullable().optional(),
  lastName: z.string().nullable().optional(),
  company: z.string().nullable().optional(),
  address1: z.string().min(1),
  address2: z.string().nullable().optional(),
  city: z.string().min(1),
  countryCode: z
    .string()
    .length(2)
    .transform((v) => v.toLowerCase()),
  province: z.string().nullable().optional(),
  postalCode: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  metadata: boundedMetadataSchema.optional(),
});

export const updateCustomerAddressSchema = createCustomerAddressSchema.partial();

export const createCustomerGroupSchema = z.object({
  name: z.string().min(1),
  metadata: z.record(z.unknown()).optional(),
});

export type CreateCustomerInput = z.input<typeof createCustomerSchema>;
export type UpdateCustomerInput = z.input<typeof updateCustomerSchema>;
export type UpdateSelfCustomerInput = z.input<typeof updateSelfCustomerSchema>;
export type CreateCustomerAddressInput = z.input<typeof createCustomerAddressSchema>;
export type UpdateCustomerAddressInput = z.input<typeof updateCustomerAddressSchema>;
export type CreateCustomerGroupInput = z.input<typeof createCustomerGroupSchema>;
