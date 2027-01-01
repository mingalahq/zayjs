import {
  type AddOrderEventInput,
  type CreateOrderSnapshotInput,
  type OrderListFilters,
  type OrderRepository,
  PersistenceError,
} from "@zay/db/internal";
import type {
  EventBusLike,
  OrderDTO,
  OrderEventDTO,
  OrderFulfillmentStatus,
  OrderReturnDTO,
  OrderStatus,
  PaymentCollectionStatus,
  RemoteQueryFindAllOptions,
} from "@zay/types";
import { formatOrderNumber } from "@zay/utils";
import { ConflictError, NotFoundError, ValidationError } from "#http/utils";
import { nonCriticalError } from "#kernel/logger";

const NON_CANCELABLE_ORDER_STATUSES = new Set(["canceled", "completed", "archived"]);
const NON_CANCELABLE_PAYMENT_STATUSES = new Set(["captured", "partially_refunded", "refunded"]);
const CANCELABLE_FULFILLMENT_STATUSES = new Set(["not_fulfilled", "canceled"]);

/**
 * Returns a human-readable reason why an order cannot be canceled, or `null` if cancelable.
 */
export function getOrderCancelRestriction(order: OrderDTO): string | null {
  if (NON_CANCELABLE_ORDER_STATUSES.has(order.status)) {
    return `Order cannot be canceled because it is already ${order.status}.`;
  }

  if (NON_CANCELABLE_PAYMENT_STATUSES.has(order.paymentStatus)) {
    return "Captured orders cannot be canceled directly. Issue a refund instead.";
  }

  const hasActiveFulfillment = (order.fulfillments ?? []).some((f) => f.status !== "canceled");

  if (hasActiveFulfillment || !CANCELABLE_FULFILLMENT_STATUSES.has(order.fulfillmentStatus)) {
    return "Cancel all active shipments before canceling this order, or create a return for shipped items.";
  }

  return null;
}

export class OrderService {
  constructor(
    private readonly repo: OrderRepository,
    private readonly events?: EventBusLike,
  ) {}

  list(options?: RemoteQueryFindAllOptions): Promise<OrderDTO[]> {
    return this.repo.list(options);
  }

  listPaginated(
    filters?: OrderListFilters,
  ): Promise<{ orders: OrderDTO[]; count: number; limit: number; offset: number }> {
    return this.repo.listPaginated(filters);
  }

  retrieve(id: string): Promise<OrderDTO | null> {
    return this.repo.findById(id);
  }

  async retrieveByDisplayId(displayId: number): Promise<OrderDTO | null> {
    if (!this.repo.findByDisplayId) {
      return null;
    }

    return this.repo.findByDisplayId(displayId);
  }

  findByIds(ids: string[]): Promise<OrderDTO[]> {
    return this.repo.findByIds(ids);
  }

  async create(input: CreateOrderSnapshotInput): Promise<OrderDTO> {
    const order = await this.repo.create(input);
    await this.repo
      .addEvent(order.id, {
        type: "order.placed",
        actor: input.email ?? null,
        message: `Order ${formatOrderNumber(order.displayId)} placed`,
        metadata: { total: order.total, currencyCode: order.currencyCode },
      })
      .catch((err) => nonCriticalError("order:service", err));

    return order;
  }

  updateStatuses(
    id: string,
    patch: {
      status?: OrderStatus;
      paymentStatus?: PaymentCollectionStatus;
      fulfillmentStatus?: OrderFulfillmentStatus;
    },
  ): Promise<OrderDTO | null> {
    return this.repo.updateStatuses(id, patch);
  }

  async incrementFulfilledQuantities(
    orderId: string,
    updates: Array<{ orderItemId: string; quantity: number }>,
  ): Promise<OrderDTO | null> {
    try {
      return await this.repo.incrementFulfilledQuantities(orderId, updates);
    } catch (err) {
      if (err instanceof PersistenceError && err.code === "ORDER_FULFILLMENT_EXCEEDED") {
        throw new ConflictError(err.message, { cause: err });
      }

      throw err;
    }
  }

  decrementFulfilledQuantities(
    orderId: string,
    updates: Array<{ orderItemId: string; quantity: number }>,
  ): Promise<OrderDTO | null> {
    return this.repo.decrementFulfilledQuantities(orderId, updates);
  }

  private countReturnedQuantities(returns: OrderDTO["returns"]): Map<string, number> {
    const alreadyReturned = new Map<string, number>();

    for (const existingReturn of returns) {
      if (existingReturn.status === "canceled") {
        continue;
      }

      for (const retItem of existingReturn.items) {
        alreadyReturned.set(
          retItem.orderItemId,
          (alreadyReturned.get(retItem.orderItemId) ?? 0) + retItem.quantity,
        );
      }
    }

    return alreadyReturned;
  }

  private calculateReturnRefundAmount(
    order: OrderDTO,
    items: Array<{ orderItemId: string; quantity: number }>,
    requireFulfilled: boolean,
  ): number {
    const alreadyReturned = this.countReturnedQuantities(order.returns);
    let refundAmount = 0;

    for (const reqItem of items) {
      const line = order.items.find((i) => i.id === reqItem.orderItemId);

      if (!line) {
        throw new NotFoundError(`Order item "${reqItem.orderItemId}" not found.`);
      }

      const returnedSoFar = alreadyReturned.get(line.id) ?? 0;
      const eligibleBase = requireFulfilled ? line.fulfilledQuantity : line.quantity;
      const returnable = eligibleBase - returnedSoFar;

      if (reqItem.quantity > returnable) {
        const unitLabel = requireFulfilled ? "fulfilled unit(s)" : "unit(s)";
        throw new ValidationError(
          `Cannot return ${reqItem.quantity} of "${line.title}" — only ${Math.max(0, returnable)} ${unitLabel} remain returnable.`,
        );
      }

      alreadyReturned.set(line.id, returnedSoFar + reqItem.quantity);
      refundAmount += line.unitPrice * reqItem.quantity;
    }

    if (order.subtotal > 0 && order.discountTotal > 0) {
      const netSubtotal = Math.max(0, order.subtotal - order.discountTotal);
      return Math.max(0, Math.round((refundAmount * netSubtotal) / order.subtotal));
    }

    return refundAmount;
  }

  private mapReturnPersistenceError(err: unknown): never {
    if (err instanceof PersistenceError) {
      if (err.code === "ORDER_RETURN_EXCEEDED") {
        throw new ValidationError(err.message, { cause: err });
      }

      if (err.code === "ORDER_CANCELED") {
        throw new ConflictError(err.message, { cause: err });
      }

      if (err.code === "ORDER_NOT_FOUND") {
        throw new NotFoundError(err.message, { cause: err });
      }
    }

    throw err;
  }

  async createReturn(
    orderId: string,
    input: { items: Array<{ orderItemId: string; quantity: number }>; reason?: string },
    actor?: string | null,
    options: { requireFulfilled?: boolean } = {},
  ): Promise<OrderReturnDTO> {
    const requireFulfilled = options.requireFulfilled ?? true;
    const order = await this.repo.findById(orderId);

    if (!order) {
      throw new NotFoundError(`Order "${orderId}" not found.`);
    }

    if (order.status === "canceled") {
      throw new ConflictError(`Order "${orderId}" is canceled and cannot be returned.`);
    }

    const refundAmount = this.calculateReturnRefundAmount(order, input.items, requireFulfilled);

    let orderReturn: OrderReturnDTO;

    try {
      orderReturn = await this.repo.createReturn(orderId, {
        items: input.items,
        refundAmount,
        reason: input.reason,
        requireFulfilled,
      });
    } catch (err) {
      this.mapReturnPersistenceError(err);
    }

    await this.repo
      .addEvent(orderId, {
        type: "order.return_requested",
        actor: actor ?? null,
        message: input.reason ? `Return requested: ${input.reason}` : "Return requested",
        metadata: { returnId: orderReturn.id, refundAmount },
      })
      .catch((err) => nonCriticalError("order:service", err));

    return orderReturn;
  }

  async cancelReturn(orderId: string, returnId: string, actor?: string | null): Promise<boolean> {
    const order = await this.repo.findById(orderId);

    if (!order) {
      return false;
    }

    const target = order.returns.find((r) => r.id === returnId);

    if (!target) {
      return false;
    }

    if (target.status !== "requested") {
      throw new ConflictError(
        `Return "${returnId}" cannot be canceled because it is ${target.status}.`,
      );
    }

    const canceled = await this.repo.cancelReturn(orderId, returnId);

    if (canceled) {
      await this.repo
        .addEvent(orderId, {
          type: "order.note",
          actor: actor ?? null,
          message: `Return ${returnId} canceled`,
          metadata: { returnId },
        })
        .catch((err) => nonCriticalError("order:service", err));
    }

    return canceled;
  }

  async cancel(orderId: string, reason?: string, actor?: string | null): Promise<OrderDTO | null> {
    const existing = await this.repo.findById(orderId);

    if (!existing) {
      return null;
    }

    const restriction = getOrderCancelRestriction(existing);

    if (restriction) {
      throw new ConflictError(restriction);
    }

    const updated = await this.repo.updateStatuses(orderId, {
      status: "canceled",
      fulfillmentStatus: "canceled",
    });

    if (updated) {
      await this.repo
        .addEvent(orderId, {
          type: "order.canceled",
          actor: actor ?? null,
          message: reason ? `Order canceled: ${reason}` : "Order canceled",
          metadata: reason ? { reason } : undefined,
        })
        .catch((err) => nonCriticalError("order:service", err));
      await this.events?.emit("order.canceled", { orderId, reason });
    }

    return updated;
  }

  addEvent(orderId: string, input: AddOrderEventInput): Promise<OrderEventDTO> {
    return this.repo.addEvent(orderId, input);
  }

  listEvents(orderId: string): Promise<OrderEventDTO[]> {
    return this.repo.listEvents(orderId);
  }

  listCustomerEvents(
    customerId: string,
    pagination: { limit?: number; offset?: number },
  ): Promise<{ events: OrderEventDTO[]; count: number; limit: number; offset: number }> {
    return this.repo.listCustomerEvents(customerId, pagination);
  }

  async addNote(orderId: string, message: string, actor?: string | null): Promise<OrderEventDTO> {
    const order = await this.repo.findById(orderId);

    if (!order) {
      throw new NotFoundError(`Order "${orderId}" not found.`);
    }

    const event = await this.repo.addEvent(orderId, {
      type: "order.note",
      actor: actor ?? null,
      message,
    });
    await this.events?.emit("order.note_added", {
      orderId,
      eventId: event.id,
      actor: actor ?? null,
    });

    return event;
  }

  hardDelete(id: string): Promise<boolean> {
    return this.repo.hardDelete(id);
  }
}
