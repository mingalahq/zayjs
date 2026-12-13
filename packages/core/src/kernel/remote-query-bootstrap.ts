import type { ZayDbClient } from "@zay/db";
import {
  createDrizzleRemoteQueryAdapter,
  inventoryItems,
  productVariants,
  type RemoteQueryEngine,
  salesChannels,
  stockLocations,
} from "@zay/db/internal";
import type { ZayCoreModules } from "./container.js";

/**
 * Adapts strongly-typed domain entity arrays to the generic remote-query record shape
 * without repeating double type assertions across every adapter.
 */
function toRemoteRecords<T extends object>(items: readonly T[]): Record<string, unknown>[] {
  return items as unknown as Record<string, unknown>[];
}

export function registerRemoteQueryAdapters(
  remoteQuery: RemoteQueryEngine,
  modules: ZayCoreModules,
  db?: ZayDbClient["db"],
): void {
  remoteQuery.registerAdapter({
    module: "product",
    entity: "product",
    embeddedRelations: {
      variants: "product_variant",
    },
    findByIds: async (ids) => toRemoteRecords(await modules.product.findByIds(ids)),
    findAll: async (filters) => {
      const listFilters = filters
        ? {
            status:
              typeof filters.status === "string"
                ? (filters.status as "draft" | "proposed" | "published" | "rejected")
                : undefined,
            handle: typeof filters.handle === "string" ? filters.handle : undefined,
            collectionId:
              typeof filters.collectionId === "string" ? filters.collectionId : undefined,
            ids: Array.isArray(filters.ids) ? (filters.ids as string[]) : undefined,
          }
        : undefined;

      return toRemoteRecords(await modules.product.list(listFilters));
    },
  });

  if (db) {
    remoteQuery.registerAdapter(
      createDrizzleRemoteQueryAdapter({
        db,
        table: productVariants,
        module: "product",
        entity: "product_variant",
        idColumn: productVariants.id,
        deletedAtColumn: productVariants.deletedAt,
        columns: {
          id: productVariants.id,
          productId: productVariants.productId,
          title: productVariants.title,
          sku: productVariants.sku,
          barcode: productVariants.barcode,
          manageInventory: productVariants.manageInventory,
          allowBackorder: productVariants.allowBackorder,
          variantRank: productVariants.variantRank,
          createdAt: productVariants.createdAt,
          updatedAt: productVariants.updatedAt,
        },
      }),
    );

    remoteQuery.registerAdapter(
      createDrizzleRemoteQueryAdapter({
        db,
        table: salesChannels,
        module: "sales_channel",
        entity: "sales_channel",
        idColumn: salesChannels.id,
        deletedAtColumn: salesChannels.deletedAt,
        columns: {
          id: salesChannels.id,
          name: salesChannels.name,
          description: salesChannels.description,
          isDisabled: salesChannels.isDisabled,
          isDefault: salesChannels.isDefault,
          createdAt: salesChannels.createdAt,
          updatedAt: salesChannels.updatedAt,
        },
      }),
    );
  } else {
    remoteQuery.registerAdapter({
      module: "product",
      entity: "product_variant",
      findByIds: async (ids) => toRemoteRecords(await modules.product.findVariantsByIds(ids)),
      findAll: async () => {
        const allProducts = await modules.product.list();
        return toRemoteRecords(allProducts.flatMap((product) => product.variants));
      },
    });

    remoteQuery.registerAdapter({
      module: "sales_channel",
      entity: "sales_channel",
      findByIds: async (ids) => toRemoteRecords(await modules.salesChannel.findByIds(ids)),
      findAll: async () => toRemoteRecords(await modules.salesChannel.list()),
    });
  }

  remoteQuery.registerAdapter({
    module: "pricing",
    entity: "price_set",
    findByIds: async (ids) => toRemoteRecords(await modules.pricing.findPriceSetsByIds(ids)),
    findAll: async () => [],
  });

  if (db) {
    remoteQuery.registerAdapter(
      createDrizzleRemoteQueryAdapter({
        db,
        table: stockLocations,
        module: "stock_location",
        entity: "stock_location",
        idColumn: stockLocations.id,
        deletedAtColumn: stockLocations.deletedAt,
        columns: {
          id: stockLocations.id,
          name: stockLocations.name,
          createdAt: stockLocations.createdAt,
          updatedAt: stockLocations.updatedAt,
        },
      }),
    );

    remoteQuery.registerAdapter(
      createDrizzleRemoteQueryAdapter({
        db,
        table: inventoryItems,
        module: "inventory",
        entity: "inventory_item",
        idColumn: inventoryItems.id,
        deletedAtColumn: inventoryItems.deletedAt,
        columns: {
          id: inventoryItems.id,
          sku: inventoryItems.sku,
          title: inventoryItems.title,
          description: inventoryItems.description,
          requiresShipping: inventoryItems.requiresShipping,
          weight: inventoryItems.weight,
          hsCode: inventoryItems.hsCode,
          originCountry: inventoryItems.originCountry,
          createdAt: inventoryItems.createdAt,
          updatedAt: inventoryItems.updatedAt,
        },
      }),
    );
  } else {
    remoteQuery.registerAdapter({
      module: "stock_location",
      entity: "stock_location",
      findByIds: async (ids) => toRemoteRecords(await modules.stockLocation.findByIds(ids)),
      findAll: async () => toRemoteRecords(await modules.stockLocation.list()),
    });

    remoteQuery.registerAdapter({
      module: "inventory",
      entity: "inventory_item",
      findByIds: async (ids) => toRemoteRecords(await modules.inventory.findItemsByIds(ids)),
      findAll: async () => toRemoteRecords(await modules.inventory.listItems()),
    });
  }

  remoteQuery.registerAdapter({
    module: "customer",
    entity: "customer",
    findByIds: async (ids) => toRemoteRecords(await modules.customer.findByIds(ids)),
    findAll: async () => toRemoteRecords(await modules.customer.list()),
  });

  remoteQuery.registerAdapter({
    module: "payment",
    entity: "payment_collection",
    findByIds: async (ids) => toRemoteRecords(await modules.payment.findCollectionsByIds(ids)),
    findAll: async () => [],
  });

  remoteQuery.registerAdapter({
    module: "fulfillment",
    entity: "fulfillment",
    findByIds: async (ids) => toRemoteRecords(await modules.fulfillment.findByIds(ids)),
    findAll: async () => [],
  });

  remoteQuery.registerAdapter({
    module: "region",
    entity: "region",
    findByIds: async (ids) => toRemoteRecords(await modules.region.findByIds(ids)),
    findAll: async () => toRemoteRecords(await modules.region.list()),
  });

  remoteQuery.registerAdapter({
    module: "promotion",
    entity: "promotion",
    findByIds: async (ids) => toRemoteRecords(await modules.promotion.findByIds(ids)),
    findAll: async () => toRemoteRecords(await modules.promotion.list()),
  });

  remoteQuery.registerAdapter({
    module: "order",
    entity: "order",
    embeddedRelations: {
      items: "order_item",
    },
    findByIds: async (ids) => toRemoteRecords(await modules.order.findByIds(ids)),
    findAll: async () => toRemoteRecords(await modules.order.list()),
  });
}
