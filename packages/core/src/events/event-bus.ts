import type { EventBusLike, EventSubscriber, ZayEventMap } from "@zay/types";
import { defaultLogger, type ZayLogger } from "#kernel/logger";

export class InMemoryEventBus implements EventBusLike {
  private readonly listeners = new Map<string, Set<EventSubscriber<unknown>>>();
  protected readonly logger: ZayLogger;

  constructor(logger: ZayLogger = defaultLogger) {
    this.logger = logger;
  }

  subscribe<K extends keyof ZayEventMap>(
    event: K,
    handler: EventSubscriber<ZayEventMap[K]>,
  ): () => void {
    const key = String(event);
    const set = this.listeners.get(key) ?? new Set();
    const wrapped = handler as EventSubscriber<unknown>;
    set.add(wrapped);
    this.listeners.set(key, set);

    return () => {
      set.delete(wrapped);
    };
  }

  async emit<K extends keyof ZayEventMap>(event: K, payload: ZayEventMap[K]): Promise<void> {
    const key = String(event);
    const exact = this.listeners.get(key) ?? new Set();
    const wildcard = this.listeners.get("*") ?? new Set();
    const all = [...exact, ...wildcard];

    const meta = {
      event: key,
      timestamp: new Date().toISOString(),
    };

    const settled = await Promise.allSettled(
      all.map((listener) => Promise.resolve(listener(payload, meta))),
    );

    for (const result of settled) {
      if (result.status === "rejected") {
        this.logger.error(`[zay:events] Subscriber failed for "${key}":`, result.reason);
      }
    }
  }
}
