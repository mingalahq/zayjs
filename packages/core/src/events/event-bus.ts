import type { EventBusLike, EventSubscriber, ZayEventMap } from "@zay/types";
import { type ZayLogger, zayLogger } from "#kernel/logger";

const DEFAULT_SUBSCRIBER_TIMEOUT_MS = 10_000;

function cloneEventPayload<T>(payload: T): T {
  if (payload === null || payload === undefined || typeof payload !== "object") {
    return payload;
  }

  try {
    return structuredClone(payload);
  } catch {
    return payload;
  }
}

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Event subscriber timed out after ${timeoutMs}ms`));
        }, timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export class InMemoryEventBus implements EventBusLike {
  private readonly listeners = new Map<string, Set<EventSubscriber<unknown>>>();
  protected readonly logger: ZayLogger;
  private readonly subscriberTimeoutMs: number;

  constructor(logger: ZayLogger = zayLogger, subscriberTimeoutMs = DEFAULT_SUBSCRIBER_TIMEOUT_MS) {
    this.logger = logger;
    this.subscriberTimeoutMs = subscriberTimeoutMs;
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
      all.map((listener) =>
        runWithTimeout(
          Promise.resolve().then(() => listener(cloneEventPayload(payload), { ...meta })),
          this.subscriberTimeoutMs,
        ),
      ),
    );

    for (const result of settled) {
      if (result.status === "rejected") {
        this.logger.error("[Events] Failed to execute event subscriber", {
          eventName: key,
          error: result.reason,
        });
      }
    }
  }
}
