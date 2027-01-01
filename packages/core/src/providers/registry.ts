import type { ProviderKind, ProviderMap, ProviderRegistryLike, ZayProviderBase } from "@zay/types";

export class ProviderRegistryError extends Error {
  readonly code: string;

  constructor(message: string, options?: { code?: string; cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = new.target.name;
    this.code = options?.code ?? "PROVIDER_REGISTRY_ERROR";
  }
}

export class DuplicateProviderRegistrationError extends ProviderRegistryError {
  readonly kind: ProviderKind;
  readonly providerId: string;

  constructor(kind: ProviderKind, providerId: string) {
    super(
      `Provider "${providerId}" is already registered for kind "${kind}". Use replace() to override an existing provider explicitly.`,
      { code: "DUPLICATE_PROVIDER_REGISTRATION" },
    );
    this.kind = kind;
    this.providerId = providerId;
  }
}

const VALID_PROVIDER_ID_REGEX = /^[a-z0-9][a-z0-9_-]{0,63}$/;

const REQUIRED_PROVIDER_METHODS: Record<ProviderKind, readonly string[]> = {
  payment: ["authorize", "capture", "refund", "cancel", "getStatus"],
  fulfillment: ["calculateRate", "createShipment", "cancelShipment"],
  tax: ["calculateTaxLines"],
  storage: ["upload", "delete"],
  notification: ["send"],
  search: ["indexDocuments", "deleteDocuments", "search"],
};

function validateProviderContract<K extends ProviderKind>(kind: K, provider: ProviderMap[K]): void {
  if (!provider || typeof provider !== "object") {
    throw new ProviderRegistryError(`Invalid "${kind}" provider: expected an object`);
  }

  if (typeof provider.id !== "string" || !VALID_PROVIDER_ID_REGEX.test(provider.id)) {
    throw new ProviderRegistryError(
      `Invalid "${kind}" provider ID "${String(provider.id)}": must match ${VALID_PROVIDER_ID_REGEX.source}`,
    );
  }

  const record = provider as unknown as Record<string, unknown>;

  for (const methodName of REQUIRED_PROVIDER_METHODS[kind]) {
    if (typeof record[methodName] !== "function") {
      throw new ProviderRegistryError(
        `Invalid "${kind}" provider "${provider.id}": missing required method "${methodName}()"`,
      );
    }
  }
}

export class ProviderRegistry implements ProviderRegistryLike {
  private readonly registries: {
    [K in ProviderKind]: Map<string, ProviderMap[K]>;
  } = {
    payment: new Map(),
    fulfillment: new Map(),
    tax: new Map(),
    storage: new Map(),
    notification: new Map(),
    search: new Map(),
  };

  private readonly defaults: Partial<Record<ProviderKind, string>> = {};

  register<K extends ProviderKind>(kind: K, provider: ProviderMap[K]): void {
    validateProviderContract(kind, provider);

    if (this.registries[kind].has(provider.id)) {
      throw new DuplicateProviderRegistrationError(kind, provider.id);
    }

    this.registries[kind].set(provider.id, provider);

    if (!this.defaults[kind]) {
      this.defaults[kind] = provider.id;
    }
  }

  replace<K extends ProviderKind>(kind: K, provider: ProviderMap[K]): ProviderMap[K] | undefined {
    validateProviderContract(kind, provider);

    const previous = this.registries[kind].get(provider.id);
    this.registries[kind].set(provider.id, provider);

    if (!this.defaults[kind]) {
      this.defaults[kind] = provider.id;
    }

    return previous;
  }

  unregister<K extends ProviderKind>(kind: K, id: string): boolean {
    const map = this.registries[kind];
    const removed = map.delete(id);

    if (removed && this.defaults[kind] === id) {
      const next = map.keys().next();

      if (!next.done) {
        this.defaults[kind] = next.value;
      } else {
        delete this.defaults[kind];
      }
    }

    return removed;
  }

  getDefaultId<K extends ProviderKind>(kind: K): string | undefined {
    return this.defaults[kind];
  }

  has<K extends ProviderKind>(kind: K, id: string): boolean {
    return this.registries[kind].has(id);
  }

  setDefault<K extends ProviderKind>(kind: K, id: string): void {
    if (!this.registries[kind].has(id)) {
      throw new ProviderRegistryError(
        `Cannot set default "${kind}" provider to "${id}": provider is not registered`,
      );
    }

    this.defaults[kind] = id;
  }

  get<K extends ProviderKind>(kind: K, id?: string): ProviderMap[K] {
    const resolvedId = id ?? this.defaults[kind];

    if (!resolvedId) {
      throw new ProviderRegistryError(`No "${kind}" provider is registered`);
    }

    const provider = this.registries[kind].get(resolvedId);

    if (!provider) {
      throw new ProviderRegistryError(`Provider "${resolvedId}" not found for kind "${kind}"`);
    }

    return provider;
  }

  /**
   * Resolves a notification provider declaring support for `channel` (e.g. `"email"`, `"sms"`, `"push"`).
   * Falls back to the default notification provider when no channel-specific provider is registered.
   */
  getNotificationByChannel(channel: string): ProviderMap["notification"] {
    const normalized = channel.trim().toLowerCase();
    const defaultId = this.defaults.notification;

    if (defaultId) {
      const defaultProvider = this.registries.notification.get(defaultId);

      if (defaultProvider?.channels?.some((ch) => ch.trim().toLowerCase() === normalized)) {
        return defaultProvider;
      }
    }

    for (const provider of this.registries.notification.values()) {
      if (provider.channels?.some((ch) => ch.trim().toLowerCase() === normalized)) {
        return provider;
      }
    }

    return this.get("notification");
  }

  list(): Record<ProviderKind, string[]> {
    return {
      payment: Array.from(this.registries.payment.keys()),
      fulfillment: Array.from(this.registries.fulfillment.keys()),
      tax: Array.from(this.registries.tax.keys()),
      storage: Array.from(this.registries.storage.keys()),
      notification: Array.from(this.registries.notification.keys()),
      search: Array.from(this.registries.search.keys()),
    };
  }

  listWithDefaults<K extends ProviderKind>(kind: K): Array<{ id: string; isDefault: boolean }> {
    const defaultId = this.defaults[kind];
    return Array.from(this.registries[kind].keys()).map((id) => ({
      id,
      isDefault: id === defaultId,
    }));
  }

  async healthCheckAll(): Promise<void> {
    const failures: string[] = [];

    for (const kind of Object.keys(this.registries) as ProviderKind[]) {
      const map = this.registries[kind] as Map<string, ZayProviderBase>;

      for (const [id, provider] of map.entries()) {
        if (typeof provider.healthCheck === "function") {
          try {
            await provider.healthCheck();
          } catch (err) {
            failures.push(`${kind}:${id}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
      }
    }

    if (failures.length > 0) {
      throw new ProviderRegistryError(`Provider health check failed: ${failures.join("; ")}`);
    }
  }

  async shutdownAll(): Promise<void> {
    const failures: string[] = [];
    const kinds = (Object.keys(this.registries) as ProviderKind[]).reverse();

    for (const kind of kinds) {
      const map = this.registries[kind] as Map<string, ZayProviderBase>;
      const entries = Array.from(map.entries()).reverse();

      for (const [id, provider] of entries) {
        if (typeof provider.shutdown === "function") {
          try {
            await provider.shutdown();
          } catch (err) {
            failures.push(`${kind}:${id}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
      }
    }

    if (failures.length > 0) {
      throw new ProviderRegistryError(`Provider shutdown errors: ${failures.join("; ")}`);
    }
  }
}
