import { orderFulfillmentLink } from "@zay/db/internal";
import type {
  CreateOrderClaimInput,
  FulfillmentDTO,
  OrderClaimDTO,
  OrderDTO,
  OrderExchangeAdditionalItemDTO,
} from "@zay/types";
import { logNonCriticalError } from "#kernel/logger";
import { createStep, createWorkflow, stepResponse } from "#workflow/builders";
import {
  buildAtomicAllocationRequests,
  resolvePrioritizedLocationIds,
} from "../modules/inventory/allocator.js";
import { createAllocateAndReserveStep } from "../modules/inventory/inventory-service.js";
import {
  type ExchangeClaimWorkflowDeps,
  resolveAdditionalItems,
  resolveRefundTargetPaymentId,
} from "./exchange-claim-shared.js";

/**
 * Saga Workflow (`createOrderClaim`):
 * Handles damage / missing-item / wrong-item claims via refund settlement
 * or zero-cost replacement shipment without restocking damaged inventory.
 */
export function buildCreateOrderClaimWorkflow(deps: ExchangeClaimWorkflowDeps) {
  const reserveStep = createAllocateAndReserveStep(deps.inventoryService);

  const replacementFulfillmentStep = createStep(
    "claim-replacement-fulfillment-step",
    async (input: {
      order: OrderDTO;
      items: OrderExchangeAdditionalItemDTO[];
      locationId: string | null;
      providerId: string;
    }) => {
      const fulfillment = await deps.fulfillmentService.createShipment({
        orderId: input.order.id,
        providerId: input.providerId,
        locationId: input.locationId,
        items: input.items.map((i, idx) => ({
          orderItemId: `clm_item_${idx}_${i.variantId}`,
          variantId: i.variantId,
          sku: i.sku ?? null,
          title: i.title,
          quantity: i.quantity,
        })),
        shippingAddress: input.order.shippingAddress,
      });
      await deps.linkRegistry.createLink(orderFulfillmentLink, input.order.id, fulfillment.id);

      return stepResponse(fulfillment, {
        orderId: input.order.id,
        fulfillmentId: fulfillment.id,
      });
    },
    async (comp) => {
      await deps.linkRegistry
        .dismissLink(orderFulfillmentLink, comp.orderId, comp.fulfillmentId)
        .catch((err) => logNonCriticalError("workflow:exchange-claim", err));
      await deps.fulfillmentService.cancelFulfillment(comp.fulfillmentId, comp.orderId);
    },
  );

  const persistClaimStep = createStep(
    "claim-persist-step",
    async (input: {
      orderId: string;
      type: CreateOrderClaimInput["type"];
      status: OrderClaimDTO["status"];
      claimItems: Array<{
        orderItemId: string;
        quantity: number;
        reason: CreateOrderClaimInput["claimItems"][number]["reason"];
        note: string | null;
        images: string[];
      }>;
      additionalItems: OrderExchangeAdditionalItemDTO[];
      refundAmount: number;
      refundId: string | null;
      fulfillmentId: string | null;
      note: string | null;
      reservationIds: string[];
    }) => {
      const claim = await deps.orderLifecycleRepo.createClaim({
        orderId: input.orderId,
        type: input.type,
        status: input.status,
        claimItems: input.claimItems,
        additionalItems: input.additionalItems,
        refundAmount: input.refundAmount,
        refundId: input.refundId,
        fulfillmentId: input.fulfillmentId,
        note: input.note,
        metadata: { reservationIds: input.reservationIds },
      });

      return stepResponse(claim, { claimId: claim.id });
    },
    async (comp) => {
      await deps.orderLifecycleRepo.updateClaim(comp.claimId, { status: "canceled" });
    },
  );

  const refundClaimStep = createStep(
    "claim-refund-step",
    async (input: {
      orderId: string;
      claimId: string;
      refundAmount: number;
      paymentId?: string;
      reason: string;
    }) => {
      const targetPaymentId = await resolveRefundTargetPaymentId(
        input.orderId,
        deps.linkRegistry,
        deps.paymentService,
        input.paymentId,
      );

      if (!targetPaymentId) {
        return stepResponse<{ refundId: string | null; claim: OrderClaimDTO | null }>({
          refundId: null,
          claim: null,
        });
      }

      const refunded = await deps.paymentService.refundPayment(
        targetPaymentId,
        input.refundAmount,
        input.reason,
      );

      await deps.orderService
        .updateStatuses(input.orderId, { paymentStatus: refunded.collection.status })
        .catch((err) => logNonCriticalError("workflow:claim:payment-status", err));

      const updated = await deps.orderLifecycleRepo.updateClaim(input.claimId, {
        status: "resolved",
        refundId: refunded.refund.id,
      });

      return stepResponse({
        refundId: refunded.refund.id,
        claim: updated,
      });
    },
  );

  return createWorkflow(
    "createOrderClaim",
    async (
      input: CreateOrderClaimInput & { orderId: string; actor?: string | null },
      helper,
    ): Promise<OrderClaimDTO> => {
      const order = await deps.orderService.retrieve(input.orderId);

      if (!order) {
        throw new Error(`Order "${input.orderId}" not found`);
      }

      if (order.status === "canceled" || order.status === "archived") {
        throw new Error(`Cannot create claim for ${order.status} order "${order.id}"`);
      }

      const existingClaims = await deps.orderLifecycleRepo.listClaims(order.id);
      const alreadyClaimedByItem = new Map<string, number>();

      for (const claim of existingClaims) {
        if (claim.status === "canceled") {
          continue;
        }

        for (const ci of claim.claimItems) {
          alreadyClaimedByItem.set(
            ci.orderItemId,
            (alreadyClaimedByItem.get(ci.orderItemId) ?? 0) + ci.quantity,
          );
        }
      }

      let computedValue = 0;
      const fallbackReplacementInputs: Array<{
        variantId: string;
        productId: string;
        title: string;
        variantTitle: string | null;
        sku: string | null;
        unitPrice: number;
        quantity: number;
      }> = [];

      for (const ci of input.claimItems) {
        const line = order.items.find((i) => i.id === ci.orderItemId);

        if (!line) {
          throw new Error(`Order item "${ci.orderItemId}" not found`);
        }

        const previouslyClaimed = alreadyClaimedByItem.get(ci.orderItemId) ?? 0;

        if (previouslyClaimed + ci.quantity > line.quantity) {
          throw new Error(
            `Claim quantity ${ci.quantity} exceeds remaining claimable quantity ${line.quantity - previouslyClaimed} for "${line.title}"`,
          );
        }

        alreadyClaimedByItem.set(ci.orderItemId, previouslyClaimed + ci.quantity);

        computedValue += line.unitPrice * ci.quantity;
        fallbackReplacementInputs.push({
          variantId: line.variantId,
          productId: line.productId,
          title: line.title,
          variantTitle: line.variantTitle,
          sku: line.sku,
          unitPrice: line.unitPrice,
          quantity: ci.quantity,
        });
      }

      let refundAmount = 0;
      let replacementItems: OrderExchangeAdditionalItemDTO[] = [];
      let fulfillment: FulfillmentDTO | null = null;
      let reservationIds: string[] = [];

      if (input.type === "refund") {
        if (input.refundAmount !== undefined && input.refundAmount < 0) {
          throw new Error("Claim refund amount cannot be negative");
        }

        refundAmount =
          input.refundAmount !== undefined
            ? Math.min(input.refundAmount, order.total)
            : Math.min(computedValue, order.total);
      } else {
        replacementItems =
          input.additionalItems && input.additionalItems.length > 0
            ? await resolveAdditionalItems(input.additionalItems, order, deps)
            : fallbackReplacementInputs.map((i) => ({ ...i, locationId: null }));

        const orderedLocations = await resolvePrioritizedLocationIds({
          salesChannelId: order.salesChannelId,
          linkRegistry: deps.linkRegistry,
          stockLocationService: deps.stockLocationService,
        });
        const reservationRequests = await buildAtomicAllocationRequests({
          items: replacementItems.map((item, idx) => ({
            variantId: item.variantId,
            quantity: item.quantity,
            lineItemId: `clm_item_${idx}_${item.variantId}`,
            locationId: item.locationId,
          })),
          orderedLocationIds: orderedLocations,
          linkRegistry: deps.linkRegistry,
          productService: deps.productService,
          explicitLocationId: input.locationId,
          description: `Claim replacement for Order ${order.id}`,
        });

        const reservations =
          reservationRequests.length > 0
            ? await helper.runStep(reserveStep, reservationRequests)
            : [];
        reservationIds = reservations.map((r) => r.id);

        if (input.autoFulfillReplacement ?? true) {
          fulfillment = await helper.runStep(replacementFulfillmentStep, {
            order,
            items: replacementItems,
            locationId:
              input.locationId ?? reservations[0]?.locationId ?? orderedLocations[0] ?? null,
            providerId: input.fulfillmentProviderId ?? "flat-rate",
          });
        }
      }

      const initialStatus = input.type === "replace" && fulfillment !== null ? "resolved" : "open";

      let claim = await helper.runStep(persistClaimStep, {
        orderId: order.id,
        type: input.type,
        status: initialStatus,
        claimItems: input.claimItems.map((ci) => ({
          orderItemId: ci.orderItemId,
          quantity: ci.quantity,
          reason: ci.reason,
          note: ci.note ?? null,
          images: ci.images ?? [],
        })),
        additionalItems: replacementItems,
        refundAmount,
        refundId: null,
        fulfillmentId: fulfillment?.id ?? null,
        note: input.note ?? null,
        reservationIds,
      });

      if (input.type === "refund" && refundAmount > 0) {
        const refundResult = await helper.runStep(refundClaimStep, {
          orderId: order.id,
          claimId: claim.id,
          refundAmount,
          paymentId: input.paymentId,
          reason: input.note ?? `Order claim (${input.claimItems[0]?.reason ?? "refund"})`,
        });

        if (refundResult.claim) {
          claim = refundResult.claim;
        } else if (refundResult.refundId) {
          claim = { ...claim, status: "resolved", refundId: refundResult.refundId };
        }
      }

      await deps.orderService
        .addEvent(order.id, {
          type: "order.claim_created",
          actor: input.actor ?? null,
          message: `Claim ${claim.id} (${input.type}) created`,
          metadata: {
            claimId: claim.id,
            type: input.type,
            refundAmount,
            fulfillmentId: fulfillment?.id ?? null,
          },
        })
        .catch((err) => logNonCriticalError("workflow:exchange-claim", err));

      await deps.events
        .emit("order.claim_created", {
          orderId: order.id,
          claimId: claim.id,
          type: input.type,
          refundAmount,
        })
        .catch((err) => logNonCriticalError("workflow:claim:emit", err));

      return claim;
    },
    [reserveStep, replacementFulfillmentStep, persistClaimStep, refundClaimStep],
  );
}
