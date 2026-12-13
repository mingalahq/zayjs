import type { EventBusLike, ProviderRegistryLike } from "@zay/types";
import type { ProductService } from "./service.js";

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
        },
      ]);
    } catch (err) {
      console.error(
        `[zay:product] Failed to index product "${productId}" in search provider:`,
        err instanceof Error ? err.message : String(err),
      );
    }
  };

  events.subscribe("product.created", ({ productId }) => syncProductToSearch(productId));
  events.subscribe("product.updated", ({ productId }) => syncProductToSearch(productId));
  events.subscribe("product.deleted", async ({ productId }) => {
    try {
      await providers.get("search").deleteDocuments("products", [productId]);
    } catch (err) {
      console.error(
        `[zay:product] Failed to delete product "${productId}" from search provider:`,
        err instanceof Error ? err.message : String(err),
      );
    }
  });
}
