import type { LinkRegistry } from "@zay/db/internal";
import type { ProductDTO, RbacServiceLike, WorkflowDefinition } from "@zay/types";
import type { InventoryService } from "#modules/inventory/inventory-service";
import type { AuditLogService } from "#modules/platform/audit-log-service";
import type { PricingService } from "#modules/pricing/pricing-service";
import type { RegionService } from "#modules/region/region-service";
import type { SalesChannelService } from "#modules/sales-channel/sales-channel-service";
import type { WorkflowEngine } from "#workflow/engine";
import type { CreateProductWorkflowResult } from "#workflows/create-products-workflow";
import type { ProductService } from "./product-service.js";

export interface ProductRouteDeps {
  productService: ProductService;
  pricingService: PricingService;
  inventoryService?: InventoryService;
  regionService: RegionService;
  salesChannelService: SalesChannelService;
  linkRegistry: LinkRegistry;
  workflows: WorkflowEngine;
  createProductsWorkflow: WorkflowDefinition<
    Parameters<ProductService["create"]>[0],
    CreateProductWorkflowResult
  >;
  rbac: RbacServiceLike;
  auditLogService?: AuditLogService;
}

export async function hydrateProducts(
  products: ProductDTO[],
  deps: Pick<ProductRouteDeps, "linkRegistry" | "pricingService" | "salesChannelService">,
  priceOptions?: {
    currencyCode?: string;
    quantity?: number;
    regionId?: string | null;
    salesChannelId?: string | null;
    customerId?: string | null;
    customerGroupIds?: string[];
    includePriceSets?: boolean;
  },
): Promise<ProductDTO[]> {
  if (products.length === 0) {
    return [];
  }

  const productIds = products.map((p) => p.id);
  const variantIds = products.flatMap((p) => p.variants.map((v) => v.id));

  const [{ map: productChannelMap }, { map: variantPriceSetMap }] = await Promise.all([
    deps.linkRegistry.findLinkedIds("product", "sales_channel", productIds),
    deps.linkRegistry.findLinkedIds("product_variant", "price_set", variantIds),
  ]);

  const allChannelIds = Array.from(new Set(Array.from(productChannelMap.values()).flat()));
  const channels =
    allChannelIds.length > 0 ? await deps.salesChannelService.findByIds(allChannelIds) : [];
  const channelById = new Map(channels.map((c) => [c.id, c]));

  const allPriceSetIds = Array.from(new Set(Array.from(variantPriceSetMap.values()).flat()));

  let calculatedByPriceSet = new Map<
    string,
    Awaited<ReturnType<PricingService["calculatePrices"]>> extends Map<string, infer V> ? V : never
  >();

  if (priceOptions?.currencyCode) {
    calculatedByPriceSet = await deps.pricingService.calculatePrices(allPriceSetIds, {
      currencyCode: priceOptions.currencyCode,
      quantity: priceOptions.quantity ?? 1,
      regionId: priceOptions.regionId,
      salesChannelId: priceOptions.salesChannelId,
      customerId: priceOptions.customerId,
      customerGroupIds: priceOptions.customerGroupIds,
    });
  }

  const priceSetsById = new Map<
    string,
    Awaited<ReturnType<PricingService["findPriceSetsByIds"]>>[number]
  >();

  if (priceOptions?.includePriceSets && allPriceSetIds.length > 0) {
    const sets = await deps.pricingService.findPriceSetsByIds(allPriceSetIds);

    for (const s of sets) {
      priceSetsById.set(s.id, s);
    }
  }

  return products.map((product) => {
    const linkedChannelIds = productChannelMap.get(product.id) ?? [];
    const salesChannels = linkedChannelIds
      .map((id) => channelById.get(id))
      .filter((c): c is NonNullable<typeof c> => Boolean(c));

    const variants = product.variants.map((variant) => {
      const priceSetId = variantPriceSetMap.get(variant.id)?.[0];
      const calculatedPrice = priceSetId ? (calculatedByPriceSet.get(priceSetId) ?? null) : null;
      const priceSet = priceSetId ? priceSetsById.get(priceSetId) : undefined;

      return {
        ...variant,
        ...(priceOptions?.currencyCode ? { calculatedPrice } : {}),
        ...(priceOptions?.includePriceSets
          ? {
              metadata: {
                ...(variant.metadata ?? {}),
                priceSetId: priceSetId ?? null,
                prices: priceSet?.prices ?? [],
              },
            }
          : {}),
      };
    });

    return {
      ...product,
      salesChannels,
      variants,
    };
  });
}
