import type {
  CronJobInfo,
  CronSchedulerLike,
  EventBusLike,
  EventSubscriber,
  PermissionDefinition,
  PermissionString,
  ProviderKind,
  ProviderMap,
  ProviderRegistryLike,
  RbacPrincipal,
  RbacServiceLike,
  RoleDefinition,
  ZayEventMap,
} from "@zay/types";
import { RESERVED_EVENT_PREFIXES, RESERVED_PERMISSION_PREFIXES } from "@zay/utils";
import type { ExtensionResourceLedger } from "./lifecycle.js";

export class ExtensionSecurityError extends Error {
  readonly code = "EXTENSION_SECURITY_ERROR";

  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "ExtensionSecurityError";
  }
}

const RESERVED_CORE_PERMISSION_PREFIXES: ReadonlySet<string> = new Set(
  RESERVED_PERMISSION_PREFIXES,
);
const RESERVED_CORE_EVENT_PREFIXES: ReadonlySet<string> = new Set(RESERVED_EVENT_PREFIXES);

const DANGEROUS_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const SENSITIVE_PUBLIC_CONFIG_KEY_PATTERN =
  /(?:secret|password|passwd|token|apikey|api_key|privatekey|private_key|credential|authorization)/i;

export function assertSafeExtensionPermission(ownerName: string, key: PermissionString): void {
  const trimmed = key.trim();

  if (!trimmed || trimmed === "*" || trimmed.startsWith("*:")) {
    throw new ExtensionSecurityError(
      `Extension "${ownerName}" cannot register wildcard permission "${key}"`,
    );
  }

  const colonIdx = trimmed.indexOf(":");
  const prefix = colonIdx > 0 ? trimmed.slice(0, colonIdx).toLowerCase() : trimmed.toLowerCase();

  if (RESERVED_CORE_PERMISSION_PREFIXES.has(prefix)) {
    throw new ExtensionSecurityError(
      `Extension "${ownerName}" cannot register core permission "${key}" (prefix "${prefix}:" is reserved)`,
    );
  }
}

export function assertSafeExtensionRole(ownerName: string, role: RoleDefinition): void {
  if (role.isSystem) {
    throw new ExtensionSecurityError(
      `Extension "${ownerName}" cannot register system role "${role.id}"`,
    );
  }

  for (const perm of role.permissions) {
    const trimmed = perm.trim();

    if (!trimmed || trimmed === "*" || trimmed.startsWith("*:")) {
      throw new ExtensionSecurityError(
        `Extension "${ownerName}" cannot grant wildcard permission "${perm}" in role "${role.id}"`,
      );
    }

    const colonIdx = trimmed.indexOf(":");
    const prefix = colonIdx > 0 ? trimmed.slice(0, colonIdx).toLowerCase() : trimmed.toLowerCase();

    if (RESERVED_CORE_PERMISSION_PREFIXES.has(prefix)) {
      throw new ExtensionSecurityError(
        `Extension "${ownerName}" cannot grant core permission "${perm}" in role "${role.id}"`,
      );
    }
  }
}

/**
 * Wraps `RbacServiceLike` so extensions can check permissions and register
 * non-core permissions/roles, but cannot overwrite core permissions or mutate
 * built-in system roles (such as `super_admin`).
 */
export function createScopedRbacFacade(
  rbac: RbacServiceLike & {
    unregisterPermission?: (key: PermissionString) => boolean;
    deleteRole?: (id: string) => boolean;
  },
  ownerName: string,
  ledger: ExtensionResourceLedger,
): RbacServiceLike {
  return {
    registerPermissions(definitions: PermissionDefinition[]) {
      for (const def of definitions) {
        assertSafeExtensionPermission(ownerName, def.key);
      }

      const existingPerms = new Map(rbac.listPermissions().map((p) => [p.key, p]));
      rbac.registerPermissions(definitions);

      for (const def of definitions) {
        const previous = existingPerms.get(def.key);

        ledger.track(`permission:${def.key}`, () => {
          if (previous !== undefined) {
            rbac.registerPermissions([previous]);
          } else {
            rbac.unregisterPermission?.(def.key);
          }
        });
      }
    },
    registerRole(role: RoleDefinition) {
      assertSafeExtensionRole(ownerName, role);

      const existing = rbac.listRoles().find((r) => r.id === role.id);

      if (existing?.isSystem) {
        throw new ExtensionSecurityError(
          `Extension "${ownerName}" cannot overwrite system role "${role.id}"`,
        );
      }

      rbac.registerRole(role);
      ledger.track(`role:${role.id}`, () => {
        if (existing) {
          rbac.registerRole(existing);
        } else {
          rbac.deleteRole?.(role.id);
        }
      });
    },
    listPermissions: () => rbac.listPermissions(),
    listRoles: () => rbac.listRoles(),
    resolvePermissions: (principal: RbacPrincipal) => rbac.resolvePermissions(principal),
    hasPermission: (principal: RbacPrincipal | null | undefined, permission: PermissionString) =>
      rbac.hasPermission(principal, permission),
  };
}

/**
 * Wraps `ProviderRegistryLike` so modules/plugins can register new providers
 * (tracked in the resource ledger for rollback), while preventing silent
 * hijacking of existing or default providers.
 */
export function createScopedProviderFacade(
  providers: ProviderRegistryLike,
  ownerName: string,
  ledger: ExtensionResourceLedger,
  options?: { allowReplace?: boolean },
): ProviderRegistryLike {
  return {
    register<K extends ProviderKind>(kind: K, provider: ProviderMap[K]) {
      providers.register(kind, provider);
      ledger.track(`provider:${kind}:${provider.id}`, () => {
        providers.unregister?.(kind, provider.id);
      });
    },
    replace<K extends ProviderKind>(kind: K, provider: ProviderMap[K]) {
      if (!options?.allowReplace) {
        throw new ExtensionSecurityError(
          `Extension "${ownerName}" cannot replace existing "${kind}" provider "${provider.id}". Configure provider defaults in zay.config.ts instead.`,
        );
      }

      const previous = providers.replace?.(kind, provider);
      ledger.track(`provider:${kind}:${provider.id}`, () => {
        if (previous !== undefined) {
          providers.replace?.(kind, previous);
        } else {
          providers.unregister?.(kind, provider.id);
        }
      });

      return previous;
    },
    unregister<K extends ProviderKind>(kind: K, id: string) {
      throw new ExtensionSecurityError(
        `Extension "${ownerName}" cannot unregister "${kind}" provider "${id}" directly.`,
      );
    },
    setDefault<K extends ProviderKind>(kind: K, id: string) {
      throw new ExtensionSecurityError(
        `Extension "${ownerName}" cannot override default "${kind}" provider ("${id}"). Configure config.providers in zay.config.ts instead.`,
      );
    },
    get: (kind, id) => providers.get(kind, id),
    list: () => providers.list(),
    listWithDefaults: (kind) => providers.listWithDefaults(kind),
    getNotificationByChannel: (channel) => providers.getNotificationByChannel(channel),
    healthCheckAll: () => providers.healthCheckAll?.() ?? Promise.resolve(),
    shutdownAll: () => {
      throw new ExtensionSecurityError(
        `Extension "${ownerName}" cannot shut down global kernel providers directly.`,
      );
    },
  };
}

/**
 * Wraps `WorkflowEngineLike` so extension `onHook(...)` subscriptions are
 * tracked in the extension's `ExtensionResourceLedger` and unsubscribed on rollback/teardown.
 */
export function createScopedWorkflowFacade(
  workflows: import("@zay/types").WorkflowEngineLike,
  ledger: ExtensionResourceLedger,
): import("@zay/types").WorkflowEngineLike {
  return {
    registerWorkflow: (workflow) => workflows.registerWorkflow(workflow),
    onHook: (hookName, handler) => {
      const unsub = workflows.onHook(hookName, handler);

      ledger.track(`workflowHook:${hookName}`, () => {
        unsub();
      });

      return unsub;
    },
    execute: (workflow, input, metadata, options) =>
      workflows.execute(workflow, input, metadata, options),
    recoverStaleRuns: (staleThresholdMs) => workflows.recoverStaleRuns(staleThresholdMs),
  };
}

/**
 * Wraps `EventBusLike` so extensions cannot forge reserved core commerce events
 * (e.g., `payment.captured`, `order.placed`) and all subscriptions are ledger-tracked.
 */
export function createScopedEventBusFacade(
  events: EventBusLike,
  ownerName: string,
  ledger: ExtensionResourceLedger,
): EventBusLike {
  return {
    subscribe<K extends keyof ZayEventMap>(
      event: K,
      handler: EventSubscriber<ZayEventMap[K]>,
    ): () => void {
      const unsub = events.subscribe(event, handler);
      ledger.track(`event:${String(event)}`, () => {
        unsub();
      });

      return unsub;
    },
    async emit<K extends keyof ZayEventMap>(event: K, payload: ZayEventMap[K]): Promise<void> {
      const eventName = String(event);
      const prefix = eventName.split(".")[0]?.trim().toLowerCase() ?? "";

      if (!prefix || RESERVED_CORE_EVENT_PREFIXES.has(prefix)) {
        throw new ExtensionSecurityError(
          `Extension "${ownerName}" cannot emit reserved core event "${eventName}". Use a module-namespaced event instead.`,
        );
      }

      return events.emit(event, payload);
    },
  };
}

/**
 * Wraps `CronSchedulerLike` so extensions can only schedule/manage their own jobs
 * and cannot hijack or stop kernel `zay:*` maintenance jobs.
 */
export function createScopedCronFacade(
  cron: CronSchedulerLike,
  ownerName: string,
  ledger: ExtensionResourceLedger,
): CronSchedulerLike {
  const ownedJobs = new Set<string>();

  return {
    schedule(name: string, expression: string, handler: () => Promise<void> | void) {
      const normalized = name.trim();

      if (!normalized || normalized.startsWith("zay:")) {
        throw new ExtensionSecurityError(
          `Extension "${ownerName}" cannot schedule reserved kernel cron job "${name}"`,
        );
      }

      cron.schedule(normalized, expression, handler);
      ownedJobs.add(normalized);
      ledger.track(`cron:${normalized}`, () => {
        cron.unschedule?.(normalized);
        ownedJobs.delete(normalized);
      });
    },
    unschedule(name: string) {
      if (!ownedJobs.has(name)) {
        throw new ExtensionSecurityError(
          `Extension "${ownerName}" cannot unschedule unowned cron job "${name}"`,
        );
      }

      ownedJobs.delete(name);
      return cron.unschedule?.(name) ?? false;
    },
    trigger(name: string) {
      if (!ownedJobs.has(name)) {
        throw new ExtensionSecurityError(
          `Extension "${ownerName}" cannot trigger unowned cron job "${name}"`,
        );
      }

      return cron.trigger(name);
    },
    list(): CronJobInfo[] {
      return cron.list().filter((job) => ownedJobs.has(job.name));
    },
    start() {
      // Extensions cannot control global kernel cron lifecycle
    },
    stopAll() {
      // Extensions cannot stop global kernel cron jobs
    },
  };
}

function assertSafePublicConfigRecord(
  ownerName: string,
  value: unknown,
  path: string,
  depth = 0,
): void {
  if (depth > 8 || value === null || value === undefined || typeof value !== "object") {
    return;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertSafePublicConfigRecord(ownerName, value[i], `${path}[${i}]`, depth + 1);
    }

    return;
  }

  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (DANGEROUS_OBJECT_KEYS.has(key)) {
      throw new ExtensionSecurityError(
        `Extension "${ownerName}" attempted to register forbidden key "${key}" in public config`,
      );
    }

    if (SENSITIVE_PUBLIC_CONFIG_KEY_PATTERN.test(key)) {
      throw new ExtensionSecurityError(
        `Extension "${ownerName}" attempted to expose sensitive key "${path}.${key}" in public config`,
      );
    }

    assertSafePublicConfigRecord(
      ownerName,
      (value as Record<string, unknown>)[key],
      `${path}.${key}`,
      depth + 1,
    );
  }
}

export function registerSafePublicConfig(
  store: Record<string, Record<string, unknown>>,
  ownerName: string,
  namespace: string,
  data: Record<string, unknown>,
  ledger: ExtensionResourceLedger,
): void {
  const key = namespace.trim();

  if (!key) {
    return;
  }

  if (DANGEROUS_OBJECT_KEYS.has(key)) {
    throw new ExtensionSecurityError(
      `Extension "${ownerName}" cannot use reserved public config namespace "${key}"`,
    );
  }

  assertSafePublicConfigRecord(ownerName, data, key);

  const previous = Object.hasOwn(store, key) ? { ...store[key] } : undefined;
  const target = Object.create(null) as Record<string, unknown>;

  if (previous) {
    Object.assign(target, previous);
  }

  Object.assign(target, data);
  store[key] = target;

  ledger.track(`publicConfig:${key}`, () => {
    if (previous !== undefined) {
      store[key] = previous;
    } else {
      delete store[key];
    }
  });
}
