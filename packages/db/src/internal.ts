/**
 * @internal Framework-internal persistence exports for `@zay/core` and database tests.
 *
 * External applications, plugins, and custom modules MUST NOT import from `@zay/db/internal`.
 * Use `@zay/db` (for `createDbClient`, `defineLink`, `generateEntityId`) or
 * `@zay/module-sdk` (`ctx.db`) instead.
 */

export * from "./errors.js";
export * from "./links/core-links.js";
export * from "./links/drizzle-remote-query-adapter.js";
export * from "./links/link-registry.js";
export * from "./links/postgres-link-store.js";
export * from "./links/remote-query.js";
export * from "./repositories/audit-log.repository.js";
export * from "./repositories/campaign.repository.js";
export * from "./repositories/cart.repository.js";
export * from "./repositories/catalog-taxonomy.repository.js";
export * from "./repositories/customer.repository.js";
export * from "./repositories/fulfillment.repository.js";
export * from "./repositories/idempotency.repository.js";
export * from "./repositories/inventory.repository.js";
export * from "./repositories/order.repository.js";
export * from "./repositories/order-lifecycle.repository.js";
export * from "./repositories/outbox.repository.js";
export * from "./repositories/payment.repository.js";
export * from "./repositories/platform.repository.js";
export * from "./repositories/pricing.repository.js";
export * from "./repositories/product.repository.js";
export * from "./repositories/promotion.repository.js";
export * from "./repositories/rbac.repository.js";
export * from "./repositories/region.repository.js";
export * from "./repositories/sales-channel.repository.js";
export * from "./repositories/shipping.repository.js";
export * from "./repositories/stock-location.repository.js";
export * from "./repositories/tax.repository.js";
export * from "./repositories/user-invite.repository.js";
export * from "./repositories/webhook.repository.js";
export * from "./repositories/workflow.repository.js";
export * from "./schemas/index.js";
