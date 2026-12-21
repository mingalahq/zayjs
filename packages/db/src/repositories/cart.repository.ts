import type {
  CartDTO,
  CartLineItemDTO,
  CartShippingMethodDTO,
  CheckoutAddressDTO,
  UpdateCartInput,
} from "@zay/types";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { generateEntityId } from "../id.js";
import { cartLineItems, cartShippingMethods, carts } from "../schemas/cart.js";

export type RawCartRecord = Omit<
  CartDTO,
  "subtotal" | "discountTotal" | "shippingTotal" | "taxTotal" | "total"
>;

export interface CreateRawCartInput {
  regionId: string;
  currencyCode: string;
  salesChannelId?: string | null;
  customerId?: string | null;
  email?: string | null;
  metadata?: Record<string, unknown>;
}

export interface AddRawLineItemInput {
  productId: string;
  variantId: string;
  title: string;
  variantTitle?: string | null;
  sku?: string | null;
  unitPrice: number;
  quantity: number;
  metadata?: Record<string, unknown>;
}

/**
 * Shopping cart persistence contract.
 * - `findById`, `update`, and `updateLineItem` return `null` when the target record does not exist.
 * - `deleteLineItem` returns `true` when a line item was deleted, or `false` if not found.
 */
export interface CartRepository {
  findById(id: string): Promise<RawCartRecord | null>;
  create(input: CreateRawCartInput): Promise<RawCartRecord>;
  update(id: string, input: UpdateCartInput): Promise<RawCartRecord | null>;
  setPromoCodes(id: string, promoCodes: string[]): Promise<RawCartRecord | null>;
  claimForCompletion(id: string): Promise<RawCartRecord | null>;
  markCompleted(id: string, completedAt: Date | null): Promise<RawCartRecord | null>;
  addLineItem(cartId: string, input: AddRawLineItemInput): Promise<CartLineItemDTO>;
  updateLineItem(
    cartId: string,
    lineId: string,
    quantity: number,
    unitPrice?: number,
  ): Promise<CartLineItemDTO | null>;
  deleteLineItem(cartId: string, lineId: string): Promise<boolean>;
  setShippingMethod(
    cartId: string,
    input: { providerId: string; name: string; amount: number },
  ): Promise<CartShippingMethodDTO>;
}

function toLineItemDTO(row: typeof cartLineItems.$inferSelect): CartLineItemDTO {
  return {
    id: row.id,
    cartId: row.cartId,
    productId: row.productId,
    variantId: row.variantId,
    title: row.title,
    variantTitle: row.variantTitle ?? null,
    sku: row.sku ?? null,
    unitPrice: row.unitPrice,
    quantity: row.quantity,
    subtotal: row.unitPrice * row.quantity,
    metadata: row.metadata ?? null,
  };
}

export class PostgresCartRepository implements CartRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  private async hydrate(row: typeof carts.$inferSelect): Promise<RawCartRecord> {
    const [items, shippingRows] = await Promise.all([
      this.db.select().from(cartLineItems).where(eq(cartLineItems.cartId, row.id)),
      this.db.select().from(cartShippingMethods).where(eq(cartShippingMethods.cartId, row.id)),
    ]);

    return {
      id: row.id,
      regionId: row.regionId,
      salesChannelId: row.salesChannelId ?? null,
      customerId: row.customerId ?? null,
      email: row.email ?? null,
      currencyCode: row.currencyCode,
      shippingAddress: row.shippingAddress ?? null,
      billingAddress: row.billingAddress ?? null,
      promoCodes: row.promoCodes ?? [],
      items: items.map(toLineItemDTO),
      shippingMethods: shippingRows.map((s) => ({
        id: s.id,
        cartId: s.cartId,
        providerId: s.providerId,
        name: s.name,
        amount: s.amount,
      })),
      completedAt: row.completedAt ? row.completedAt.toISOString() : null,
      metadata: row.metadata ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async findById(id: string): Promise<RawCartRecord | null> {
    const rows = await this.db
      .select()
      .from(carts)
      .where(and(eq(carts.id, id), isNull(carts.deletedAt)))
      .limit(1);

    return rows[0] ? this.hydrate(rows[0]) : null;
  }

  async create(input: CreateRawCartInput): Promise<RawCartRecord> {
    const id = generateEntityId("cart");
    const [inserted] = await this.db
      .insert(carts)
      .values({
        id,
        regionId: input.regionId,
        salesChannelId: input.salesChannelId ?? null,
        customerId: input.customerId ?? null,
        email: input.email ?? null,
        currencyCode: input.currencyCode.toLowerCase(),
        metadata: input.metadata ?? null,
      })
      .returning();

    return this.hydrate(inserted!);
  }

  async update(id: string, input: UpdateCartInput): Promise<RawCartRecord | null> {
    const values: Partial<typeof carts.$inferInsert> = { updatedAt: new Date() };

    if (input.email !== undefined) {
      values.email = input.email;
    }

    if (input.customerId !== undefined) {
      values.customerId = input.customerId;
    }

    if (input.shippingAddress !== undefined) {
      values.shippingAddress = input.shippingAddress as CheckoutAddressDTO | null;
    }

    if (input.billingAddress !== undefined) {
      values.billingAddress = input.billingAddress as CheckoutAddressDTO | null;
    }

    if (input.metadata !== undefined) {
      values.metadata = input.metadata;
    }

    const rows = await this.db
      .update(carts)
      .set(values)
      .where(and(eq(carts.id, id), isNull(carts.deletedAt)))
      .returning();

    return rows[0] ? this.hydrate(rows[0]) : null;
  }

  async setPromoCodes(id: string, promoCodes: string[]): Promise<RawCartRecord | null> {
    const unique = Array.from(new Set(promoCodes.map((c) => c.toUpperCase())));
    const rows = await this.db
      .update(carts)
      .set({ promoCodes: unique, updatedAt: new Date() })
      .where(and(eq(carts.id, id), isNull(carts.deletedAt)))
      .returning();

    return rows[0] ? this.hydrate(rows[0]) : null;
  }

  async claimForCompletion(id: string): Promise<RawCartRecord | null> {
    const now = new Date();
    const rows = await this.db
      .update(carts)
      .set({ completedAt: now, updatedAt: now })
      .where(and(eq(carts.id, id), isNull(carts.completedAt), isNull(carts.deletedAt)))
      .returning();

    return rows[0] ? this.hydrate(rows[0]) : null;
  }

  async markCompleted(id: string, completedAt: Date | null): Promise<RawCartRecord | null> {
    const rows = await this.db
      .update(carts)
      .set({ completedAt, updatedAt: new Date() })
      .where(and(eq(carts.id, id), isNull(carts.deletedAt)))
      .returning();

    return rows[0] ? this.hydrate(rows[0]) : null;
  }

  async addLineItem(cartId: string, input: AddRawLineItemInput): Promise<CartLineItemDTO> {
    const now = new Date();
    const [saved] = await this.db
      .insert(cartLineItems)
      .values({
        id: generateEntityId("cali"),
        cartId,
        productId: input.productId,
        variantId: input.variantId,
        title: input.title,
        variantTitle: input.variantTitle ?? null,
        sku: input.sku ?? null,
        unitPrice: input.unitPrice,
        quantity: input.quantity,
        metadata: input.metadata ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [cartLineItems.cartId, cartLineItems.variantId],
        set: {
          quantity: sql`${cartLineItems.quantity} + ${input.quantity}`,
          unitPrice: input.unitPrice,
          updatedAt: now,
        },
      })
      .returning();

    return toLineItemDTO(saved!);
  }

  async updateLineItem(
    cartId: string,
    lineId: string,
    quantity: number,
    unitPrice?: number,
  ): Promise<CartLineItemDTO | null> {
    const rows = await this.db
      .update(cartLineItems)
      .set({
        quantity,
        ...(unitPrice !== undefined ? { unitPrice } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(cartLineItems.id, lineId), eq(cartLineItems.cartId, cartId)))
      .returning();

    return rows[0] ? toLineItemDTO(rows[0]) : null;
  }

  async deleteLineItem(cartId: string, lineId: string): Promise<boolean> {
    const rows = await this.db
      .delete(cartLineItems)
      .where(and(eq(cartLineItems.id, lineId), eq(cartLineItems.cartId, cartId)))
      .returning({ id: cartLineItems.id });

    return rows.length > 0;
  }

  async setShippingMethod(
    cartId: string,
    input: { providerId: string; name: string; amount: number },
  ): Promise<CartShippingMethodDTO> {
    return this.db.transaction(async (tx) => {
      await tx.delete(cartShippingMethods).where(eq(cartShippingMethods.cartId, cartId));

      const [inserted] = await tx
        .insert(cartShippingMethods)
        .values({
          id: generateEntityId("csm"),
          cartId,
          providerId: input.providerId,
          name: input.name,
          amount: input.amount,
        })
        .returning();

      return {
        id: inserted!.id,
        cartId: inserted!.cartId,
        providerId: inserted!.providerId,
        name: inserted!.name,
        amount: inserted!.amount,
      };
    });
  }
}
