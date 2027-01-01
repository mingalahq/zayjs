import type { LinkRegistry, OrderLifecycleRepository } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import {
  createOrderClaimSchema,
  createOrderEditSchema,
  createOrderExchangeSchema,
  type EventBusLike,
  type OrderDTO,
  type RbacServiceLike,
  receiveReturnSchema,
  resolveOrderClaimSchema,
  WorkflowExecutionError,
} from "@zay/types";
import { Hono } from "hono";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  parseJsonBody,
  toWorkflowHttpError,
} from "#http/utils";
import { nonCriticalError } from "#kernel/logger";
import type { ZayCoreWorkflows } from "#kernel/types";
import type { FulfillmentService } from "#modules/fulfillment/fulfillment-service";
import type { InventoryService } from "#modules/inventory/inventory-service";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { WorkflowEngine } from "#workflow/engine";
import type { OrderService } from "./order-service.js";

export function createOrderAdvancedRouter(deps: {
  orderLifecycleRepo: OrderLifecycleRepository;
  orderService: OrderService;
  inventoryService: InventoryService;
  fulfillmentService?: FulfillmentService;
  linkRegistry: LinkRegistry;
  events: EventBusLike;
  workflows: WorkflowEngine;
  coreWorkflows: Pick<ZayCoreWorkflows, "createOrderExchange" | "createOrderClaim">;
  rbac: RbacServiceLike;
}): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  function validateReceiveReturnItems(
    targetReturn: { items: Array<{ orderItemId: string; quantity: number }> },
    requestedItems: Array<{ orderItemId: string; quantity: number }>,
    returnId: string,
  ): void {
    const allowedQtyByItem = new Map(
      targetReturn.items.map((item) => [item.orderItemId, item.quantity]),
    );
    const requestedTotals = new Map<string, number>();

    for (const retItem of requestedItems) {
      const maxAllowed = allowedQtyByItem.get(retItem.orderItemId);

      if (maxAllowed === undefined) {
        throw new ValidationError(
          `Order item "${retItem.orderItemId}" is not part of return "${returnId}".`,
        );
      }

      const nextTotal = (requestedTotals.get(retItem.orderItemId) ?? 0) + retItem.quantity;

      if (nextTotal <= 0 || nextTotal > maxAllowed) {
        throw new ValidationError(
          `Received quantity (${nextTotal}) exceeds requested return quantity (${maxAllowed}) for item "${retItem.orderItemId}".`,
        );
      }

      requestedTotals.set(retItem.orderItemId, nextTotal);
    }
  }

  async function restockReturnedOrderItems(
    order: OrderDTO,
    itemsToReceive: Array<{ orderItemId: string; quantity: number }>,
    locationId: string,
  ): Promise<
    Array<{ orderItemId: string; inventoryItemId: string; locationId: string; quantity: number }>
  > {
    const restockedItems: Array<{
      orderItemId: string;
      inventoryItemId: string;
      locationId: string;
      quantity: number;
    }> = [];
    const lineById = new Map(order.items.map((item) => [item.id, item]));
    const variantIds = Array.from(
      new Set(
        itemsToReceive
          .map((retItem) => lineById.get(retItem.orderItemId)?.variantId)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const { map: variantInventoryMap } =
      variantIds.length > 0
        ? await deps.linkRegistry.findLinkedIds("product_variant", "inventory_item", variantIds)
        : { map: new Map<string, string[]>() };

    for (const retItem of itemsToReceive) {
      const line = lineById.get(retItem.orderItemId);

      if (!line) {
        continue;
      }

      const invItemId = variantInventoryMap.get(line.variantId)?.[0];

      if (invItemId) {
        await deps.inventoryService.restockLevel(invItemId, locationId, retItem.quantity);
        restockedItems.push({
          orderItemId: retItem.orderItemId,
          inventoryItemId: invItemId,
          locationId,
          quantity: retItem.quantity,
        });
      }
    }

    return restockedItems;
  }

  function resolveReceivableReturn(
    order: OrderDTO | null,
    returnId: string,
    body: { restock?: boolean; locationId?: string | null },
  ) {
    if (!order) {
      throw new NotFoundError("Order not found");
    }

    const targetReturn = order.returns.find((r) => r.id === returnId);

    if (!targetReturn) {
      throw new NotFoundError("Return not found for this order");
    }

    if (targetReturn.status !== "requested") {
      throw new ConflictError(
        `Return cannot be received because it is already ${targetReturn.status}.`,
      );
    }

    if (body.restock && !body.locationId) {
      throw new BadRequestError(
        "A warehouse locationId is required when restocking returned items.",
      );
    }

    return { order, targetReturn };
  }

  // Receive a return and optionally restock inventory
  router.post(
    "/:id/returns/:returnId/receive",
    requirePermission(deps.rbac, "orders:write"),
    async (c) => {
      const orderId = c.req.param("id");
      const returnId = c.req.param("returnId");
      const body = await parseJsonBody(c, receiveReturnSchema, { allowEmpty: true });
      const { order, targetReturn } = resolveReceivableReturn(
        await deps.orderService.retrieve(orderId),
        returnId,
        body,
      );

      const itemsToReceive = body.items && body.items.length > 0 ? body.items : targetReturn.items;

      if (body.items && body.items.length > 0) {
        validateReceiveReturnItems(targetReturn, body.items, returnId);
      }

      const received = await deps.orderLifecycleRepo.markReturnReceived(returnId, {
        locationId: body.locationId ?? null,
        items: itemsToReceive,
      });

      if (!received) {
        throw new ConflictError("Return has already been received or canceled.", {
          code: "RETURN_ALREADY_PROCESSED",
        });
      }

      const restockedItems =
        body.restock && body.locationId
          ? await restockReturnedOrderItems(order, itemsToReceive, body.locationId)
          : [];

      const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;

      await deps.orderService
        .addEvent(orderId, {
          type: "order.note",
          actor,
          message: body.restock
            ? `Return ${returnId} received & restocked`
            : `Return ${returnId} received`,
          metadata: {
            returnId,
            restocked: body.restock,
            locationId: body.locationId,
            restockedItems,
          },
        })
        .catch((err) => nonCriticalError("order:returns-exchanges-routes", err));

      return respond.ok(c, { return: received, restocked_items: restockedItems });
    },
  );

  // Cancel a pending (requested) return
  router.post(
    "/:id/returns/:returnId/cancel",
    requirePermission(deps.rbac, "orders:write"),
    async (c) => {
      const orderId = c.req.param("id");
      const returnId = c.req.param("returnId");

      const order = await deps.orderService.retrieve(orderId);

      if (!order) {
        throw new NotFoundError("Order not found");
      }

      const targetReturn = order.returns.find((r) => r.id === returnId);

      if (!targetReturn) {
        throw new NotFoundError("Return not found for this order");
      }

      if (targetReturn.status !== "requested") {
        throw new ConflictError(
          `Return cannot be canceled because it is already ${targetReturn.status}.`,
        );
      }

      const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;
      const canceled = await deps.orderService.cancelReturn(orderId, returnId, actor);

      if (!canceled) {
        throw new NotFoundError("Return not found for this order");
      }

      const updatedOrder = await deps.orderService.retrieve(orderId);
      const updatedReturn = updatedOrder?.returns.find((r) => r.id === returnId) ?? {
        ...targetReturn,
        status: "canceled" as const,
      };

      return respond.ok(c, { return: updatedReturn });
    },
  );

  // Order edits / changes
  router.get("/:id/changes", requirePermission(deps.rbac, "orders:read"), async (c) => {
    const changes = await deps.orderLifecycleRepo.listOrderChanges(c.req.param("id"));

    return respond.ok(c, { order_changes: changes, count: changes.length });
  });

  router.post("/:id/edits", requirePermission(deps.rbac, "orders:write"), async (c) => {
    const orderId = c.req.param("id");
    const order = await deps.orderService.retrieve(orderId);

    if (!order) {
      throw new NotFoundError("Order not found");
    }

    if (
      order.status === "canceled" ||
      order.status === "archived" ||
      order.status === "completed"
    ) {
      throw new ConflictError(`Cannot edit ${order.status} order`);
    }

    const body = await parseJsonBody(c, createOrderEditSchema);
    const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;
    const change = await deps.orderLifecycleRepo.applyOrderChange(orderId, body.actions, actor);

    await deps.orderService
      .addEvent(orderId, {
        type: "order.note",
        actor,
        message: `Order edited (${body.actions.length} change${body.actions.length > 1 ? "s" : ""})`,
        metadata: { changeId: change.id, differenceAmount: change.differenceAmount },
      })
      .catch((err) => nonCriticalError("order:returns-exchanges-routes", err));

    const updatedOrder = await deps.orderService.retrieve(orderId);

    return respond.created(c, { order_change: change, order: updatedOrder });
  });

  // Exchanges
  router.get("/:id/exchanges", requirePermission(deps.rbac, "orders:read"), async (c) => {
    const orderId = c.req.param("id");
    const order = await deps.orderService.retrieve(orderId);

    if (!order) {
      throw new NotFoundError("Order not found");
    }

    const exchanges = await deps.orderLifecycleRepo.listExchanges(orderId);

    return respond.ok(c, { exchanges, count: exchanges.length });
  });

  router.post("/:id/exchanges", requirePermission(deps.rbac, "orders:write"), async (c) => {
    const orderId = c.req.param("id");
    const body = await parseJsonBody(c, createOrderExchangeSchema);
    const principal = c.get("principal");
    const actor = principal?.email ?? principal?.id ?? null;
    const canRefund = deps.rbac.hasPermission(principal, "orders:refund");

    try {
      const result = await deps.workflows.execute(deps.coreWorkflows.createOrderExchange, {
        orderId,
        actor,
        canRefund,
        ...body,
      });

      return respond.created(c, { exchange: result.output });
    } catch (err) {
      if (err instanceof WorkflowExecutionError) {
        throw toWorkflowHttpError(err, "EXCHANGE_FAILED");
      }

      throw err;
    }
  });

  router.post(
    "/:id/exchanges/:exchangeId/cancel",
    requirePermission(deps.rbac, "orders:write"),
    async (c) => {
      const orderId = c.req.param("id");
      const exchangeId = c.req.param("exchangeId");
      const existing = await deps.orderLifecycleRepo.findExchangeById(exchangeId);

      if (!existing || existing.orderId !== orderId) {
        throw new NotFoundError("Exchange not found for this order");
      }

      if (existing.status === "canceled") {
        return respond.ok(c, { exchange: existing });
      }

      if (existing.status === "completed") {
        throw new ConflictError("Completed exchanges cannot be canceled.", {
          code: "EXCHANGE_ALREADY_COMPLETED",
        });
      }

      const reservationIds = Array.isArray(existing.metadata?.reservationIds)
        ? existing.metadata.reservationIds.filter((id): id is string => typeof id === "string")
        : [];

      for (const reservationId of reservationIds) {
        await deps.inventoryService
          .deleteReservation(reservationId)
          .catch((err) => nonCriticalError("order:returns-exchanges-routes", err));
      }

      if (existing.fulfillmentId && deps.fulfillmentService) {
        const fulfillment = await deps.fulfillmentService.retrieve(existing.fulfillmentId);

        if (fulfillment && fulfillment.status === "created") {
          await deps.fulfillmentService
            .cancelFulfillment(fulfillment.id, orderId)
            .catch((err) => nonCriticalError("order:returns-exchanges-routes", err));
        }
      }

      const canceled = await deps.orderLifecycleRepo.updateExchange(exchangeId, {
        status: "canceled",
      });
      const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;
      await deps.orderService
        .addEvent(orderId, {
          type: "order.exchange_canceled",
          actor,
          message: `Exchange ${exchangeId} canceled`,
          metadata: { exchangeId },
        })
        .catch((err) => nonCriticalError("order:returns-exchanges-routes", err));
      await deps.events.emit("order.exchange_canceled", { orderId, exchangeId });

      return respond.ok(c, { exchange: canceled });
    },
  );

  // Damage / Missing-Item Claims
  router.get("/:id/claims", requirePermission(deps.rbac, "orders:read"), async (c) => {
    const orderId = c.req.param("id");
    const order = await deps.orderService.retrieve(orderId);

    if (!order) {
      throw new NotFoundError("Order not found");
    }

    const claims = await deps.orderLifecycleRepo.listClaims(orderId);

    return respond.ok(c, { claims, count: claims.length });
  });

  router.post("/:id/claims", requirePermission(deps.rbac, "orders:write"), async (c) => {
    const orderId = c.req.param("id");
    const body = await parseJsonBody(c, createOrderClaimSchema);
    const principal = c.get("principal");

    if (body.type === "refund" && !deps.rbac.hasPermission(principal, "orders:refund")) {
      throw new ForbiddenError('Missing required permission "orders:refund".');
    }

    const actor = principal?.email ?? principal?.id ?? null;

    try {
      const result = await deps.workflows.execute(deps.coreWorkflows.createOrderClaim, {
        orderId,
        actor,
        ...body,
      });

      return respond.created(c, { claim: result.output });
    } catch (err) {
      if (err instanceof WorkflowExecutionError) {
        throw toWorkflowHttpError(err, "CLAIM_FAILED");
      }

      throw err;
    }
  });

  router.post(
    "/:id/claims/:claimId/resolve",
    requirePermission(deps.rbac, "orders:write"),
    async (c) => {
      const orderId = c.req.param("id");
      const claimId = c.req.param("claimId");
      const existing = await deps.orderLifecycleRepo.findClaimById(claimId);

      if (!existing || existing.orderId !== orderId) {
        throw new NotFoundError("Claim not found for this order");
      }

      const body = await parseJsonBody(c, resolveOrderClaimSchema, { allowEmpty: true });
      const resolved = await deps.orderLifecycleRepo.updateClaim(claimId, {
        status: "resolved",
        ...(body.note !== undefined ? { note: body.note } : {}),
      });
      const actor = c.get("principal")?.email ?? c.get("principal")?.id ?? null;
      await deps.orderService
        .addEvent(orderId, {
          type: "order.claim_resolved",
          actor,
          message: `Claim ${claimId} resolved`,
          metadata: { claimId },
        })
        .catch((err) => nonCriticalError("order:returns-exchanges-routes", err));
      await deps.events.emit("order.claim_resolved", { orderId, claimId });

      return respond.ok(c, { claim: resolved });
    },
  );

  return router;
}
