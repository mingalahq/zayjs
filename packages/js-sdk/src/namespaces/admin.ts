import type { ZayHttpClient } from "../client.js";
import { createAdminCatalogNamespace } from "./admin-catalog.js";
import { createAdminCommerceNamespace } from "./admin-commerce.js";
import { createAdminOrdersNamespace } from "./admin-orders.js";
import { createAdminPlatformNamespace } from "./admin-platform.js";
import { createAdminSettingsNamespace } from "./admin-settings.js";

export function createAdminNamespace(client: ZayHttpClient) {
  return {
    ...createAdminCatalogNamespace(client),
    ...createAdminOrdersNamespace(client),
    ...createAdminCommerceNamespace(client),
    ...createAdminSettingsNamespace(client),
    ...createAdminPlatformNamespace(client),
  };
}

export type AdminNamespace = ReturnType<typeof createAdminNamespace>;
