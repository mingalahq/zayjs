import { InsufficientInventoryError } from "@zay/db";
import { cartPaymentCollectionLink, type LinkRegistry } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import {
  createPaymentSessionSchema,
  type ProviderRegistryLike,
  type WorkflowDefinition,
  WorkflowExecutionError,
} from "@zay/types";
import { Hono } from "hono";
import { z } from "zod";
import { parseJsonBody, ZayHttpError } from "#http/utils";
import type { ZayHonoEnv } from "#rbac/middleware";
import type { WorkflowEngine } from "#workflow/engine";
import type { CompleteCartInput, CompleteCartResult } from "#workflows/types";
import type { ShippingService } from "../fulfillment/shipping-service.js";
import { createGuestOrderToken } from "../order/order-token.js";
import type { PaymentService } from "../payment/service.js";
import type { RegionService } from "../region/service.js";
import type { CartService } from "./service.js";

export interface CartStoreRouteDeps {
  cartService: CartService;
  paymentService?: PaymentService;
  linkRegistry?: LinkRegistry;
  workflows: WorkflowEngine;
  completeCartWorkflow: WorkflowDefinition<CompleteCartInput, CompleteCartResult>;
  /** Secret used to sign guest order confirmation tokens returned on cart completion. */
  orderTokenSecret?: string;
}

const completeCartSchema = z.object({
  paymentProviderId: z.string().trim().min(1).optional(),
});

export function createCartStoreRouter(deps: CartStoreRouteDeps): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.post("/", async (c) => {
    const body = await parseJsonBody<Parameters<CartService["create"]>[0]>(c);

    try {
      const cart = await deps.cartService.create(body);
      return respond.created(c, { cart });
    } catch (err) {
      if (err instanceof Error && err.name === "ZodError") {
        throw err;
      }

      throw new ZayHttpError(400, "BAD_REQUEST", err instanceof Error ? err.message : String(err));
    }
  });

  router.get("/:id", async (c) => {
    const cart = await deps.cartService.retrieve(c.req.param("id"));

    if (!cart) {
      throw new ZayHttpError(404, "NOT_FOUND", "Cart not found");
    }

    return respond.ok(c, { cart });
  });

  router.patch("/:id", async (c) => {
    const body = await parseJsonBody<Parameters<CartService["update"]>[1]>(c);
    const cart = await deps.cartService.update(c.req.param("id"), body);

    if (!cart) {
      throw new ZayHttpError(404, "NOT_FOUND", "Cart not found");
    }

    return respond.ok(c, { cart });
  });

  router.post("/:id/line-items", async (c) => {
    const body = await parseJsonBody<Parameters<CartService["addLineItem"]>[1]>(c);

    try {
      const cart = await deps.cartService.addLineItem(c.req.param("id"), body);
      return respond.created(c, { cart });
    } catch (err) {
      if (err instanceof Error && err.name === "ZodError") {
        throw err;
      }

      throw new ZayHttpError(400, "BAD_REQUEST", err instanceof Error ? err.message : String(err));
    }
  });

  router.patch("/:id/line-items/:lineId", async (c) => {
    const body = await parseJsonBody<Parameters<CartService["updateLineItem"]>[2]>(c);
    const cart = await deps.cartService.updateLineItem(
      c.req.param("id"),
      c.req.param("lineId"),
      body,
    );

    if (!cart) {
      throw new ZayHttpError(404, "NOT_FOUND", "Line item not found");
    }

    return respond.ok(c, { cart });
  });

  router.delete("/:id/line-items/:lineId", async (c) => {
    const cart = await deps.cartService.deleteLineItem(c.req.param("id"), c.req.param("lineId"));

    if (!cart) {
      throw new ZayHttpError(404, "NOT_FOUND", "Line item not found");
    }

    return respond.ok(c, { cart });
  });

  router.post("/:id/shipping-methods", async (c) => {
    const body = await parseJsonBody<Parameters<CartService["addShippingMethod"]>[1]>(
      c,
      undefined,
      { allowEmpty: true },
    );

    try {
      const cart = await deps.cartService.addShippingMethod(c.req.param("id"), body);
      return respond.created(c, { cart });
    } catch (err) {
      throw new ZayHttpError(400, "BAD_REQUEST", err instanceof Error ? err.message : String(err));
    }
  });

  router.post("/:id/promotions", async (c) => {
    const body = await parseJsonBody<Parameters<CartService["applyPromoCode"]>[1]>(c);

    try {
      const cart = await deps.cartService.applyPromoCode(c.req.param("id"), body);
      return respond.ok(c, { cart });
    } catch (err) {
      if (err instanceof Error && err.name === "ZodError") {
        throw err;
      }

      throw new ZayHttpError(400, "BAD_REQUEST", err instanceof Error ? err.message : String(err));
    }
  });

  router.delete("/:id/promotions/:code", async (c) => {
    const cart = await deps.cartService.removePromoCode(c.req.param("id"), c.req.param("code"));

    if (!cart) {
      throw new ZayHttpError(404, "NOT_FOUND", "Cart not found");
    }

    return respond.ok(c, { cart });
  });

  router.post("/:id/payment-sessions", async (c) => {
    if (!deps.paymentService || !deps.linkRegistry) {
      throw new ZayHttpError(500, "PAYMENT_UNAVAILABLE", "Payment session service not configured");
    }

    const cartId = c.req.param("id");
    const cart = await deps.cartService.retrieve(cartId);

    if (!cart) {
      throw new ZayHttpError(404, "NOT_FOUND", "Cart not found");
    }

    if (cart.completedAt) {
      throw new ZayHttpError(400, "CART_COMPLETED", "Cart is already completed");
    }

    if (cart.items.length === 0) {
      throw new ZayHttpError(
        400,
        "EMPTY_CART",
        "Add items to the cart before creating a payment session",
      );
    }

    const body = await parseJsonBody(c, createPaymentSessionSchema, {
      allowEmpty: true,
    });

    const { collection, payment } = await deps.paymentService.authorizeCollection({
      amount: cart.total,
      currencyCode: cart.currencyCode,
      referenceId: cart.id,
      providerId: body.providerId,
    });
    await deps.linkRegistry.createLink(cartPaymentCollectionLink, cart.id, collection.id);

    return respond.created(c, {
      payment_collection: collection,
      payment,
      cart,
    });
  });

  router.post("/:id/complete", async (c) => {
    try {
      const body = await parseJsonBody(c, completeCartSchema, {
        allowEmpty: true,
      });
      const result = await deps.workflows.execute(deps.completeCartWorkflow, {
        cartId: c.req.param("id"),
        paymentProviderId: body.paymentProviderId,
      });
      const guestToken = deps.orderTokenSecret
        ? createGuestOrderToken(result.output.order.id, deps.orderTokenSecret)
        : undefined;

      return respond.created(c, {
        type: "order",
        order: result.output.order,
        payment_collection: result.output.paymentCollection,
        reservation_ids: result.output.reservationIds,
        workflow_run_id: result.runId,
        ...(guestToken ? { guest_token: guestToken } : {}),
      });
    } catch (err) {
      if (err instanceof WorkflowExecutionError) {
        if (err.causeError instanceof InsufficientInventoryError) {
          return respond.error(c, {
            status: 409,
            code: "INSUFFICIENT_INVENTORY",
            message: err.causeError.message,
            details: { compensations: err.compensations },
          });
        }

        return respond.error(c, {
          status: 400,
          code: "CHECKOUT_FAILED",
          message: err.message,
          details: {
            failedStep: err.failedStep,
            compensations: err.compensations,
          },
        });
      }

      throw err;
    }
  });

  return router;
}

export function createShippingOptionsStoreRouter(
  regionService: RegionService,
  providers: ProviderRegistryLike,
  shippingService?: ShippingService,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", async (c) => {
    const regionId = c.req.query("region_id")?.trim();
    const countryParam = c.req.query("country_code")?.trim().toLowerCase();
    const subtotalParam = c.req.query("subtotal");
    const subtotal = subtotalParam !== undefined ? Number(subtotalParam) : undefined;

    let currencyCode = c.req.query("currency_code")?.trim().toLowerCase() ?? "usd";
    let countryCode = countryParam;

    if (regionId) {
      const region = await regionService.retrieve(regionId);

      if (!region) {
        throw new ZayHttpError(404, "NOT_FOUND", "Region not found");
      }

      currencyCode = region.currencyCode.toLowerCase();

      if (!countryCode && region.countries[0]?.iso2) {
        countryCode = region.countries[0].iso2.toLowerCase();
      }
    }

    if (shippingService) {
      const configured = await shippingService.listShippingOptions({
        currencyCode,
        countryCode,
        subtotal: Number.isFinite(subtotal) ? subtotal : undefined,
        isReturn: false,
      });

      if (configured.length > 0) {
        const shipping_options = configured.map((opt) => ({
          id: opt.id,
          providerId: opt.providerId,
          name: opt.name,
          amount: opt.amount,
          currencyCode: opt.currencyCode,
          estimatedDays: null,
        }));

        return respond.ok(c, { shipping_options, count: shipping_options.length });
      }
    }

    const providerIds = providers.list().fulfillment;
    const shipping_options = await Promise.all(
      providerIds.map(async (id) => {
        const provider = providers.get("fulfillment", id);
        const quote = await provider.calculateRate({
          destinationCountry: (countryCode ?? "us").toUpperCase(),
          itemCount: 1,
          subtotal: Number.isFinite(subtotal) ? (subtotal as number) : 0,
          currencyCode,
        });

        return {
          id: `so_${id}`,
          providerId: id,
          name: id === "flat-rate" ? "Standard Flat-Rate Shipping" : `${id} Shipping`,
          amount: quote.amount,
          currencyCode: quote.currencyCode,
          estimatedDays: quote.estimatedDays ?? null,
        };
      }),
    );

    return respond.ok(c, { shipping_options, count: shipping_options.length });
  });

  return router;
}
