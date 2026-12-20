export const queryKeys = {
  kernel: {
    meta: () => ["kernel", "meta"] as const,
  },
  auditLogs: {
    all: () => ["audit-logs"] as const,
    list: (params: Record<string, unknown>) => ["audit-logs", "list", params] as const,
  },
  orders: {
    all: () => ["orders"] as const,
    list: (params: Record<string, unknown>) => ["orders", "list", params] as const,
    detail: (id: string) => ["orders", "detail", id] as const,
    events: (id: string) => ["orders", "events", id] as const,
    customerEvents: (customerId: string, params: { limit: number; offset: number }) =>
      ["orders", "customer-events", customerId, params] as const,
  },
  products: {
    all: () => ["products"] as const,
    list: (params: Record<string, unknown>) => ["products", "list", params] as const,
    detail: (id: string) => ["products", "detail", id] as const,
  },
  collections: {
    all: () => ["collections"] as const,
    list: (params: Record<string, unknown>) => ["collections", "list", params] as const,
  },
  categories: {
    all: () => ["categories"] as const,
    list: (params: Record<string, unknown>) => ["categories", "list", params] as const,
  },
  inventory: {
    all: () => ["inventory"] as const,
    items: () => ["inventory", "items"] as const,
    reservations: () => ["inventory", "reservations"] as const,
  },
  customers: {
    all: () => ["customers"] as const,
    list: (params: Record<string, unknown>) => ["customers", "list", params] as const,
    detail: (id: string) => ["customers", "detail", id] as const,
    groups: () => ["customers", "groups"] as const,
  },
  promotions: {
    all: () => ["promotions"] as const,
  },
  priceLists: {
    all: () => ["price-lists"] as const,
    detail: (id: string) => ["price-lists", "detail", id] as const,
  },
  settings: {
    store: () => ["settings", "store"] as const,
    regions: () => ["settings", "regions"] as const,
    salesChannels: () => ["settings", "sales-channels"] as const,
    stockLocations: () => ["settings", "stock-locations"] as const,
    roles: () => ["settings", "roles"] as const,
    permissions: () => ["settings", "permissions"] as const,
    apiKeys: () => ["settings", "api-keys"] as const,
    webhooks: () => ["settings", "webhooks"] as const,
    outbox: () => ["settings", "outbox"] as const,
    workflows: (params?: { limit?: number; offset?: number }) =>
      ["settings", "workflows", params ?? {}] as const,
    users: () => ["settings", "users"] as const,
    invites: () => ["settings", "invites"] as const,
    taxRegions: () => ["settings", "tax-regions"] as const,
    shippingProfiles: () => ["settings", "shipping-profiles"] as const,
    fulfillmentSets: () => ["settings", "fulfillment-sets"] as const,
    shippingOptions: () => ["settings", "shipping-options"] as const,
    productTypes: () => ["settings", "product-types"] as const,
    productTags: () => ["settings", "product-tags"] as const,
    campaigns: () => ["promotions", "campaigns"] as const,
    draftOrders: () => ["orders", "drafts"] as const,
    returnReasons: () => ["settings", "return-reasons"] as const,
    refundReasons: () => ["settings", "refund-reasons"] as const,
  },
} as const;
