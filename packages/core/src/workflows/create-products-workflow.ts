import { type LinkRegistry, productSalesChannelLink, variantPriceSetLink } from "@zay/db/internal";
import type { CreateProductInput, EventBusLike, PriceSetDTO, ProductDTO } from "@zay/types";
import type { PricingService } from "../modules/pricing/pricing-service.js";
import type { ProductService } from "../modules/product/product-service.js";
import type { SalesChannelService } from "../modules/sales-channel/sales-channel-service.js";
import { logNonCriticalError } from "#kernel/logger";
import { createStep, createWorkflow, stepResponse } from "#workflow/builders";

export interface CreateProductsWorkflowDeps {
  productService: ProductService;
  pricingService: PricingService;
  salesChannelService: SalesChannelService;
  linkRegistry: LinkRegistry;
  events: EventBusLike;
}

export interface CreateProductWorkflowResult {
  product: ProductDTO;
  priceSets: PriceSetDTO[];
  salesChannelIds: string[];
}

/**
 * Flagship Phase 2A Saga Workflow (`createProductsWorkflow`):
 * 1. Create product + options + variants in ProductService (compensate: hardDelete product)
 * 2. Create PriceSet + Prices per variant in PricingService (compensate: deletePriceSet each)
 * 3. Link product <-> sales_channels and variant <-> price_set via LinkRegistry (compensate: dismiss links)
 * 4. Emit `productsCreated` workflow hook and `product.created` domain event
 */
export function buildCreateProductsWorkflow(deps: CreateProductsWorkflowDeps) {
  const createProductStep = createStep(
    "create-product-step",
    async (input: CreateProductInput) => {
      const product = await deps.productService.create(input);
      return stepResponse(product, product.id);
    },
    async (productId) => {
      await deps.productService.hardDelete(productId);
    },
  );

  const createPriceSetsStep = createStep(
    "create-price-sets-step",
    async (input: { product: ProductDTO; rawInput: CreateProductInput }) => {
      const createdSets: Array<{ variantId: string; priceSet: PriceSetDTO }> = [];
      const rawVariants = input.rawInput.variants ?? [];

      for (let i = 0; i < input.product.variants.length; i++) {
        const variant = input.product.variants[i]!;
        const initialPrices = rawVariants[i]?.prices ?? [];
        const priceSet = await deps.pricingService.createPriceSet(initialPrices);
        createdSets.push({ variantId: variant.id, priceSet });
      }

      return stepResponse(
        createdSets,
        createdSets.map((c) => c.priceSet.id),
      );
    },
    async (priceSetIds) => {
      for (const id of priceSetIds) {
        await deps.pricingService.deletePriceSet(id);
      }
    },
  );

  const linkProductRelationsStep = createStep(
    "link-product-relations-step",
    async (input: {
      product: ProductDTO;
      variantPriceSets: Array<{ variantId: string; priceSet: PriceSetDTO }>;
      requestedChannelIds: string[];
    }) => {
      const createdVariantLinks: Array<{ variantId: string; priceSetId: string }> = [];
      const createdChannelLinks: Array<{ productId: string; channelId: string }> = [];

      let channelIds = [...input.requestedChannelIds];

      if (channelIds.length === 0) {
        const defaultChannel = await deps.salesChannelService.findDefault();

        if (defaultChannel) {
          channelIds = [defaultChannel.id];
        }
      }

      for (const pair of input.variantPriceSets) {
        await deps.linkRegistry.createLink(variantPriceSetLink, pair.variantId, pair.priceSet.id);
        createdVariantLinks.push({
          variantId: pair.variantId,
          priceSetId: pair.priceSet.id,
        });
      }

      for (const channelId of channelIds) {
        await deps.linkRegistry.createLink(productSalesChannelLink, input.product.id, channelId);
        createdChannelLinks.push({
          productId: input.product.id,
          channelId,
        });
      }

      return stepResponse(
        { salesChannelIds: channelIds },
        { createdVariantLinks, createdChannelLinks },
      );
    },
    async (comp) => {
      for (const vl of comp.createdVariantLinks) {
        await deps.linkRegistry.dismissLink(variantPriceSetLink, vl.variantId, vl.priceSetId);
      }

      for (const cl of comp.createdChannelLinks) {
        await deps.linkRegistry.dismissLink(productSalesChannelLink, cl.productId, cl.channelId);
      }
    },
  );

  return createWorkflow(
    "createProducts",
    async (rawInput: CreateProductInput, helper): Promise<CreateProductWorkflowResult> => {
      const product = await helper.runStep(createProductStep, rawInput);
      const variantPriceSets = await helper.runStep(createPriceSetsStep, {
        product,
        rawInput,
      });
      const { salesChannelIds } = await helper.runStep(linkProductRelationsStep, {
        product,
        variantPriceSets,
        requestedChannelIds: rawInput.salesChannelIds ?? [],
      });

      const priceSets = variantPriceSets.map((vp) => vp.priceSet);

      await helper.emitHook("productsCreated", {
        products: [product],
        priceSets,
        salesChannelIds,
      });

      await deps.events
        .emit("product.created", {
          productId: product.id,
          handle: product.handle,
        })
        .catch((err) => logNonCriticalError("workflow:create-products:emit", err));

      return {
        product,
        priceSets,
        salesChannelIds,
      };
    },
    [createProductStep, createPriceSetsStep, linkProductRelationsStep],
  );
}
