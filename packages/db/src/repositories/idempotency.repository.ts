import type { IdempotencyRecordDTO, IdempotencyStatus } from "@zay/types";
import { and, eq, lt, or } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { withPersistenceErrors } from "../errors.js";
import { PersistenceError } from "../errors.js";
import { idempotencyKeys } from "../schemas/platform.js";

export interface AcquireIdempotencyInput {
  key: string;
  method: string;
  path: string;
  requestHash: string;
  ttlMs?: number;
  /** Reclaim abandoned `in_progress` locks older than this threshold (default: 60s). */
  inProgressTimeoutMs?: number;
}

export type AcquireIdempotencyResult =
  | { state: "acquired" }
  | { state: "replay"; record: IdempotencyRecordDTO }
  | { state: "in_progress"; record: IdempotencyRecordDTO }
  | { state: "mismatch"; record: IdempotencyRecordDTO };

export interface IdempotencyRepository {
  acquire(input: AcquireIdempotencyInput): Promise<AcquireIdempotencyResult>;
  complete(key: string, responseStatus: number, responseBody: unknown): Promise<void>;
  release(key: string): Promise<void>;
  purgeExpired?(before?: Date): Promise<number>;
}

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_IN_PROGRESS_TIMEOUT_MS = 60_000;

export class PostgresIdempotencyRepository implements IdempotencyRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  private toDTO(row: typeof idempotencyKeys.$inferSelect): IdempotencyRecordDTO {
    return {
      key: row.key,
      method: row.method,
      path: row.path,
      requestHash: row.requestHash,
      status: row.status as IdempotencyStatus,
      responseStatus: row.responseStatus ?? null,
      responseBody: row.responseBody ?? null,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
    };
  }

  async acquire(input: AcquireIdempotencyInput): Promise<AcquireIdempotencyResult> {
    return withPersistenceErrors(async () => {
      const now = new Date();
      const staleInProgressCutoff = new Date(
        now.getTime() - (input.inProgressTimeoutMs ?? DEFAULT_IN_PROGRESS_TIMEOUT_MS),
      );
      const expiresAt = new Date(now.getTime() + (input.ttlMs ?? DEFAULT_TTL_MS));

      // Reclaim only THIS key if it is expired or abandoned by a crashed worker
      await this.db
        .delete(idempotencyKeys)
        .where(
          and(
            eq(idempotencyKeys.key, input.key),
            or(
              lt(idempotencyKeys.expiresAt, now),
              and(
                eq(idempotencyKeys.status, "in_progress"),
                lt(idempotencyKeys.createdAt, staleInProgressCutoff),
              ),
            ),
          ),
        );

      for (let attempt = 0; attempt < 2; attempt += 1) {
        const inserted = await this.db
          .insert(idempotencyKeys)
          .values({
            key: input.key,
            method: input.method,
            path: input.path,
            requestHash: input.requestHash,
            status: "in_progress",
            expiresAt,
          })
          .onConflictDoNothing()
          .returning({ key: idempotencyKeys.key });

        if (inserted.length > 0) {
          return { state: "acquired" };
        }

        const rows = await this.db
          .select()
          .from(idempotencyKeys)
          .where(eq(idempotencyKeys.key, input.key))
          .limit(1);

        const existing = rows[0] ? this.toDTO(rows[0]) : null;

        if (!existing) {
          // Prior holder released the key between INSERT conflict and SELECT; retry insert
          continue;
        }

        if (
          existing.requestHash !== input.requestHash ||
          existing.method !== input.method ||
          existing.path !== input.path
        ) {
          return { state: "mismatch", record: existing };
        }

        if (existing.status === "completed") {
          return { state: "replay", record: existing };
        }

        return { state: "in_progress", record: existing };
      }

      throw new PersistenceError(
        `Failed to acquire idempotency lock for key "${input.key}" after retry.`,
        { code: "IDEMPOTENCY_LOCK_FAILED" },
      );
    });
  }

  async complete(key: string, responseStatus: number, responseBody: unknown): Promise<void> {
    await withPersistenceErrors(() =>
      this.db
        .update(idempotencyKeys)
        .set({
          status: "completed",
          responseStatus,
          responseBody,
        })
        .where(eq(idempotencyKeys.key, key)),
    );
  }

  async release(key: string): Promise<void> {
    await withPersistenceErrors(() =>
      this.db.delete(idempotencyKeys).where(eq(idempotencyKeys.key, key)),
    );
  }

  async purgeExpired(before = new Date()): Promise<number> {
    return withPersistenceErrors(async () => {
      const deleted = await this.db
        .delete(idempotencyKeys)
        .where(lt(idempotencyKeys.expiresAt, before))
        .returning({ key: idempotencyKeys.key });

      return deleted.length;
    });
  }
}
