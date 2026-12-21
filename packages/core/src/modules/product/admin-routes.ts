import {
  productSalesChannelLink,
  variantInventoryItemLink,
  variantPriceSetLink,
} from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import { type ProductStatus, replaceVariantPricesSchema } from "@zay/types";
import { Hono } from "hono";
import { projectFields } from "#http/cache";
import { parseDateRangeQuery, parseJsonBody, parsePagination, ZayHttpError } from "#http/utils";
import { computeFieldDiff } from "#modules/platform/audit-log-service";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import { hydrateProducts, type ProductRouteDeps } from "./hydrator.js";
import {
  createProductBodySchema,
  createVariantBodySchema,
  syncSalesChannelsSchema,
} from "./product-schemas.js";
import type { ProductService } from "./product-service.js";

export function createProductAdminRouter(deps: ProductRouteDeps): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(deps.rbac, "products:read"), async (c) => {
    const currencyCode = c.req.query("currency_code") ?? "usd";
    const salesChannelId = c.req.query("sales_channel_id")?.trim() || undefined;
    const collectionId = c.req.query("collection_id")?.trim() || undefined;
    const createdRange = parseDateRangeQuery(c, "created");
    const updatedRange = parseDateRangeQuery(c, "updated");
    const pagination = parsePagination(c);
    let productIdsFilter: string[] | undefined;

    if (salesChannelId) {
      const { map } = await deps.linkRegistry.findLinkedIds("sales_channel", "product", [
        salesChannelId,
      ]);
      productIdsFilter = Array.from(new Set(map.get(salesChannelId) ?? []));

      if (productIdsFilter.length === 0) {
        return respond.ok(c, {
          products: [],
          count: 0,
          limit: pagination.limit,
          offset: pagination.offset,
        });
      }
    }

    const page = await deps.productService.listPaginated({
      status: pagination.status as ProductStatus | undefined,
      collectionId,
      ids: productIdsFilter,
      createdAfter: createdRange.after,
      createdBefore: createdRange.before,
      updatedAfter: updatedRange.after,
      updatedBefore: updatedRange.before,
      q: pagination.q,
      limit: pagination.limit,
      offset: pagination.offset,
      sort: pagination.sort,
      direction: pagination.direction,
    });
    const hydrated = await hydrateProducts(page.items, deps, { currencyCode });
    const fields = c.req.query("fields");

    return respond.ok(c, {
      products: fields ? projectFields(hydrated, fields) : hydrated,
      count: page.count,
      limit: pagination.limit,
      offset: pagination.offset,
    });
  });

  router.get("/:id", requirePermission(deps.rbac, "products:read"), async (c) => {
    const currencyCode = c.req.query("currency_code") ?? "usd";
    const product = await deps.productService.retrieve(c.req.param("id"));

    if (!product) {
      throw new ZayHttpError(404, "NOT_FOUND", "Product not found");
    }

    const [hydrated] = await hydrateProducts([product], deps, {
      currencyCode,
      includePriceSets: true,
    });

    return respond.ok(c, { product: hydrated });
  });

  router.post("/", requirePermission(deps.rbac, "products:write"), async (c) => {
    const body = await parseJsonBody(c, createProductBodySchema);
    const shouldAutoCreateInventory = body.autoCreateInventory === true;
    const result = await deps.workflows.execute(deps.createProductsWorkflow, body);

    if (shouldAutoCreateInventory && deps.inventoryService) {
      for (const variant of result.output.product.variants) {
        if (variant.manageInventory === false) {
          continue;
        }

        const invItem = await deps.inventoryService.createItem({
          sku: variant.sku ?? null,
          title: `${result.output.product.title} (${variant.title})`,
          requiresShipping: true,
        });
        await deps.linkRegistry.createLink(variantInventoryItemLink, variant.id, invItem.id);
      }
    }

    const [hydrated] = await hydrateProducts([result.output.product], deps, {
      currencyCode: "usd",
      includePriceSets: true,
    });

    return respond.created(c, {
      product: hydrated,
      price_sets: result.output.priceSets,
      workflow_run_id: result.runId,
    });
  });

  router.patch("/:id", requirePermission(deps.rbac, "products:write"), async (c) => {
    const body = await parseJsonBody<Parameters<ProductService["update"]>[1]>(c);
    const product = await deps.productService.update(c.req.param("id"), body);

    if (!product) {
      throw new ZayHttpError(404, "NOT_FOUND", "Product not found");
    }

    const [hydrated] = await hydrateProducts([product], deps, {
      currencyCode: "usd",
      includePriceSets: true,
    });

    return respond.ok(c, { product: hydrated });
  });

  router.post("/:id/sales-channels", requirePermission(deps.rbac, "products:write"), async (c) => {
    const productId = c.req.param("id");
    const product = await deps.productService.retrieve(productId);

    if (!product) {
      throw new ZayHttpError(404, "NOT_FOUND", "Product not found");
    }

    const body = await parseJsonBody(c, syncSalesChannelsSchema);

    for (const scId of body.add) {
      await deps.linkRegistry.createLink(productSalesChannelLink, productId, scId);
    }

    for (const scId of body.remove) {
      await deps.linkRegistry.dismissLink(productSalesChannelLink, productId, scId);
    }

    const [hydrated] = await hydrateProducts([product], deps, {
      currencyCode: "usd",
      includePriceSets: true,
    });

    return respond.ok(c, { product: hydrated });
  });

  // Variant CRUD & Price Set updates
  router.post("/:id/variants", requirePermission(deps.rbac, "products:write"), async (c) => {
    const productId = c.req.param("id");
    const body = await parseJsonBody(c, createVariantBodySchema);
    const variant = await deps.productService.addVariant(productId, body);
    const initialPrices = body.prices ?? [];
    const priceSet = await deps.pricingService.createPriceSet(initialPrices);
    await deps.linkRegistry.createLink(variantPriceSetLink, variant.id, priceSet.id);

    if (
      body.autoCreateInventory === true &&
      deps.inventoryService &&
      variant.manageInventory !== false
    ) {
      const product = await deps.productService.retrieve(productId);
      const invItem = await deps.inventoryService.createItem({
        sku: variant.sku ?? null,
        title: product ? `${product.title} (${variant.title})` : variant.title,
        requiresShipping: true,
      });
      await deps.linkRegistry.createLink(variantInventoryItemLink, variant.id, invItem.id);
    }

    return respond.created(c, { variant, price_set: priceSet });
  });

  router.patch(
    "/:id/variants/:variantId",
    requirePermission(deps.rbac, "products:write"),
    async (c) => {
      const body = await parseJsonBody<Parameters<ProductService["updateVariant"]>[2]>(c);
      const variant = await deps.productService.updateVariant(
        c.req.param("id"),
        c.req.param("variantId"),
        body,
      );

      if (!variant) {
        throw new ZayHttpError(404, "NOT_FOUND", "Variant not found");
      }

      return respond.ok(c, { variant });
    },
  );

  router.put(
    "/:id/variants/:variantId/prices",
    requirePermission(deps.rbac, "products:write"),
    async (c) => {
      const productId = c.req.param("id");
      const variantId = c.req.param("variantId");
      const { prices } = await parseJsonBody(c, replaceVariantPricesSchema);
      const { map } = await deps.linkRegistry.findLinkedIds("product_variant", "price_set", [
        variantId,
      ]);
      const priceSetId = map.get(variantId)?.[0];

      const summarizePrices = (
        list: Array<{ currencyCode: string; amount: number; minQuantity?: number | null }>,
      ) =>
        list.map((p) => ({
          currencyCode: p.currencyCode,
          amount: p.amount,
          ...(p.minQuantity ? { minQuantity: p.minQuantity } : {}),
        }));

      if (!priceSetId) {
        const created = await deps.pricingService.createPriceSet(prices);
        await deps.linkRegistry.createLink(variantPriceSetLink, variantId, created.id);

        if (deps.auditLogService) {
          const product = await deps.productService.retrieve(productId);
          const variant = product?.variants.find((v) => v.id === variantId);
          await deps.auditLogService.recordFromContext(c, {
            action: "variant.prices_updated",
            resourceType: "product",
            resourceId: productId,
            resourceLabel: product?.title ?? productId,
            diff: computeFieldDiff(
              { prices: [] },
              { prices: summarizePrices(created.prices) },
              {
                metadata: {
                  variantId,
                  variantTitle: variant?.title ?? null,
                  variantSku: variant?.sku ?? null,
                },
              },
            ),
          });
        }

        return respond.ok(c, { price_set: created });
      }

      const beforeSet = deps.auditLogService
        ? (await deps.pricingService.findPriceSetsByIds([priceSetId]))[0]
        : null;
      const updated = await deps.pricingService.replacePriceSetPrices(priceSetId, prices);

      if (deps.auditLogService && updated) {
        const diff = computeFieldDiff(
          { prices: summarizePrices(beforeSet?.prices ?? []) },
          { prices: summarizePrices(updated.prices) },
        );

        if (Object.keys(diff.changes).length > 0) {
          const product = await deps.productService.retrieve(productId);
          const variant = product?.variants.find((v) => v.id === variantId);
          diff.metadata = {
            variantId,
            variantTitle: variant?.title ?? null,
            variantSku: variant?.sku ?? null,
          };
          await deps.auditLogService.recordFromContext(c, {
            action: "variant.prices_updated",
            resourceType: "product",
            resourceId: productId,
            resourceLabel: product?.title ?? productId,
            diff,
          });
        }
      }

      return respond.ok(c, { price_set: updated });
    },
  );

  router.delete(
    "/:id/variants/:variantId",
    requirePermission(deps.rbac, "products:write"),
    async (c) => {
      const deleted = await deps.productService.deleteVariant(
        c.req.param("id"),
        c.req.param("variantId"),
      );

      if (!deleted) {
        throw new ZayHttpError(404, "NOT_FOUND", "Variant not found");
      }

      return respond.ok(c, { id: c.req.param("variantId"), deleted: true });
    },
  );

  router.delete("/:id", requirePermission(deps.rbac, "products:write"), async (c) => {
    const deleted = await deps.productService.delete(c.req.param("id"));

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Product not found");
    }

    return respond.ok(c, { id: c.req.param("id"), deleted: true });
  });

  return router;
}
