import { respond } from "@zay/module-sdk";
import type { ProviderRegistryLike } from "@zay/types";
import { Hono } from "hono";
import { projectFields } from "#http/cache";
import { NotFoundError, parsePagination } from "#http/utils";
import type { ZayHonoEnv } from "#rbac/middleware";
import { hydrateProducts, type ProductRouteDeps } from "./hydrator.js";

function resolveEffectiveSalesChannels(
  scopedChannels: string[] | null | undefined,
  salesChannelId: string | undefined,
): { empty: true } | { empty: false; channelIds: string[] | null } {
  if (scopedChannels && scopedChannels.length > 0) {
    if (!salesChannelId) {
      return { empty: false, channelIds: scopedChannels };
    }

    if (!scopedChannels.includes(salesChannelId)) {
      return { empty: true };
    }

    return { empty: false, channelIds: [salesChannelId] };
  }

  return { empty: false, channelIds: salesChannelId ? [salesChannelId] : null };
}

export function createProductStoreRouter(deps: ProductRouteDeps): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  async function resolveCurrencyCode(
    regionId?: string,
    currencyCodeParam?: string,
  ): Promise<string | undefined> {
    if (currencyCodeParam) {
      return currencyCodeParam.toLowerCase();
    }

    if (regionId) {
      const region = await deps.regionService.retrieve(regionId);

      if (region) {
        return region.currencyCode.toLowerCase();
      }
    }

    return undefined;
  }

  router.get("/", async (c) => {
    const salesChannelId = c.req.query("sales_channel_id");
    const collectionId = c.req.query("collection_id")?.trim() || undefined;
    const regionId = c.req.query("region_id");
    const quantity = Number(c.req.query("quantity") ?? "1") || 1;
    const pagination = parsePagination(c);
    const currencyCode = await resolveCurrencyCode(regionId, c.req.query("currency_code"));

    let productIdsFilter: string[] | undefined;
    const scopedChannels = c.get("scopedSalesChannelIds");
    const channelScope = resolveEffectiveSalesChannels(scopedChannels, salesChannelId);

    if (channelScope.empty) {
      return respond.ok(c, {
        products: [],
        count: 0,
        limit: pagination.limit,
        offset: pagination.offset,
      });
    }

    if (channelScope.channelIds) {
      const { map } = await deps.linkRegistry.findLinkedIds(
        "sales_channel",
        "product",
        channelScope.channelIds,
      );
      productIdsFilter = Array.from(
        new Set(channelScope.channelIds.flatMap((cid) => map.get(cid) ?? [])),
      );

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
      status: "published",
      collectionId,
      ids: productIdsFilter,
      q: pagination.q,
      limit: pagination.limit,
      offset: pagination.offset,
    });
    const hydrated = await hydrateProducts(page.items, deps, {
      currencyCode,
      quantity,
      regionId: regionId ?? null,
      salesChannelId: scopedChannels?.[0] ?? null,
    });

    const fields = c.req.query("fields");

    return respond.ok(c, {
      products: fields ? projectFields(hydrated, fields) : hydrated,
      count: page.count,
      limit: pagination.limit,
      offset: pagination.offset,
    });
  });

  router.get("/:id", async (c) => {
    const regionId = c.req.query("region_id");
    const quantity = Number(c.req.query("quantity") ?? "1") || 1;
    const currencyCode = await resolveCurrencyCode(regionId, c.req.query("currency_code"));

    const product = await deps.productService.retrieve(c.req.param("id"));

    if (product?.status !== "published") {
      throw new NotFoundError("Product not found");
    }

    const scopedChannels = c.get("scopedSalesChannelIds");

    if (scopedChannels && scopedChannels.length > 0) {
      const { map } = await deps.linkRegistry.findLinkedIds(
        "sales_channel",
        "product",
        scopedChannels,
      );
      const allowedProductIds = new Set(scopedChannels.flatMap((cid) => map.get(cid) ?? []));

      if (!allowedProductIds.has(product.id)) {
        throw new NotFoundError("Product not found");
      }
    }

    const [hydrated] = await hydrateProducts([product], deps, {
      currencyCode,
      quantity,
      regionId: regionId ?? null,
      salesChannelId: scopedChannels?.[0] ?? null,
    });

    return respond.ok(c, { product: hydrated });
  });

  return router;
}

export function createSearchStoreRouter(providers: ProviderRegistryLike): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", async (c) => {
    const q = c.req.query("q")?.trim() ?? "";
    const categoryId = c.req.query("category_id")?.trim() || undefined;
    const collectionId = c.req.query("collection_id")?.trim() || undefined;
    const { limit, offset } = parsePagination(c);

    const searchProvider = providers.get("search");
    const scopedChannelIds = c.get("scopedSalesChannelIds");
    const filters: Record<string, unknown> = {
      status: "published",
    };

    if (collectionId) {
      filters.collectionId = collectionId;
    }

    if (categoryId) {
      filters.categoryIds = categoryId;
    }

    if (scopedChannelIds && scopedChannelIds.length > 0) {
      filters.salesChannelIds = scopedChannelIds;
    }

    const result = await searchProvider.search("products", {
      q,
      filters,
      limit,
      offset,
    });

    return respond.ok(c, {
      provider: searchProvider.id,
      ...result,
    });
  });

  return router;
}
