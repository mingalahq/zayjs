export type ExtensionKind = "module" | "plugin";

export type ExtensionLifecyclePhase =
  | "resolve"
  | "validate"
  | "prepare"
  | "register"
  | "initialize"
  | "ready"
  | "shutdown";

export const LIFECYCLE_PHASE_ORDER: readonly ExtensionLifecyclePhase[] = [
  "resolve",
  "validate",
  "prepare",
  "register",
  "initialize",
  "ready",
  "shutdown",
] as const;

export interface RollbackFailure {
  label: string;
  error: unknown;
}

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

export interface ExtensionLifecycleState {
  name: string;
  kind: ExtensionKind;
  phase: ExtensionLifecyclePhase;
  updatedAt: string;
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
    const key = `${scope}:${normalizedPrefix}`;
    const existing = this.claimedRoutes.get(key);

    if (existing && existing !== owner) {
      throw new ExtensionCollisionError({
        resourceKind: "route",
        resourceKey: key,
        existingOwner: existing,
        attemptedOwner: owner,
      });
    }

    this.claimedRoutes.set(key, owner);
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
