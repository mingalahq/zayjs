import type { ZayDbClient } from "@zay/db";
import {
  createDrizzleRemoteQueryAdapter,
  customers,
  type DrizzleRemoteQueryAdapterOptions,
  fulfillments,
  inventoryItems,
  orders,
  paymentCollections,
  priceSets,
  products,
  productVariants,
  type RemoteQueryEngine,
  salesChannels,
  stockLocations,
} from "@zay/db/internal";
import type {
  CustomerDTO,
  FulfillmentDTO,
  OrderDTO,
  PaymentCollectionDTO,
  PriceSetDTO,
  ProductDTO,
  PromotionDTO,
  RegionDTO,
  RemoteQueryAdapter,
  RemoteQueryAdapterQueryOptions,
  RemoteQuerySortOrder,
} from "@zay/types";
import type { ZayCoreModules } from "./types.js";

interface HydratedPushdownOptions {
  source: DrizzleRemoteQueryAdapterOptions;
  /** Order used when the request has no sort. */
  defaultSort?: Record<string, RemoteQuerySortOrder>;
  findByIds: RemoteQueryAdapter["findByIds"];
}

/**
 * Adapts strongly-typed domain entity arrays to the generic remote-query record shape
 * without repeating double type assertions across every adapter.
 */
function toRemoteRecords<T extends object>(items: readonly T[]): Record<string, unknown>[] {
  return items as unknown as Record<string, unknown>[];
}

/** Lists every top-level DTO field; the mapped type fails to compile when one is missing. */
function dtoFields<T>(fields: Record<keyof T, true>): string[] {
  return Object.keys(fields);
}

/**
 * Pages root records in SQL, then loads full DTOs by ID. Anything SQL would evaluate differently
 * from the in-memory filters (such as timestamps, exposed as ISO strings) falls back to `findAll`.
 */
function createHydratedPushdown({
  source,
  defaultSort,
  findByIds,
}: HydratedPushdownOptions): Pick<
  RemoteQueryAdapter,
  "findByIds" | "findAll" | "query" | "canQuery" | "count"
> {
  const sql = createDrizzleRemoteQueryAdapter(source);

  function canFilter([field, condition]: [string, unknown]): boolean {
    const column = Object.hasOwn(source.columns, field) ? source.columns[field] : undefined;

    return condition === undefined || column?.dataType === "string";
  }

  async function loadInOrder(rows: Record<string, unknown>[]) {
    const ids = rows.map((row) => String(row.id));
    const records = await findByIds(ids);
    const byId = new Map(records.map((record) => [String(record.id), record]));

    return ids.map((id) => byId.get(id)).filter((record) => record !== undefined);
  }

  return {
    findByIds,

    // The engine applies the filters to the full records.
    findAll: async (_filters, options) => loadInOrder(await sql.findAll(undefined, options)),

    canQuery: ({ filters, sort }) =>
      Object.entries(filters ?? {}).every(canFilter) &&
      Object.keys(sort ?? {}).every((field) => Object.hasOwn(source.columns, field)),

    async query(options: RemoteQueryAdapterQueryOptions = {}) {
      return loadInOrder(
        (await sql.query?.({ ...options, sort: options.sort ?? defaultSort })) ?? [],
      );
    },

    count: sql.count,
  };
}

export function registerRemoteQueryAdapters(
  remoteQuery: RemoteQueryEngine,
  modules: ZayCoreModules,
  db: ZayDbClient["db"],
): void {
  const findProductsByIds = async (ids: string[]) =>
    toRemoteRecords(await modules.product.findByIds(ids));

  remoteQuery.registerAdapter({
    module: "product",
    entity: "product",
    embeddedRelations: {
      variants: "product_variant",
    },
    fields: dtoFields<ProductDTO>({
      id: true,
      title: true,
      subtitle: true,
      handle: true,
      description: true,
      status: true,
      thumbnail: true,
      collectionId: true,
      categoryIds: true,
      options: true,
      variants: true,
      salesChannels: true,
      metadata: true,
      createdAt: true,
      updatedAt: true,
    }),
    ...createHydratedPushdown({
      source: {
        db,
        table: products,
        module: "product",
        entity: "product",
        idColumn: products.id,
        deletedAtColumn: products.deletedAt,
        columns: {
          id: products.id,
          title: products.title,
          handle: products.handle,
          status: products.status,
          collectionId: products.collectionId,
          createdAt: products.createdAt,
          updatedAt: products.updatedAt,
        },
      },
      findByIds: findProductsByIds,
    }),
    findAll: async (filters, options) => {
      const listFilters = filters
        ? {
            status:
              typeof filters.status === "string"
                ? (filters.status as "draft" | "proposed" | "published" | "rejected")
                : undefined,
            handle: typeof filters.handle === "string" ? filters.handle : undefined,
            collectionId:
              typeof filters.collectionId === "string" ? filters.collectionId : undefined,
          }
        : undefined;

      return toRemoteRecords(await modules.product.list(listFilters, options));
    },
  });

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

  remoteQuery.registerAdapter({
    module: "pricing",
    entity: "price_set",
    fields: dtoFields<PriceSetDTO>({
      id: true,
      prices: true,
      createdAt: true,
      updatedAt: true,
    }),
    ...createHydratedPushdown({
      source: {
        db,
        table: priceSets,
        module: "pricing",
        entity: "price_set",
        idColumn: priceSets.id,
        deletedAtColumn: priceSets.deletedAt,
        columns: {
          id: priceSets.id,
          createdAt: priceSets.createdAt,
          updatedAt: priceSets.updatedAt,
        },
      },
      findByIds: async (ids) => toRemoteRecords(await modules.pricing.findPriceSetsByIds(ids)),
    }),
  });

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

  const findCustomersByIds = async (ids: string[]) =>
    toRemoteRecords(await modules.customer.findByIds(ids));

  remoteQuery.registerAdapter({
    module: "customer",
    entity: "customer",
    fields: dtoFields<CustomerDTO>({
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      phone: true,
      companyName: true,
      hasAccount: true,
      authUserId: true,
      addresses: true,
      groups: true,
      metadata: true,
      createdAt: true,
      updatedAt: true,
    }),
    ...createHydratedPushdown({
      source: {
        db,
        table: customers,
        module: "customer",
        entity: "customer",
        idColumn: customers.id,
        deletedAtColumn: customers.deletedAt,
        columns: {
          id: customers.id,
          email: customers.email,
          firstName: customers.firstName,
          lastName: customers.lastName,
          phone: customers.phone,
          companyName: customers.companyName,
          authUserId: customers.authUserId,
          createdAt: customers.createdAt,
          updatedAt: customers.updatedAt,
        },
      },
      findByIds: findCustomersByIds,
    }),
    findAll: async (_filters, options) => toRemoteRecords(await modules.customer.list(options)),
  });

  remoteQuery.registerAdapter({
    module: "payment",
    entity: "payment_collection",
    fields: dtoFields<PaymentCollectionDTO>({
      id: true,
      currencyCode: true,
      amount: true,
      authorizedAmount: true,
      capturedAmount: true,
      refundedAmount: true,
      status: true,
      payments: true,
      createdAt: true,
      updatedAt: true,
    }),
    ...createHydratedPushdown({
      source: {
        db,
        table: paymentCollections,
        module: "payment",
        entity: "payment_collection",
        idColumn: paymentCollections.id,
        deletedAtColumn: paymentCollections.deletedAt,
        columns: {
          id: paymentCollections.id,
          currencyCode: paymentCollections.currencyCode,
          status: paymentCollections.status,
          createdAt: paymentCollections.createdAt,
          updatedAt: paymentCollections.updatedAt,
        },
      },
      findByIds: async (ids) => toRemoteRecords(await modules.payment.findCollectionsByIds(ids)),
    }),
  });

  remoteQuery.registerAdapter({
    module: "fulfillment",
    entity: "fulfillment",
    fields: dtoFields<FulfillmentDTO>({
      id: true,
      providerId: true,
      locationId: true,
      externalShipmentId: true,
      trackingNumber: true,
      status: true,
      items: true,
      shippingAddress: true,
      shippedAt: true,
      deliveredAt: true,
      canceledAt: true,
      metadata: true,
      createdAt: true,
      updatedAt: true,
    }),
    ...createHydratedPushdown({
      source: {
        db,
        table: fulfillments,
        module: "fulfillment",
        entity: "fulfillment",
        idColumn: fulfillments.id,
        columns: {
          id: fulfillments.id,
          providerId: fulfillments.providerId,
          locationId: fulfillments.locationId,
          externalShipmentId: fulfillments.externalShipmentId,
          trackingNumber: fulfillments.trackingNumber,
          status: fulfillments.status,
          createdAt: fulfillments.createdAt,
          updatedAt: fulfillments.updatedAt,
        },
      },
      findByIds: async (ids) => toRemoteRecords(await modules.fulfillment.findByIds(ids)),
    }),
  });

  remoteQuery.registerAdapter({
    module: "region",
    entity: "region",
    fields: dtoFields<RegionDTO>({
      id: true,
      name: true,
      currencyCode: true,
      taxInclusive: true,
      automaticTaxes: true,
      paymentProviderIds: true,
      fulfillmentProviderIds: true,
      countries: true,
      metadata: true,
      createdAt: true,
      updatedAt: true,
    }),
    findByIds: async (ids) => toRemoteRecords(await modules.region.findByIds(ids)),
    findAll: async (_filters, options) => toRemoteRecords(await modules.region.list(options)),
  });

  remoteQuery.registerAdapter({
    module: "promotion",
    entity: "promotion",
    fields: dtoFields<PromotionDTO>({
      id: true,
      code: true,
      type: true,
      valueType: true,
      value: true,
      currencyCode: true,
      status: true,
      usageLimit: true,
      usageCount: true,
      startsAt: true,
      endsAt: true,
      campaignId: true,
      metadata: true,
      createdAt: true,
      updatedAt: true,
    }),
    findByIds: async (ids) => toRemoteRecords(await modules.promotion.findByIds(ids)),
    findAll: async (_filters, options) => toRemoteRecords(await modules.promotion.list(options)),
  });

  const findOrdersByIds = async (ids: string[]) =>
    toRemoteRecords(await modules.order.findByIds(ids));

  remoteQuery.registerAdapter({
    module: "order",
    entity: "order",
    embeddedRelations: {
      items: "order_item",
    },
    fields: dtoFields<OrderDTO>({
      id: true,
      displayId: true,
      status: true,
      paymentStatus: true,
      fulfillmentStatus: true,
      regionId: true,
      salesChannelId: true,
      customerId: true,
      email: true,
      currencyCode: true,
      subtotal: true,
      discountTotal: true,
      shippingTotal: true,
      taxTotal: true,
      total: true,
      shippingAddress: true,
      billingAddress: true,
      items: true,
      returns: true,
      paymentCollections: true,
      fulfillments: true,
      metadata: true,
      createdAt: true,
      updatedAt: true,
    }),
    ...createHydratedPushdown({
      source: {
        db,
        table: orders,
        module: "order",
        entity: "order",
        idColumn: orders.id,
        deletedAtColumn: orders.deletedAt,
        columns: {
          id: orders.id,
          displayId: orders.displayId,
          status: orders.status,
          paymentStatus: orders.paymentStatus,
          fulfillmentStatus: orders.fulfillmentStatus,
          regionId: orders.regionId,
          salesChannelId: orders.salesChannelId,
          customerId: orders.customerId,
          email: orders.email,
          currencyCode: orders.currencyCode,
          total: orders.total,
          createdAt: orders.createdAt,
          updatedAt: orders.updatedAt,
        },
      },
      defaultSort: { displayId: "desc" },
      findByIds: findOrdersByIds,
    }),
    findAll: async (_filters, options) => toRemoteRecords(await modules.order.list(options)),
  });
}
