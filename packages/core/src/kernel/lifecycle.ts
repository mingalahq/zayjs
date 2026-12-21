import type {
  ExtensionKind,
  ExtensionLifecyclePhase,
  ExtensionLifecycleState,
  RollbackFailure,
} from "./types.js";

export const LIFECYCLE_PHASE_ORDER: readonly ExtensionLifecyclePhase[] = [
  "resolve",
  "validate",
  "prepare",
  "register",
  "initialize",
  "ready",
  "shutdown",
] as const;

export class ExtensionCollisionError extends Error {
  readonly resourceKind: "route" | "permission" | "service" | "link";
  readonly resourceKey: string;
  readonly existingOwner: string;
  readonly attemptedOwner: string;

  constructor(params: {
    resourceKind: "route" | "permission" | "service" | "link";
    resourceKey: string;
    existingOwner: string;
    attemptedOwner: string;
  }) {
    super(
      `[ExtensionLifecycle] ${params.resourceKind} collision on "${params.resourceKey}": already owned by "${params.existingOwner}", cannot be claimed by "${params.attemptedOwner}"`,
    );
    this.name = "ExtensionCollisionError";
    this.resourceKind = params.resourceKind;
    this.resourceKey = params.resourceKey;
    this.existingOwner = params.existingOwner;
    this.attemptedOwner = params.attemptedOwner;
  }
}

/**
 * Tracks all resources acquired by a single module or plugin and unwinds them
 * in strict LIFO order if any lifecycle phase fails or during shutdown.
 */
export class ExtensionResourceLedger {
  private readonly cleanups: Array<{ label: string; rollback: () => void | Promise<void> }> = [];

  constructor(readonly owner: string) {}

  track(label: string, rollback: () => void | Promise<void>): void {
    this.cleanups.push({ label, rollback });
  }

  get size(): number {
    return this.cleanups.length;
  }

  async rollbackAll(): Promise<RollbackFailure[]> {
    const failures: RollbackFailure[] = [];

    while (this.cleanups.length > 0) {
      const entry = this.cleanups.pop()!;

      try {
        await entry.rollback();
      } catch (error) {
        failures.push({ label: entry.label, error });
      }
    }

    return failures;
  }
}

const RESERVED_ADMIN_PREFIXES = new Set([
  "/kernel",
  "/products",
  "/collections",
  "/categories",
  "/orders",
  "/draft-orders",
  "/customers",
  "/inventory-items",
  "/stock-locations",
  "/regions",
  "/shipping-options",
  "/tax-regions",
  "/promotions",
  "/campaigns",
  "/price-lists",
  "/sales-channels",
  "/api-keys",
  "/store",
  "/rbac",
  "/users",
  "/invites",
  "/webhooks",
  "/queues",
  "/audit-logs",
  "/uploads",
  "/workflows",
  "/return-reasons",
  "/refund-reasons",
]);

const RESERVED_STORE_PREFIXES = new Set([
  "/products",
  "/collections",
  "/categories",
  "/search",
  "/carts",
  "/orders",
  "/customers",
  "/regions",
  "/shipping-options",
  "/payment-providers",
  "/webhooks",
  "/store",
]);

function pathsOverlap(a: string, b: string): boolean {
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

/**
 * Unified lifecycle tracker and collision guard shared across `ModuleLoader`
 * and `PluginLoader`.
 */
export class ExtensionLifecycleTracker {
  private readonly states = new Map<string, ExtensionLifecycleState>();
  private readonly claimedRoutes = new Map<string, string>();

  setPhase(name: string, kind: ExtensionKind, phase: ExtensionLifecyclePhase): void {
    this.states.set(`${kind}:${name}`, {
      name,
      kind,
      phase,
      updatedAt: new Date().toISOString(),
    });
  }

  getPhase(name: string, kind: ExtensionKind): ExtensionLifecyclePhase | undefined {
    return this.states.get(`${kind}:${name}`)?.phase;
  }

  listStates(): ExtensionLifecycleState[] {
    return Array.from(this.states.values());
  }

  claimRoute(scope: "store" | "admin", normalizedPrefix: string, owner: string): void {
    if (normalizedPrefix === "/") {
      throw new ExtensionCollisionError({
        resourceKind: "route",
        resourceKey: `${scope}:/`,
        existingOwner: "@zay/core",
        attemptedOwner: owner,
      });
    }

    const reserved = scope === "admin" ? RESERVED_ADMIN_PREFIXES : RESERVED_STORE_PREFIXES;

    for (const corePrefix of reserved) {
      if (pathsOverlap(normalizedPrefix, corePrefix)) {
        throw new ExtensionCollisionError({
          resourceKind: "route",
          resourceKey: `${scope}:${normalizedPrefix}`,
          existingOwner: "@zay/core",
          attemptedOwner: owner,
        });
      }
    }

    const prefixScope = `${scope}:`;

    for (const [claimedKey, existingOwner] of this.claimedRoutes.entries()) {
      if (!claimedKey.startsWith(prefixScope)) {
        continue;
      }

      const claimedPath = claimedKey.slice(prefixScope.length);

      if (pathsOverlap(normalizedPrefix, claimedPath) && existingOwner !== owner) {
        throw new ExtensionCollisionError({
          resourceKind: "route",
          resourceKey: `${scope}:${normalizedPrefix}`,
          existingOwner,
          attemptedOwner: owner,
        });
      }
    }

    this.claimedRoutes.set(`${scope}:${normalizedPrefix}`, owner);
  }

  releaseRoute(scope: "store" | "admin", normalizedPrefix: string, owner: string): void {
    const key = `${scope}:${normalizedPrefix}`;

    if (this.claimedRoutes.get(key) === owner) {
      this.claimedRoutes.delete(key);
    }
  }

  releaseOwner(owner: string): void {
    for (const [key, existing] of this.claimedRoutes.entries()) {
      if (existing === owner) {
        this.claimedRoutes.delete(key);
      }
    }
  }
}
