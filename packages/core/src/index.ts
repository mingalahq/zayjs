/**
 * Public API for `@zay/core`.
 *
 * Exposes kernel bootstrap & lifecycle contracts, built-in default provider
 * implementations, webhook verification, and public HTTP/RBAC helpers.
 * Framework internals (loaders, route factories, Better Auth setup, internal
 * registries, and raw domain services) live under `@zay/core/internal`.
 */

export { verifyWebhookSignature } from "./events/durable-event-bus.js";
export { respond } from "./http/response/index.js";
export { createZayKernel, KernelLifecycleError } from "./kernel/create-kernel.js";
export { type ZayLogger, zayLogger } from "./kernel/logger.js";
export { ModuleDatabaseIsolationError } from "./kernel/module-db-guard.js";
export { runConfiguredModuleMigrations } from "./kernel/module-migrations.js";
export type { LoadedPluginSummary } from "./kernel/plugins/types.js";
export type {
  KernelState,
  ZayCoreWorkflows,
  ZayKernel,
  ZayKernelOptions,
} from "./kernel/types.js";
// Built-in default provider implementations
export { ConsoleNotificationProvider } from "./providers/defaults/console-notification-provider.js";
export { FlatRateFulfillmentProvider } from "./providers/defaults/flat-rate-fulfillment-provider.js";
export { FlatRateTaxProvider } from "./providers/defaults/flat-rate-tax-provider.js";
export { LocalDiskStorageProvider } from "./providers/defaults/local-disk-storage-provider.js";
export { ManualPaymentProvider } from "./providers/defaults/manual-payment-provider.js";
export { DuplicateProviderRegistrationError } from "./providers/registry.js";
export { requirePermission, type ZayHonoEnv } from "./rbac/middleware.js";

// Public workflow authoring helpers
export { createStep, createWorkflow, stepResponse } from "./workflows/engine/builders.js";
