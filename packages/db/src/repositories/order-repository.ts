import type {
  CheckoutAddressDTO,
  OrderDTO,
  OrderEventDTO,
  OrderEventType,
  OrderFulfillmentStatus,
  OrderItemDTO,
  OrderReturnDTO,
  OrderStatus,
  PaymentCollectionStatus,
  RemoteQueryFindAllOptions,
} from "@zay/types";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { PersistenceError } from "../errors.js";
import { generateEntityId } from "../id.js";
import { escapeLikePattern } from "../query-utils.js";
import { orderEvents, orderItems, orderReturns, orders } from "../schemas/order.js";

export interface CreateOrderSnapshotInput {
  regionId: string;
  salesChannelId?: string | null;
  customerId?: string | null;
  email?: string | null;
  currencyCode: string;
  subtotal: number;
  discountTotal: number;
  shippingTotal: number;
  taxTotal: number;
  total: number;
  shippingAddress?: CheckoutAddressDTO | null;
  billingAddress?: CheckoutAddressDTO | null;
  paymentStatus?: PaymentCollectionStatus;
  items: Array<{
    productId: string;
    variantId: string;
    title: string;
    variantTitle?: string | null;
    sku?: string | null;
    unitPrice: number;
    quantity: number;
    subtotal: number;
  }>;
  metadata?: Record<string, unknown>;
}

export interface OrderListFilters {
  q?: string;
  status?: string;
  paymentStatus?: string;
  fulfillmentStatus?: string;
  regionId?: string;
  salesChannelId?: string;
  salesChannelIds?: string[];
  customerId?: string;
  email?: string;
  customerOrEmail?: { customerId: string; email: string };
  createdAfter?: Date;
  createdBefore?: Date;
  updatedAfter?: Date;
  updatedBefore?: Date;
  limit?: number;
  offset?: number;
  sort?: string;
  direction?: "asc" | "desc";
}

export interface AddOrderEventInput {
  type: OrderEventType;
  actor?: string | null;
  message: string;
  metadata?: Record<string, unknown>;
}

/**
 * Order persistence contract.
 * - `findById` and `update*` return `null` when the target order does not exist.
 */
export interface OrderRepository {
  list(options?: RemoteQueryFindAllOptions): Promise<OrderDTO[]>;
  listPaginated(
    filters?: OrderListFilters,
  ): Promise<{ orders: OrderDTO[]; count: number; limit: number; offset: number }>;
  findById(id: string): Promise<OrderDTO | null>;
  findByDisplayId?(displayId: number): Promise<OrderDTO | null>;
  findByIds(ids: string[]): Promise<OrderDTO[]>;
  create(input: CreateOrderSnapshotInput): Promise<OrderDTO>;
  updateStatuses(
    id: string,
    patch: {
      status?: OrderStatus;
      paymentStatus?: PaymentCollectionStatus;
      fulfillmentStatus?: OrderFulfillmentStatus;
    },
  ): Promise<OrderDTO | null>;
  incrementFulfilledQuantities(
    orderId: string,
    updates: Array<{ orderItemId: string; quantity: number }>,
  ): Promise<OrderDTO | null>;
  decrementFulfilledQuantities(
    orderId: string,
    updates: Array<{ orderItemId: string; quantity: number }>,
  ): Promise<OrderDTO | null>;
  createReturn(
    orderId: string,
    input: {
      items: Array<{ orderItemId: string; quantity: number }>;
      refundAmount: number;
      reason?: string;
      requireFulfilled?: boolean;
    },
  ): Promise<OrderReturnDTO>;
  cancelReturn(orderId: string, returnId: string): Promise<boolean>;
  addEvent(orderId: string, input: AddOrderEventInput): Promise<OrderEventDTO>;
  listEvents(orderId: string): Promise<OrderEventDTO[]>;
  listCustomerEvents(
    customerId: string,
    pagination?: { limit?: number; offset?: number },
  ): Promise<{ events: OrderEventDTO[]; count: number; limit: number; offset: number }>;
  hardDelete(id: string): Promise<boolean>;
}

export class PostgresOrderRepository implements OrderRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  private async hydrate(rows: Array<typeof orders.$inferSelect>): Promise<OrderDTO[]> {
    if (rows.length === 0) {
      return [];
    }

    const ids = rows.map((r) => r.id);

    const [itemRows, retRows] = await Promise.all([
      this.db.select().from(orderItems).where(inArray(orderItems.orderId, ids)),
      this.db.select().from(orderReturns).where(inArray(orderReturns.orderId, ids)),
    ]);

    const itemsByOrder = new Map<string, OrderItemDTO[]>();

    for (const i of itemRows) {
      const list = itemsByOrder.get(i.orderId) ?? [];
      list.push({
        id: i.id,
        orderId: i.orderId,
        productId: i.productId,
        variantId: i.variantId,
        title: i.title,
        variantTitle: i.variantTitle ?? null,
        sku: i.sku ?? null,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
        fulfilledQuantity: i.fulfilledQuantity,
        returnedQuantity: i.returnedQuantity,
        subtotal: i.subtotal,
      });
      itemsByOrder.set(i.orderId, list);
    }

    const returnsByOrder = new Map<string, OrderReturnDTO[]>();

    for (const r of retRows) {
      const list = returnsByOrder.get(r.orderId) ?? [];
      list.push({
        id: r.id,
        orderId: r.orderId,
        items: r.items ?? [],
        refundAmount: r.refundAmount,
        reason: r.reason ?? null,
        status: r.status as OrderReturnDTO["status"],
        createdAt: r.createdAt.toISOString(),
      });
      returnsByOrder.set(r.orderId, list);
    }

    return rows.map((o) => ({
      id: o.id,
      displayId: o.displayId,
      status: o.status as OrderStatus,
      paymentStatus: o.paymentStatus as PaymentCollectionStatus,
      fulfillmentStatus: o.fulfillmentStatus as OrderFulfillmentStatus,
      regionId: o.regionId,
      salesChannelId: o.salesChannelId ?? null,
      customerId: o.customerId ?? null,
      email: o.email ?? null,
      currencyCode: o.currencyCode,
      subtotal: o.subtotal,
      discountTotal: o.discountTotal,
      shippingTotal: o.shippingTotal,
      taxTotal: o.taxTotal,
      total: o.total,
      shippingAddress: o.shippingAddress ?? null,
      billingAddress: o.billingAddress ?? null,
      items: itemsByOrder.get(o.id) ?? [],
      returns: returnsByOrder.get(o.id) ?? [],
      metadata: o.metadata ?? null,
      createdAt: o.createdAt.toISOString(),
      updatedAt: o.updatedAt.toISOString(),
    }));
  }

  async list(options: RemoteQueryFindAllOptions = {}): Promise<OrderDTO[]> {
    const query = this.db
      .select()
      .from(orders)
      .where(isNull(orders.deletedAt))
      .orderBy(desc(orders.displayId))
      .$dynamic();
    const rows = await (options.limit === undefined ? query : query.limit(options.limit));

    return this.hydrate(rows);
  }

  private buildListConditions(filters: OrderListFilters): SQL[] {
    const conditions: SQL[] = [isNull(orders.deletedAt)];

    if (filters.status) {
      conditions.push(eq(orders.status, filters.status));
    }

    if (filters.paymentStatus) {
      conditions.push(eq(orders.paymentStatus, filters.paymentStatus));
    }

    if (filters.fulfillmentStatus) {
      conditions.push(eq(orders.fulfillmentStatus, filters.fulfillmentStatus));
    }

    if (filters.regionId) {
      conditions.push(eq(orders.regionId, filters.regionId));
    }

    if (filters.salesChannelId) {
      conditions.push(eq(orders.salesChannelId, filters.salesChannelId));
    }

    this.appendChannelAndOwnerConditions(conditions, filters);
    this.appendDateAndSearchConditions(conditions, filters);

    return conditions;
  }

  private appendChannelAndOwnerConditions(conditions: SQL[], filters: OrderListFilters): void {
    if (filters.salesChannelIds) {
      if (filters.salesChannelIds.length === 0) {
        conditions.push(isNull(orders.salesChannelId));
      } else {
        const channelCond = or(
          isNull(orders.salesChannelId),
          inArray(orders.salesChannelId, filters.salesChannelIds),
        );

        if (channelCond) {
          conditions.push(channelCond);
        }
      }
    }

    if (filters.customerOrEmail) {
      const ownerCond = or(
        eq(orders.customerId, filters.customerOrEmail.customerId),
        eq(sql`lower(${orders.email})`, filters.customerOrEmail.email.toLowerCase()),
      );

      if (ownerCond) {
        conditions.push(ownerCond);
      }

      return;
    }

    if (filters.customerId) {
      conditions.push(eq(orders.customerId, filters.customerId));
    }

    if (filters.email) {
      conditions.push(eq(sql`lower(${orders.email})`, filters.email.toLowerCase()));
    }
  }

  private appendDateAndSearchConditions(conditions: SQL[], filters: OrderListFilters): void {
    if (filters.createdAfter) {
      conditions.push(gte(orders.createdAt, filters.createdAfter));
    }

    if (filters.createdBefore) {
      conditions.push(lte(orders.createdAt, filters.createdBefore));
    }

    if (filters.updatedAfter) {
      conditions.push(gte(orders.updatedAt, filters.updatedAfter));
    }

    if (filters.updatedBefore) {
      conditions.push(lte(orders.updatedAt, filters.updatedBefore));
    }

    if (filters.q) {
      const stripped = filters.q.trim().replace(/^#/, "");
      const asNum = Number.parseInt(stripped, 10);
      const pattern = `%${escapeLikePattern(filters.q)}%`;
      const searchCond =
        /^\d+$/.test(stripped) && Number.isSafeInteger(asNum)
          ? or(eq(orders.displayId, asNum), ilike(orders.id, pattern), ilike(orders.email, pattern))
          : or(ilike(orders.id, pattern), ilike(orders.email, pattern));

      if (searchCond) {
        conditions.push(searchCond);
      }
    }
  }

  async listPaginated(
    filters: OrderListFilters = {},
  ): Promise<{ orders: OrderDTO[]; count: number; limit: number; offset: number }> {
    const limit = filters.limit ?? 20;
    const offset = filters.offset ?? 0;
    const conditions = this.buildListConditions(filters);

    const whereClause = and(...conditions);

    const [totalRows, pageRows] = await Promise.all([
      this.db.select({ value: count() }).from(orders).where(whereClause),
      this.db
        .select()
        .from(orders)
        .where(whereClause)
        .orderBy(
          ...(() => {
            const direction = filters.direction === "asc" ? asc : desc;
            if (filters.sort === "displayId") {
              return [direction(orders.displayId)];
            }
            if (filters.sort === "date") {
              return [direction(orders.createdAt), asc(orders.id)];
            }
            if (filters.sort === "customer") {
              return [direction(orders.email), asc(orders.id)];
            }
            if (filters.sort === "payment") {
              return [direction(orders.paymentStatus), asc(orders.id)];
            }
            if (filters.sort === "fulfillment") {
              return [direction(orders.fulfillmentStatus), asc(orders.id)];
            }
            if (filters.sort === "total") {
              return [direction(orders.total), asc(orders.id)];
            }
            return [desc(orders.displayId)];
          })(),
        )
        .limit(limit)
        .offset(offset),
    ]);

    return {
      orders: await this.hydrate(pageRows),
      count: Number(totalRows[0]?.value ?? 0),
      limit,
      offset,
    };
  }

  async findById(id: string): Promise<OrderDTO | null> {
    const rows = await this.db
      .select()
      .from(orders)
      .where(and(eq(orders.id, id), isNull(orders.deletedAt)))
      .limit(1);
    const hydrated = await this.hydrate(rows);

    return hydrated[0] ?? null;
  }

  async findByDisplayId(displayId: number): Promise<OrderDTO | null> {
    const rows = await this.db
      .select()
      .from(orders)
      .where(and(eq(orders.displayId, displayId), isNull(orders.deletedAt)))
      .limit(1);
    const hydrated = await this.hydrate(rows);

    return hydrated[0] ?? null;
  }

  async findByIds(ids: string[]): Promise<OrderDTO[]> {
    if (ids.length === 0) {
      return [];
    }

    const rows = await this.db
      .select()
      .from(orders)
      .where(and(inArray(orders.id, ids), isNull(orders.deletedAt)));

    return this.hydrate(rows);
  }

  async create(input: CreateOrderSnapshotInput): Promise<OrderDTO> {
    const id = generateEntityId("ord");

    return this.db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(orders)
        .values({
          id,
          status: "pending",
          paymentStatus: input.paymentStatus ?? "authorized",
          fulfillmentStatus: "not_fulfilled",
          regionId: input.regionId,
          salesChannelId: input.salesChannelId ?? null,
          customerId: input.customerId ?? null,
          email: input.email ?? null,
          currencyCode: input.currencyCode.toLowerCase(),
          subtotal: input.subtotal,
          discountTotal: input.discountTotal,
          shippingTotal: input.shippingTotal,
          taxTotal: input.taxTotal,
          total: input.total,
          shippingAddress: input.shippingAddress ?? null,
          billingAddress: input.billingAddress ?? null,
          metadata: input.metadata ?? null,
        })
        .returning();

      const itemRows =
        input.items.length > 0
          ? await tx
              .insert(orderItems)
              .values(
                input.items.map((item) => ({
                  id: generateEntityId("ordli"),
                  orderId: id,
                  productId: item.productId,
                  variantId: item.variantId,
                  title: item.title,
                  variantTitle: item.variantTitle ?? null,
                  sku: item.sku ?? null,
                  unitPrice: item.unitPrice,
                  quantity: item.quantity,
                  subtotal: item.subtotal,
                })),
              )
              .returning()
          : [];

      const o = inserted!;

      return {
        id: o.id,
        displayId: o.displayId,
        status: o.status as OrderStatus,
        paymentStatus: o.paymentStatus as PaymentCollectionStatus,
        fulfillmentStatus: o.fulfillmentStatus as OrderFulfillmentStatus,
        regionId: o.regionId,
        salesChannelId: o.salesChannelId ?? null,
        customerId: o.customerId ?? null,
        email: o.email ?? null,
        currencyCode: o.currencyCode,
        subtotal: o.subtotal,
        discountTotal: o.discountTotal,
        shippingTotal: o.shippingTotal,
        taxTotal: o.taxTotal,
        total: o.total,
        shippingAddress: o.shippingAddress ?? null,
        billingAddress: o.billingAddress ?? null,
        items: itemRows.map((i) => ({
          id: i.id,
          orderId: i.orderId,
          productId: i.productId,
          variantId: i.variantId,
          title: i.title,
          variantTitle: i.variantTitle ?? null,
          sku: i.sku ?? null,
          unitPrice: i.unitPrice,
          quantity: i.quantity,
          fulfilledQuantity: i.fulfilledQuantity,
          returnedQuantity: i.returnedQuantity,
          subtotal: i.subtotal,
        })),
        returns: [],
        metadata: o.metadata ?? null,
        createdAt: o.createdAt.toISOString(),
        updatedAt: o.updatedAt.toISOString(),
      };
    });
  }

  async updateStatuses(
    id: string,
    patch: {
      status?: OrderStatus;
      paymentStatus?: PaymentCollectionStatus;
      fulfillmentStatus?: OrderFulfillmentStatus;
    },
  ): Promise<OrderDTO | null> {
    const values: Partial<typeof orders.$inferInsert> = { updatedAt: new Date() };

    if (patch.status) {
      values.status = patch.status;
    }

    if (patch.paymentStatus) {
      values.paymentStatus = patch.paymentStatus;
    }

    if (patch.fulfillmentStatus) {
      values.fulfillmentStatus = patch.fulfillmentStatus;
    }

    const rows = await this.db
      .update(orders)
      .set(values)
      .where(and(eq(orders.id, id), isNull(orders.deletedAt)))
      .returning();
    const hydrated = await this.hydrate(rows);

    return hydrated[0] ?? null;
  }

  private async updateFulfilledQuantities(
    orderId: string,
    updates: Array<{ orderItemId: string; quantity: number }>,
    mode: "increment" | "decrement",
  ): Promise<OrderDTO | null> {
    const updatedRow = await this.db.transaction(async (tx) => {
      const [orderRow] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.id, orderId), isNull(orders.deletedAt)))
        .for("update")
        .limit(1);

      if (!orderRow) {
        return null;
      }

      for (const u of updates) {
        if (mode === "increment") {
          const updated = await tx
            .update(orderItems)
            .set({
              fulfilledQuantity: sql`${orderItems.fulfilledQuantity} + ${u.quantity}`,
            })
            .where(
              and(
                eq(orderItems.id, u.orderItemId),
                eq(orderItems.orderId, orderId),
                sql`${orderItems.fulfilledQuantity} + ${u.quantity} <= ${orderItems.quantity}`,
              ),
            )
            .returning({ id: orderItems.id });

          if (updated.length === 0) {
            throw new PersistenceError(
              `Cannot fulfill ${u.quantity} unit(s) of item "${u.orderItemId}" — exceeds remaining unfulfilled quantity.`,
              { code: "ORDER_FULFILLMENT_EXCEEDED" },
            );
          }
        } else {
          await tx
            .update(orderItems)
            .set({
              fulfilledQuantity: sql`GREATEST(0, ${orderItems.fulfilledQuantity} - ${u.quantity})`,
            })
            .where(and(eq(orderItems.id, u.orderItemId), eq(orderItems.orderId, orderId)));
        }
      }

      const items = await tx
        .select({
          quantity: orderItems.quantity,
          fulfilledQuantity: orderItems.fulfilledQuantity,
        })
        .from(orderItems)
        .where(eq(orderItems.orderId, orderId));

      const allFulfilled = items.every((i) => i.fulfilledQuantity >= i.quantity);
      const anyFulfilled = items.some((i) => i.fulfilledQuantity > 0);
      let fulfillmentStatus: OrderFulfillmentStatus = "not_fulfilled";

      if (allFulfilled) {
        fulfillmentStatus = "fulfilled";
      } else if (anyFulfilled) {
        fulfillmentStatus = "partially_fulfilled";
      }

      const [nextOrder] = await tx
        .update(orders)
        .set({ fulfillmentStatus, updatedAt: new Date() })
        .where(eq(orders.id, orderId))
        .returning();

      return nextOrder ?? null;
    });

    if (!updatedRow) {
      return null;
    }

    const hydrated = await this.hydrate([updatedRow]);

    return hydrated[0] ?? null;
  }

  async incrementFulfilledQuantities(
    orderId: string,
    updates: Array<{ orderItemId: string; quantity: number }>,
  ): Promise<OrderDTO | null> {
    return this.updateFulfilledQuantities(orderId, updates, "increment");
  }

  async decrementFulfilledQuantities(
    orderId: string,
    updates: Array<{ orderItemId: string; quantity: number }>,
  ): Promise<OrderDTO | null> {
    return this.updateFulfilledQuantities(orderId, updates, "decrement");
  }

  async createReturn(
    orderId: string,
    input: {
      items: Array<{ orderItemId: string; quantity: number }>;
      refundAmount: number;
      reason?: string;
      requireFulfilled?: boolean;
    },
  ): Promise<OrderReturnDTO> {
    return this.db.transaction(async (tx) => {
      const [orderRow] = await tx
        .select({ id: orders.id, status: orders.status })
        .from(orders)
        .where(eq(orders.id, orderId))
        .for("update")
        .limit(1);

      if (!orderRow) {
        throw new PersistenceError(`Order "${orderId}" not found.`, {
          code: "ORDER_NOT_FOUND",
        });
      }

      if (orderRow.status === "canceled") {
        throw new PersistenceError(`Order "${orderId}" is canceled and cannot be returned.`, {
          code: "ORDER_CANCELED",
        });
      }

      const aggregated = new Map<string, number>();

      for (const ri of input.items) {
        aggregated.set(ri.orderItemId, (aggregated.get(ri.orderItemId) ?? 0) + ri.quantity);
      }

      const eligibleColumn = input.requireFulfilled
        ? orderItems.fulfilledQuantity
        : orderItems.quantity;

      for (const [orderItemId, qty] of aggregated.entries()) {
        const updated = await tx
          .update(orderItems)
          .set({
            returnedQuantity: sql`${orderItems.returnedQuantity} + ${qty}`,
          })
          .where(
            and(
              eq(orderItems.id, orderItemId),
              eq(orderItems.orderId, orderId),
              sql`${orderItems.returnedQuantity} + ${qty} <= ${eligibleColumn}`,
            ),
          )
          .returning({ id: orderItems.id });

        if (updated.length === 0) {
          throw new PersistenceError(
            `Cannot return ${qty} unit(s) of item "${orderItemId}" — exceeds returnable quantity.`,
            { code: "ORDER_RETURN_EXCEEDED" },
          );
        }
      }

      const [row] = await tx
        .insert(orderReturns)
        .values({
          id: generateEntityId("ret"),
          orderId,
          items: input.items,
          refundAmount: input.refundAmount,
          reason: input.reason ?? null,
          status: "requested",
        })
        .returning();

      return {
        id: row!.id,
        orderId: row!.orderId,
        items: row!.items ?? [],
        refundAmount: row!.refundAmount,
        reason: row!.reason ?? null,
        status: row!.status as OrderReturnDTO["status"],
        createdAt: row!.createdAt.toISOString(),
      };
    });
  }

  async cancelReturn(orderId: string, returnId: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [retRow] = await tx
        .update(orderReturns)
        .set({ status: "canceled" })
        .where(
          and(
            eq(orderReturns.id, returnId),
            eq(orderReturns.orderId, orderId),
            sql`${orderReturns.status} != 'canceled'`,
          ),
        )
        .returning();

      if (!retRow) {
        return false;
      }

      for (const ri of retRow.items ?? []) {
        await tx
          .update(orderItems)
          .set({
            returnedQuantity: sql`GREATEST(0, ${orderItems.returnedQuantity} - ${ri.quantity})`,
          })
          .where(and(eq(orderItems.id, ri.orderItemId), eq(orderItems.orderId, orderId)));
      }

      return true;
    });
  }

  async addEvent(orderId: string, input: AddOrderEventInput): Promise<OrderEventDTO> {
    const [row] = await this.db
      .insert(orderEvents)
      .values({
        id: generateEntityId("oevt"),
        orderId,
        type: input.type,
        actor: input.actor ?? null,
        message: input.message,
        metadata: input.metadata ?? null,
      })
      .returning();

    return {
      id: row!.id,
      orderId: row!.orderId,
      type: row!.type as OrderEventType,
      actor: row!.actor ?? null,
      message: row!.message,
      metadata: row!.metadata ?? null,
      createdAt: row!.createdAt.toISOString(),
    };
  }

  async listEvents(orderId: string): Promise<OrderEventDTO[]> {
    const rows = await this.db
      .select()
      .from(orderEvents)
      .where(eq(orderEvents.orderId, orderId))
      .orderBy(desc(orderEvents.createdAt));

    return rows.map((row) => ({
      id: row.id,
      orderId: row.orderId,
      type: row.type as OrderEventType,
      actor: row.actor ?? null,
      message: row.message,
      metadata: row.metadata ?? null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async listCustomerEvents(
    customerId: string,
    pagination: { limit?: number; offset?: number } = {},
  ): Promise<{ events: OrderEventDTO[]; count: number; limit: number; offset: number }> {
    const limit = pagination.limit ?? 20;
    const offset = pagination.offset ?? 0;
    const conditions = and(eq(orders.customerId, customerId), isNull(orders.deletedAt));
    const joinCondition = eq(orderEvents.orderId, orders.id);

    const [totalRows, eventRows] = await Promise.all([
      this.db
        .select({ value: count() })
        .from(orderEvents)
        .innerJoin(orders, joinCondition)
        .where(conditions),
      this.db
        .select({
          id: orderEvents.id,
          orderId: orderEvents.orderId,
          type: orderEvents.type,
          actor: orderEvents.actor,
          message: orderEvents.message,
          metadata: orderEvents.metadata,
          createdAt: orderEvents.createdAt,
        })
        .from(orderEvents)
        .innerJoin(orders, joinCondition)
        .where(conditions)
        .orderBy(desc(orderEvents.createdAt), desc(orderEvents.id))
        .limit(limit)
        .offset(offset),
    ]);

    return {
      events: eventRows.map((row) => ({
        id: row.id,
        orderId: row.orderId,
        type: row.type as OrderEventType,
        actor: row.actor ?? null,
        message: row.message,
        metadata: row.metadata ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
      count: Number(totalRows[0]?.value ?? 0),
      limit,
      offset,
    };
  }

  async hardDelete(id: string): Promise<boolean> {
    const rows = await this.db.delete(orders).where(eq(orders.id, id)).returning({ id: orders.id });
    return rows.length > 0;
  }
}
