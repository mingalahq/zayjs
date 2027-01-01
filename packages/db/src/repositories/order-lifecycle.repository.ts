import type {
  CreateDraftOrderInput,
  CreateRefundReasonInput,
  CreateReturnReasonInput,
  DraftOrderDTO,
  DraftOrderItemDTO,
  DraftOrderStatus,
  OrderChangeActionDTO,
  OrderChangeDTO,
  OrderClaimDTO,
  OrderClaimItemDTO,
  OrderClaimStatus,
  OrderClaimType,
  OrderExchangeAdditionalItemDTO,
  OrderExchangeDTO,
  OrderExchangeReturnItemDTO,
  OrderExchangeStatus,
  OrderReturnDTO,
  RefundReasonDTO,
  ReturnReasonDTO,
} from "@zay/types";
import { and, asc, count, desc, eq, gte, ilike, lte, or, type SQL, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { withPersistenceErrors } from "../errors.js";
import { generateEntityId } from "../id.js";
import { escapeLikePattern } from "../query-utils.js";
import {
  draftOrders,
  orderChanges,
  orderClaims,
  orderExchanges,
  orderItems,
  orderReturns,
  orders,
  refundReasons,
  returnReasons,
} from "../schemas/order.js";

export interface OrderLifecycleRepository {
  listReturnReasons(): Promise<ReturnReasonDTO[]>;
  createReturnReason(input: CreateReturnReasonInput): Promise<ReturnReasonDTO>;
  deleteReturnReason(id: string): Promise<boolean>;

  listRefundReasons(): Promise<RefundReasonDTO[]>;
  createRefundReason(input: CreateRefundReasonInput): Promise<RefundReasonDTO>;
  deleteRefundReason(id: string): Promise<boolean>;

  markReturnReceived(
    returnId: string,
    input: {
      locationId: string | null;
      items: Array<{ orderItemId: string; quantity: number }>;
    },
  ): Promise<OrderReturnDTO | null>;

  listDraftOrders(): Promise<DraftOrderDTO[]>;
  listDraftOrdersPaginated(filters: {
    q?: string;
    status?: string;
    regionId?: string;
    createdAfter?: Date;
    createdBefore?: Date;
    updatedAfter?: Date;
    updatedBefore?: Date;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
    limit: number;
    offset: number;
  }): Promise<{ draftOrders: DraftOrderDTO[]; count: number }>;
  findDraftOrderById(id: string): Promise<DraftOrderDTO | null>;
  createDraftOrder(input: CreateDraftOrderInput): Promise<DraftOrderDTO>;
  markDraftOrderCompleted(id: string, orderId: string): Promise<DraftOrderDTO | null>;
  cancelDraftOrder(id: string): Promise<DraftOrderDTO | null>;
  deleteDraftOrder(id: string): Promise<boolean>;

  listOrderChanges(orderId: string): Promise<OrderChangeDTO[]>;
  applyOrderChange(
    orderId: string,
    actions: OrderChangeActionDTO[],
    createdBy?: string | null,
  ): Promise<OrderChangeDTO>;

  listExchanges(orderId: string): Promise<OrderExchangeDTO[]>;
  findExchangeById(id: string): Promise<OrderExchangeDTO | null>;
  createExchange(input: {
    orderId: string;
    status?: OrderExchangeStatus;
    returnId?: string | null;
    fulfillmentId?: string | null;
    returnItems: OrderExchangeReturnItemDTO[];
    additionalItems: OrderExchangeAdditionalItemDTO[];
    differenceAmount: number;
    paymentCollectionId?: string | null;
    refundId?: string | null;
    note?: string | null;
    metadata?: Record<string, unknown> | null;
  }): Promise<OrderExchangeDTO>;
  updateExchange(
    id: string,
    patch: Partial<{
      status: OrderExchangeStatus;
      returnId: string | null;
      fulfillmentId: string | null;
      paymentCollectionId: string | null;
      refundId: string | null;
      note: string | null;
      metadata: Record<string, unknown> | null;
    }>,
  ): Promise<OrderExchangeDTO | null>;

  listClaims(orderId: string): Promise<OrderClaimDTO[]>;
  findClaimById(id: string): Promise<OrderClaimDTO | null>;
  createClaim(input: {
    orderId: string;
    type: OrderClaimType;
    status?: OrderClaimStatus;
    claimItems: OrderClaimItemDTO[];
    additionalItems?: OrderExchangeAdditionalItemDTO[];
    refundAmount?: number;
    refundId?: string | null;
    fulfillmentId?: string | null;
    note?: string | null;
    metadata?: Record<string, unknown> | null;
  }): Promise<OrderClaimDTO>;
  updateClaim(
    id: string,
    patch: Partial<{
      status: OrderClaimStatus;
      refundId: string | null;
      fulfillmentId: string | null;
      note: string | null;
      metadata: Record<string, unknown> | null;
    }>,
  ): Promise<OrderClaimDTO | null>;
}

export class PostgresOrderLifecycleRepository implements OrderLifecycleRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  private toDraftDTO(row: typeof draftOrders.$inferSelect): DraftOrderDTO {
    return {
      id: row.id,
      displayId: row.displayId,
      status: row.status as DraftOrderStatus,
      regionId: row.regionId,
      salesChannelId: row.salesChannelId ?? null,
      customerId: row.customerId ?? null,
      email: row.email ?? null,
      currencyCode: row.currencyCode,
      items: row.items ?? [],
      shippingAddress: row.shippingAddress ?? null,
      shippingTotal: row.shippingTotal,
      subtotal: row.subtotal,
      taxTotal: row.taxTotal,
      total: row.total,
      orderId: row.orderId ?? null,
      note: row.note ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listReturnReasons(): Promise<ReturnReasonDTO[]> {
    const rows = await this.db.select().from(returnReasons).orderBy(desc(returnReasons.createdAt));
    return rows.map((r) => ({
      id: r.id,
      value: r.value,
      label: r.label,
      description: r.description ?? null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async createReturnReason(input: CreateReturnReasonInput): Promise<ReturnReasonDTO> {
    const [row] = await withPersistenceErrors(() =>
      this.db
        .insert(returnReasons)
        .values({
          id: generateEntityId("rr"),
          value: input.value.toLowerCase(),
          label: input.label,
          description: input.description ?? null,
        })
        .returning(),
    );

    return {
      id: row!.id,
      value: row!.value,
      label: row!.label,
      description: row!.description ?? null,
      createdAt: row!.createdAt.toISOString(),
    };
  }

  async deleteReturnReason(id: string): Promise<boolean> {
    const rows = await this.db
      .delete(returnReasons)
      .where(eq(returnReasons.id, id))
      .returning({ id: returnReasons.id });

    return rows.length > 0;
  }

  async listRefundReasons(): Promise<RefundReasonDTO[]> {
    const rows = await this.db.select().from(refundReasons).orderBy(desc(refundReasons.createdAt));
    return rows.map((r) => ({
      id: r.id,
      label: r.label,
      description: r.description ?? null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async createRefundReason(input: CreateRefundReasonInput): Promise<RefundReasonDTO> {
    const [row] = await this.db
      .insert(refundReasons)
      .values({
        id: generateEntityId("rfr"),
        label: input.label,
        description: input.description ?? null,
      })
      .returning();

    return {
      id: row!.id,
      label: row!.label,
      description: row!.description ?? null,
      createdAt: row!.createdAt.toISOString(),
    };
  }

  async deleteRefundReason(id: string): Promise<boolean> {
    const rows = await this.db
      .delete(refundReasons)
      .where(eq(refundReasons.id, id))
      .returning({ id: refundReasons.id });

    return rows.length > 0;
  }

  async markReturnReceived(
    returnId: string,
    input: {
      locationId: string | null;
      items: Array<{ orderItemId: string; quantity: number }>;
    },
  ): Promise<OrderReturnDTO | null> {
    const [row] = await this.db
      .update(orderReturns)
      .set({
        status: "received",
        receivedAt: new Date(),
        restockedLocationId: input.locationId,
        receivedItems: input.items,
      })
      .where(and(eq(orderReturns.id, returnId), eq(orderReturns.status, "requested")))
      .returning();

    if (!row) {
      return null;
    }

    return {
      id: row.id,
      orderId: row.orderId,
      items: row.items ?? [],
      refundAmount: row.refundAmount,
      reason: row.reason ?? null,
      status: row.status as OrderReturnDTO["status"],
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listDraftOrders(): Promise<DraftOrderDTO[]> {
    const rows = await this.db.select().from(draftOrders).orderBy(desc(draftOrders.createdAt));
    return rows.map((r) => this.toDraftDTO(r));
  }

  async listDraftOrdersPaginated(filters: {
    q?: string;
    status?: string;
    regionId?: string;
    createdAfter?: Date;
    createdBefore?: Date;
    updatedAfter?: Date;
    updatedBefore?: Date;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
    limit: number;
    offset: number;
  }): Promise<{ draftOrders: DraftOrderDTO[]; count: number }> {
    const conditions: SQL[] = [];

    if (filters.status) {
      conditions.push(eq(draftOrders.status, filters.status));
    }

    if (filters.regionId) {
      conditions.push(eq(draftOrders.regionId, filters.regionId));
    }

    if (filters.createdAfter) {
      conditions.push(gte(draftOrders.createdAt, filters.createdAfter));
    }

    if (filters.createdBefore) {
      conditions.push(lte(draftOrders.createdAt, filters.createdBefore));
    }

    if (filters.updatedAfter) {
      conditions.push(gte(draftOrders.updatedAt, filters.updatedAfter));
    }

    if (filters.updatedBefore) {
      conditions.push(lte(draftOrders.updatedAt, filters.updatedBefore));
    }

    if (filters.q) {
      const stripped = filters.q.trim().replace(/^#/, "");
      const asNum = Number.parseInt(stripped, 10);
      const pattern = `%${escapeLikePattern(filters.q)}%`;
      const searchCond =
        /^\d+$/.test(stripped) && Number.isSafeInteger(asNum)
          ? or(
              eq(draftOrders.displayId, asNum),
              ilike(draftOrders.id, pattern),
              ilike(draftOrders.email, pattern),
              ilike(draftOrders.note, pattern),
            )
          : or(
              ilike(draftOrders.id, pattern),
              ilike(draftOrders.email, pattern),
              ilike(draftOrders.note, pattern),
            );

      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const dir = filters.sortOrder === "asc" ? asc : desc;
    let orderExpr: SQL = dir(draftOrders.createdAt);

    if (filters.sortBy === "displayId") {
      orderExpr = dir(draftOrders.displayId);
    } else if (filters.sortBy === "status") {
      orderExpr = dir(draftOrders.status);
    } else if (filters.sortBy === "total") {
      orderExpr = dir(draftOrders.total);
    }

    const [totalRow] = await this.db
      .select({ total: count() })
      .from(draftOrders)
      .where(whereClause);

    const rows = await this.db
      .select()
      .from(draftOrders)
      .where(whereClause)
      .orderBy(orderExpr)
      .limit(filters.limit)
      .offset(filters.offset);

    return {
      draftOrders: rows.map((r) => this.toDraftDTO(r)),
      count: Number(totalRow?.total ?? 0),
    };
  }

  async findDraftOrderById(id: string): Promise<DraftOrderDTO | null> {
    const [row] = await this.db.select().from(draftOrders).where(eq(draftOrders.id, id)).limit(1);
    return row ? this.toDraftDTO(row) : null;
  }

  async createDraftOrder(input: CreateDraftOrderInput): Promise<DraftOrderDTO> {
    const items: DraftOrderItemDTO[] = input.items.map((item) => ({
      id: generateEntityId("doi"),
      productId: item.productId ?? null,
      variantId: item.variantId ?? null,
      title: item.title,
      variantTitle: item.variantTitle ?? null,
      sku: item.sku ?? null,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      subtotal: item.unitPrice * item.quantity,
    }));
    const subtotal = items.reduce((s, i) => s + i.subtotal, 0);
    const shippingTotal = input.shippingTotal ?? 0;

    const [row] = await this.db
      .insert(draftOrders)
      .values({
        id: generateEntityId("dord"),
        status: "open",
        regionId: input.regionId,
        salesChannelId: input.salesChannelId ?? null,
        customerId: input.customerId ?? null,
        email: input.email ?? null,
        currencyCode: input.currencyCode.toLowerCase(),
        items,
        shippingTotal,
        subtotal,
        taxTotal: 0,
        total: subtotal + shippingTotal,
        note: input.note ?? null,
      })
      .returning();

    return this.toDraftDTO(row!);
  }

  async markDraftOrderCompleted(id: string, orderId: string): Promise<DraftOrderDTO | null> {
    const [row] = await this.db
      .update(draftOrders)
      .set({ status: "completed", orderId, updatedAt: new Date() })
      .where(and(eq(draftOrders.id, id), eq(draftOrders.status, "open")))
      .returning();

    return row ? this.toDraftDTO(row) : null;
  }

  async cancelDraftOrder(id: string): Promise<DraftOrderDTO | null> {
    const [row] = await this.db
      .update(draftOrders)
      .set({ status: "canceled", updatedAt: new Date() })
      .where(and(eq(draftOrders.id, id), eq(draftOrders.status, "open")))
      .returning();

    return row ? this.toDraftDTO(row) : null;
  }

  async deleteDraftOrder(id: string): Promise<boolean> {
    const rows = await this.db
      .delete(draftOrders)
      .where(eq(draftOrders.id, id))
      .returning({ id: draftOrders.id });

    return rows.length > 0;
  }

  async listOrderChanges(orderId: string): Promise<OrderChangeDTO[]> {
    const rows = await this.db
      .select()
      .from(orderChanges)
      .where(eq(orderChanges.orderId, orderId))
      .orderBy(desc(orderChanges.createdAt));

    return rows.map((r) => ({
      id: r.id,
      orderId: r.orderId,
      status: r.status as OrderChangeDTO["status"],
      actions: r.actions ?? [],
      differenceAmount: r.differenceAmount,
      createdBy: r.createdBy ?? null,
      confirmedAt: r.confirmedAt ? r.confirmedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  private async applyOrderChangeAction(
    tx: Parameters<Parameters<NodePgDatabase<Record<string, unknown>>["transaction"]>[0]>[0],
    orderId: string,
    action: OrderChangeActionDTO,
  ): Promise<void> {
    if (action.type === "item_add") {
      const qty = action.quantity ?? 1;
      const unitPrice = action.unitPrice ?? 0;
      await tx.insert(orderItems).values({
        id: generateEntityId("ordi"),
        orderId,
        productId: action.productId ?? "custom",
        variantId: action.variantId ?? "custom",
        title: action.title ?? "Custom Item",
        variantTitle: action.variantTitle ?? null,
        sku: action.sku ?? null,
        unitPrice,
        quantity: qty,
        subtotal: unitPrice * qty,
      });

      return;
    }

    if (action.type === "item_update" && action.orderItemId) {
      const itemScope = and(eq(orderItems.id, action.orderItemId), eq(orderItems.orderId, orderId));
      const [item] = await tx.select().from(orderItems).where(itemScope).limit(1);

      if (!item || action.quantity === undefined) {
        return;
      }

      if (action.quantity <= 0) {
        await tx.delete(orderItems).where(itemScope);
      } else {
        await tx
          .update(orderItems)
          .set({
            quantity: action.quantity,
            subtotal: item.unitPrice * action.quantity,
          })
          .where(itemScope);
      }

      return;
    }

    if (action.type === "item_remove" && action.orderItemId) {
      await tx
        .delete(orderItems)
        .where(and(eq(orderItems.id, action.orderItemId), eq(orderItems.orderId, orderId)));
    }
  }

  async applyOrderChange(
    orderId: string,
    actions: OrderChangeActionDTO[],
    createdBy?: string | null,
  ): Promise<OrderChangeDTO> {
    return this.db.transaction(async (tx) => {
      const [orderRow] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for("update")
        .limit(1);

      if (!orderRow) {
        throw new Error(`Order "${orderId}" not found`);
      }

      const prevSubtotal = orderRow.subtotal;

      for (const action of actions) {
        await this.applyOrderChangeAction(tx, orderId, action);
      }

      const [agg] = await tx
        .select({
          totalSubtotal: sql<number>`COALESCE(SUM(${orderItems.subtotal}), 0)::int`,
        })
        .from(orderItems)
        .where(eq(orderItems.orderId, orderId));
      const nextSubtotal = Number(agg?.totalSubtotal ?? 0);
      const differenceAmount = nextSubtotal - prevSubtotal;
      const nextTotal = Math.max(
        0,
        nextSubtotal - orderRow.discountTotal + orderRow.shippingTotal + orderRow.taxTotal,
      );

      await tx
        .update(orders)
        .set({ subtotal: nextSubtotal, total: nextTotal, updatedAt: new Date() })
        .where(eq(orders.id, orderId));

      const now = new Date();
      const [changeRow] = await tx
        .insert(orderChanges)
        .values({
          id: generateEntityId("ordchg"),
          orderId,
          status: "confirmed",
          actions,
          differenceAmount,
          createdBy: createdBy ?? null,
          confirmedAt: now,
          createdAt: now,
        })
        .returning();

      return {
        id: changeRow!.id,
        orderId: changeRow!.orderId,
        status: "confirmed",
        actions: changeRow!.actions ?? [],
        differenceAmount: changeRow!.differenceAmount,
        createdBy: changeRow!.createdBy ?? null,
        confirmedAt: now.toISOString(),
        createdAt: changeRow!.createdAt.toISOString(),
      };
    });
  }

  private toExchangeDTO(row: typeof orderExchanges.$inferSelect): OrderExchangeDTO {
    return {
      id: row.id,
      orderId: row.orderId,
      status: row.status as OrderExchangeStatus,
      returnId: row.returnId ?? null,
      fulfillmentId: row.fulfillmentId ?? null,
      returnItems: row.returnItems ?? [],
      additionalItems: row.additionalItems ?? [],
      differenceAmount: row.differenceAmount,
      paymentCollectionId: row.paymentCollectionId ?? null,
      refundId: row.refundId ?? null,
      note: row.note ?? null,
      metadata: row.metadata ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toClaimDTO(row: typeof orderClaims.$inferSelect): OrderClaimDTO {
    return {
      id: row.id,
      orderId: row.orderId,
      type: row.type as OrderClaimType,
      status: row.status as OrderClaimStatus,
      claimItems: row.claimItems ?? [],
      additionalItems: row.additionalItems ?? [],
      refundAmount: row.refundAmount,
      refundId: row.refundId ?? null,
      fulfillmentId: row.fulfillmentId ?? null,
      note: row.note ?? null,
      metadata: row.metadata ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listExchanges(orderId: string): Promise<OrderExchangeDTO[]> {
    const rows = await this.db
      .select()
      .from(orderExchanges)
      .where(eq(orderExchanges.orderId, orderId))
      .orderBy(desc(orderExchanges.createdAt));

    return rows.map((r) => this.toExchangeDTO(r));
  }

  async findExchangeById(id: string): Promise<OrderExchangeDTO | null> {
    const rows = await this.db
      .select()
      .from(orderExchanges)
      .where(eq(orderExchanges.id, id))
      .limit(1);

    return rows[0] ? this.toExchangeDTO(rows[0]) : null;
  }

  async createExchange(input: {
    orderId: string;
    status?: OrderExchangeStatus;
    returnId?: string | null;
    fulfillmentId?: string | null;
    returnItems: OrderExchangeReturnItemDTO[];
    additionalItems: OrderExchangeAdditionalItemDTO[];
    differenceAmount: number;
    paymentCollectionId?: string | null;
    refundId?: string | null;
    note?: string | null;
    metadata?: Record<string, unknown> | null;
  }): Promise<OrderExchangeDTO> {
    const now = new Date();
    const [row] = await this.db
      .insert(orderExchanges)
      .values({
        id: generateEntityId("exch"),
        orderId: input.orderId,
        status: input.status ?? "awaiting_return",
        returnId: input.returnId ?? null,
        fulfillmentId: input.fulfillmentId ?? null,
        returnItems: input.returnItems,
        additionalItems: input.additionalItems,
        differenceAmount: input.differenceAmount,
        paymentCollectionId: input.paymentCollectionId ?? null,
        refundId: input.refundId ?? null,
        note: input.note ?? null,
        metadata: input.metadata ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return this.toExchangeDTO(row!);
  }

  async updateExchange(
    id: string,
    patch: Partial<{
      status: OrderExchangeStatus;
      returnId: string | null;
      fulfillmentId: string | null;
      paymentCollectionId: string | null;
      refundId: string | null;
      note: string | null;
      metadata: Record<string, unknown> | null;
    }>,
  ): Promise<OrderExchangeDTO | null> {
    const rows = await this.db
      .update(orderExchanges)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(orderExchanges.id, id))
      .returning();

    return rows[0] ? this.toExchangeDTO(rows[0]) : null;
  }

  async listClaims(orderId: string): Promise<OrderClaimDTO[]> {
    const rows = await this.db
      .select()
      .from(orderClaims)
      .where(eq(orderClaims.orderId, orderId))
      .orderBy(desc(orderClaims.createdAt));

    return rows.map((r) => this.toClaimDTO(r));
  }

  async findClaimById(id: string): Promise<OrderClaimDTO | null> {
    const rows = await this.db.select().from(orderClaims).where(eq(orderClaims.id, id)).limit(1);
    return rows[0] ? this.toClaimDTO(rows[0]) : null;
  }

  async createClaim(input: {
    orderId: string;
    type: OrderClaimType;
    status?: OrderClaimStatus;
    claimItems: OrderClaimItemDTO[];
    additionalItems?: OrderExchangeAdditionalItemDTO[];
    refundAmount?: number;
    refundId?: string | null;
    fulfillmentId?: string | null;
    note?: string | null;
    metadata?: Record<string, unknown> | null;
  }): Promise<OrderClaimDTO> {
    const now = new Date();
    const [row] = await this.db
      .insert(orderClaims)
      .values({
        id: generateEntityId("clm"),
        orderId: input.orderId,
        type: input.type,
        status: input.status ?? "open",
        claimItems: input.claimItems,
        additionalItems: input.additionalItems ?? [],
        refundAmount: input.refundAmount ?? 0,
        refundId: input.refundId ?? null,
        fulfillmentId: input.fulfillmentId ?? null,
        note: input.note ?? null,
        metadata: input.metadata ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return this.toClaimDTO(row!);
  }

  async updateClaim(
    id: string,
    patch: Partial<{
      status: OrderClaimStatus;
      refundId: string | null;
      fulfillmentId: string | null;
      note: string | null;
      metadata: Record<string, unknown> | null;
    }>,
  ): Promise<OrderClaimDTO | null> {
    const rows = await this.db
      .update(orderClaims)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(orderClaims.id, id))
      .returning();

    return rows[0] ? this.toClaimDTO(rows[0]) : null;
  }
}
