import { InsufficientInventoryError, PersistenceError } from "@zay/db";
import { respond } from "@zay/module-sdk";
import {
  type CartDTO,
  type ProviderRegistryLike,
  type WorkflowDefinition,
  WorkflowExecutionError,
  ZAY_ERROR_CODES,
} from "@zay/types";
import { type Context, Hono } from "hono";
import { ZodError } from "zod";
import { parseJsonBody, ZayHttpError } from "#http/utils";
import type { ZayHonoEnv } from "#rbac/middleware";
import type { WorkflowEngine } from "#workflow/engine";
import type { CompleteCartInput, CompleteCartResult } from "#workflows/types";
import type { ShippingService } from "../fulfillment/shipping-service.js";
import { createGuestOrderToken } from "../order/order-token.js";
import type { RegionService } from "../region/region-service.js";
import { completeCartSchema } from "./cart-schemas.js";
import type { CartService } from "./cart-service.js";

export interface CartStoreRouteDeps {
  cartService: CartService;
  workflows: WorkflowEngine;
  completeCartWorkflow: WorkflowDefinition<CompleteCartInput, CompleteCartResult>;
  /** Secret used to sign guest order confirmation tokens returned on cart completion. */
  orderTokenSecret?: string;
}

/**
 * Enforces publishable-key sales-channel isolation and customer ownership
 * on storefront cart endpoints. Returns `404` on mismatch to avoid leaking cart existence.
 */
export function assertStoreCartAccess(c: Context<ZayHonoEnv>, cart: CartDTO): void {
  const scopedChannelIds = c.get("scopedSalesChannelIds");

  if (scopedChannelIds && cart.salesChannelId && !scopedChannelIds.includes(cart.salesChannelId)) {
    throw new ZayHttpError(404, "NOT_FOUND", "Cart not found");
  }

  if (cart.customerId) {
    const authUser = c.get("authUser");

    if (!authUser) {
      throw new ZayHttpError(404, "NOT_FOUND", "Cart not found");
    }

    const matchesId = cart.customerId === authUser.id;
    const matchesEmail =
      authUser.emailVerified !== false &&
      Boolean(cart.email && authUser.email) &&
      cart.email?.toLowerCase() === authUser.email.toLowerCase();

    if (!matchesId && !matchesEmail) {
      throw new ZayHttpError(404, "NOT_FOUND", "Cart not found");
    }
  }
}

function handleCartMutationError(err: unknown): never {
  if (err instanceof ZayHttpError || err instanceof PersistenceError || err instanceof ZodError) {
    throw err;
  }

  throw new ZayHttpError(400, "BAD_REQUEST", err instanceof Error ? err.message : String(err));
}

export function createCartStoreRouter(deps: CartStoreRouteDeps): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  async function requireAccessibleCart(c: Context<ZayHonoEnv>, cartId: string): Promise<CartDTO> {
    const cart = await deps.cartService.retrieve(cartId);

    if (!cart) {
      throw new ZayHttpError(404, "NOT_FOUND", "Cart not found");
    }

    assertStoreCartAccess(c, cart);
    return cart;
  }

  router.post("/", async (c) => {
    const body = await parseJsonBody<Parameters<CartService["create"]>[0]>(c);
    const scopedChannelIds = c.get("scopedSalesChannelIds");
    const authUser = c.get("authUser");
    const { customerId: _ignoredCustomerId, salesChannelId, ...safeBody } = body;

    let resolvedSalesChannelId = salesChannelId;

    if (scopedChannelIds) {
      if (salesChannelId && !scopedChannelIds.includes(salesChannelId)) {
        throw new ZayHttpError(
          403,
          ZAY_ERROR_CODES.FORBIDDEN,
          "Sales channel is not allowed for this publishable API key",
        );
      }

      if (!resolvedSalesChannelId && scopedChannelIds[0]) {
        resolvedSalesChannelId = scopedChannelIds[0];
      }
    }

    try {
      const cart = await deps.cartService.create({
        ...safeBody,
        salesChannelId: resolvedSalesChannelId,
        ...(authUser?.id ? { customerId: authUser.id } : {}),
        ...(authUser?.email && !safeBody.email ? { email: authUser.email } : {}),
      });
      return respond.created(c, { cart });
    } catch (err) {
      handleCartMutationError(err);
    }
  });

  router.get("/:id", async (c) => {
    const cart = await requireAccessibleCart(c, c.req.param("id"));
    return respond.ok(c, { cart });
  });

  router.patch("/:id", async (c) => {
    const cartId = c.req.param("id");
    await requireAccessibleCart(c, cartId);
    const body = await parseJsonBody<Parameters<CartService["update"]>[1]>(c);
    const { customerId: _ignoredCustomerId, ...safeBody } = body;
    const cart = await deps.cartService.update(cartId, safeBody);

    if (!cart) {
      throw new ZayHttpError(404, "NOT_FOUND", "Cart not found");
    }

    return respond.ok(c, { cart });
  });

  router.post("/:id/line-items", async (c) => {
    const cartId = c.req.param("id");
    await requireAccessibleCart(c, cartId);
    const body = await parseJsonBody<Parameters<CartService["addLineItem"]>[1]>(c);

    try {
      const cart = await deps.cartService.addLineItem(cartId, body);
      return respond.created(c, { cart });
    } catch (err) {
      handleCartMutationError(err);
    }
  });

  router.patch("/:id/line-items/:lineId", async (c) => {
    const cartId = c.req.param("id");
    await requireAccessibleCart(c, cartId);
    const body = await parseJsonBody<Parameters<CartService["updateLineItem"]>[2]>(c);
    const cart = await deps.cartService.updateLineItem(cartId, c.req.param("lineId"), body);

    if (!cart) {
      throw new ZayHttpError(404, "NOT_FOUND", "Line item not found");
    }

    return respond.ok(c, { cart });
  });

  router.delete("/:id/line-items/:lineId", async (c) => {
    const cartId = c.req.param("id");
    await requireAccessibleCart(c, cartId);
    const cart = await deps.cartService.deleteLineItem(cartId, c.req.param("lineId"));

    if (!cart) {
      throw new ZayHttpError(404, "NOT_FOUND", "Line item not found");
    }

    return respond.ok(c, { cart });
  });

  router.post("/:id/shipping-methods", async (c) => {
    const cartId = c.req.param("id");
    await requireAccessibleCart(c, cartId);
    const body = await parseJsonBody<Parameters<CartService["addShippingMethod"]>[1]>(
      c,
      undefined,
      { allowEmpty: true },
    );

    try {
      const cart = await deps.cartService.addShippingMethod(cartId, body);
      return respond.created(c, { cart });
    } catch (err) {
      handleCartMutationError(err);
    }
  });

  router.post("/:id/promotions", async (c) => {
    const cartId = c.req.param("id");
    await requireAccessibleCart(c, cartId);
    const body = await parseJsonBody<Parameters<CartService["applyPromoCode"]>[1]>(c);

    try {
      const cart = await deps.cartService.applyPromoCode(cartId, body);
      return respond.ok(c, { cart });
    } catch (err) {
      handleCartMutationError(err);
    }
  });

  router.delete("/:id/promotions/:code", async (c) => {
    const cartId = c.req.param("id");
    await requireAccessibleCart(c, cartId);
    const cart = await deps.cartService.removePromoCode(cartId, c.req.param("code"));

    if (!cart) {
      throw new ZayHttpError(404, "NOT_FOUND", "Cart not found");
    }

    return respond.ok(c, { cart });
  });

  router.post("/:id/complete", async (c) => {
    const cartId = c.req.param("id");
    await requireAccessibleCart(c, cartId);

    try {
      const body = await parseJsonBody(c, completeCartSchema, {
        allowEmpty: true,
      });
      const result = await deps.workflows.execute(deps.completeCartWorkflow, {
        cartId,
        paymentProviderId: body.paymentProviderId,
      });
      const guestToken =
        deps.orderTokenSecret && !result.output.order.customerId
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

        const causeMessage =
          err.causeError instanceof Error && err.causeError.message.trim().length > 0
            ? err.causeError.message
            : err.message;

        return respond.error(c, {
          status: 400,
          code: "CHECKOUT_FAILED",
          message: causeMessage,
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

async function resolveShippingOptionContext(
  regionService: RegionService,
  params: { regionId?: string; countryParam?: string; currencyParam?: string },
): Promise<{
  currencyCode: string;
  countryCode?: string;
  allowedFulfillmentProviders: string[] | null;
}> {
  let currencyCode = params.currencyParam ?? "usd";
  let countryCode = params.countryParam;
  let allowedFulfillmentProviders: string[] | null = null;

  if (!params.regionId) {
    return { currencyCode, countryCode, allowedFulfillmentProviders };
  }

  const region = await regionService.retrieve(params.regionId);

  if (!region) {
    throw new ZayHttpError(404, "NOT_FOUND", "Region not found");
  }

  currencyCode = region.currencyCode.toLowerCase();

  if (region.fulfillmentProviderIds.length > 0) {
    allowedFulfillmentProviders = region.fulfillmentProviderIds;
  }

  if (!countryCode && region.countries[0]?.iso2) {
    countryCode = region.countries[0].iso2.toLowerCase();
  }

  return { currencyCode, countryCode, allowedFulfillmentProviders };
}

export function createShippingOptionsStoreRouter(
  regionService: RegionService,
  providers: ProviderRegistryLike,
  shippingService?: ShippingService,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", async (c) => {
    const subtotalParam = c.req.query("subtotal");
    const subtotal = subtotalParam !== undefined ? Number(subtotalParam) : undefined;
    const { currencyCode, countryCode, allowedFulfillmentProviders } =
      await resolveShippingOptionContext(regionService, {
        regionId: c.req.query("region_id")?.trim(),
        countryParam: c.req.query("country_code")?.trim().toLowerCase(),
        currencyParam: c.req.query("currency_code")?.trim().toLowerCase(),
      });

    if (shippingService) {
      const configured = await shippingService.listShippingOptions({
        currencyCode,
        countryCode,
        subtotal: Number.isFinite(subtotal) ? subtotal : undefined,
        isReturn: false,
      });
      const eligible = allowedFulfillmentProviders
        ? configured.filter((opt) => allowedFulfillmentProviders.includes(opt.providerId))
        : configured;

      if (eligible.length > 0) {
        const shipping_options = eligible.map((opt) => ({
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

    const allProviderIds = providers.list().fulfillment;
    const providerIds = allowedFulfillmentProviders
      ? allProviderIds.filter((id) => allowedFulfillmentProviders.includes(id))
      : allProviderIds;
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
