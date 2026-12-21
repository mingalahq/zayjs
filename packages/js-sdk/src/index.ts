import { ZayHttpClient } from "./client.js";
import { type AdminNamespace, createAdminNamespace } from "./namespaces/admin.js";
import { type AuthNamespace, createAuthNamespace } from "./namespaces/auth.js";
import { createStoreNamespace, type StoreNamespace } from "./namespaces/store.js";
import type { ZaySDKConfig } from "./types.js";

export type {
  AdminAuthStatusDTO,
  AdminAuthUser,
  AdminSessionDTO,
  InvitePreviewDTO,
  StoreAuthUser,
} from "@zay/types";
export * from "./auth-strategy.js";
export * from "./client.js";
export * from "./idempotency.js";
export * from "./namespaces/admin.js";
export type * from "./namespaces/admin-types.js";
export * from "./namespaces/auth.js";
export * from "./namespaces/store.js";
export type * from "./types.js";

export class ZaySDK {
  readonly client: ZayHttpClient;
  readonly auth: AuthNamespace;
  readonly store: StoreNamespace;
  readonly admin: AdminNamespace;

  constructor(config: ZaySDKConfig) {
    this.client = new ZayHttpClient(config);
    this.auth = createAuthNamespace(this.client);
    this.store = createStoreNamespace(this.client);
    this.admin = createAdminNamespace(this.client);
  }
}

export function createZaySDK(config: ZaySDKConfig): ZaySDK {
  return new ZaySDK(config);
}
