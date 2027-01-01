import type { EventBusLike, ProviderRegistryLike } from "@zay/types";
import { zayLogger } from "#kernel/logger";
import type { ProductService } from "./product-service.js";

/**
 * Subscribes to product lifecycle events (`product.created`, `product.updated`,
 * `product.deleted`) and synchronizes documents with the active `SearchProvider`.
 */
export function registerProductSearchSubscribers(
  events: EventBusLike,
  productService: ProductService,
  providers: ProviderRegistryLike,
): void {
  const syncProductToSearch = async (productId: string) => {
    try {
      const product = await productService.retrieve(productId);

      if (!product) {
        return;
      }

      const searchProvider = providers.get("search");

      if (product.status !== "published") {
        await searchProvider.deleteDocuments("products", [product.id]);
        return;
      }

      await searchProvider.indexDocuments("products", [
        {
          id: product.id,
          title: product.title,
          subtitle: product.subtitle ?? "",
          handle: product.handle,
          description: product.description ?? "",
          status: product.status,
          collectionId: product.collectionId ?? null,
          thumbnail: product.thumbnail ?? null,
          salesChannelIds: (product.salesChannels ?? []).map((sc) => sc.id),
        },
      ]);
    } catch (error) {
      zayLogger.error("[Product] Failed to index product in search provider", {
        productId,
        error,
      });
    }
  };

  events.subscribe("product.created", ({ productId }) => syncProductToSearch(productId));
  events.subscribe("product.updated", ({ productId }) => syncProductToSearch(productId));
  events.subscribe("product.deleted", async ({ productId }) => {
    try {
      await providers.get("search").deleteDocuments("products", [productId]);
    } catch (error) {
      zayLogger.error("[Product] Failed to delete product from search provider", {
        productId,
        error,
      });
    }
  });
}
