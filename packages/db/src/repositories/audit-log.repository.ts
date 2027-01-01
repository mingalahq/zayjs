import type {
  AuditActorType,
  AuditLogDTO,
  AuditResourceType,
  CreateAuditLogInput,
  ListAuditLogsParams,
} from "@zay/types";
import { and, count, desc, eq, gte, ilike, lte, or, type SQL } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { withPersistenceErrors } from "../errors.js";
import { generateEntityId } from "../id.js";
import { escapeLikePattern } from "../query-utils.js";
import { auditLogs } from "../schemas/platform.js";

export interface AuditLogRepository {
  append(input: CreateAuditLogInput): Promise<AuditLogDTO>;
  listPaginated(
    params: ListAuditLogsParams,
  ): Promise<{ items: AuditLogDTO[]; count: number; limit: number; offset: number }>;
}

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

function normalizeLimit(limit?: number): number {
  if (typeof limit !== "number" || !Number.isFinite(limit) || limit < 1) {
    return DEFAULT_LIMIT;
  }

  return Math.min(Math.floor(limit), MAX_LIMIT);
}

function normalizeOffset(offset?: number): number {
  if (typeof offset !== "number" || !Number.isFinite(offset) || offset < 0) {
    return 0;
  }

  return Math.floor(offset);
}

export class PostgresAuditLogRepository implements AuditLogRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  private toDTO(row: typeof auditLogs.$inferSelect): AuditLogDTO {
    return {
      id: row.id,
      actorId: row.actorId ?? null,
      actorEmail: row.actorEmail ?? null,
      actorType: row.actorType as AuditActorType,
      action: row.action,
      resourceType: row.resourceType as AuditResourceType,
      resourceId: row.resourceId,
      resourceLabel: row.resourceLabel ?? null,
      diff: row.diff ?? null,
      requestId: row.requestId ?? null,
      ipAddress: row.ipAddress ?? null,
      userAgent: row.userAgent ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async append(input: CreateAuditLogInput): Promise<AuditLogDTO> {
    const [row] = await withPersistenceErrors(() =>
      this.db
        .insert(auditLogs)
        .values({
          id: generateEntityId("aud"),
          actorId: input.actorId ?? null,
          actorEmail: input.actorEmail ?? null,
          actorType: input.actorType ?? "admin",
          action: input.action,
          resourceType: input.resourceType,
          resourceId: input.resourceId,
          resourceLabel: input.resourceLabel ?? null,
          diff: input.diff ?? null,
          requestId: input.requestId ?? null,
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
        })
        .returning(),
    );

    return this.toDTO(row!);
  }

  async listPaginated(
    params: ListAuditLogsParams,
  ): Promise<{ items: AuditLogDTO[]; count: number; limit: number; offset: number }> {
    const limit = normalizeLimit(params.limit);
    const offset = normalizeOffset(params.offset);
    const conditions: SQL[] = [];

    if (params.resourceType) {
      conditions.push(eq(auditLogs.resourceType, params.resourceType));
    }

    if (params.resourceId) {
      conditions.push(eq(auditLogs.resourceId, params.resourceId));
    }

    if (params.actorId) {
      conditions.push(eq(auditLogs.actorId, params.actorId));
    }

    if (params.action) {
      conditions.push(eq(auditLogs.action, params.action));
    }

    if (params.createdAfter) {
      const parsed = new Date(params.createdAfter);

      if (!Number.isNaN(parsed.getTime())) {
        conditions.push(gte(auditLogs.createdAt, parsed));
      }
    }

    if (params.createdBefore) {
      const parsed = new Date(params.createdBefore);

      if (!Number.isNaN(parsed.getTime())) {
        conditions.push(lte(auditLogs.createdAt, parsed));
      }
    }

    if (params.q && params.q.trim().length > 0) {
      const pattern = `%${escapeLikePattern(params.q.trim())}%`;
      const searchCond = or(
        ilike(auditLogs.action, pattern),
        ilike(auditLogs.actorEmail, pattern),
        ilike(auditLogs.resourceId, pattern),
        ilike(auditLogs.resourceLabel, pattern),
      );

      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [countRows, rows] = await Promise.all([
      this.db.select({ total: count() }).from(auditLogs).where(whereClause),
      this.db
        .select()
        .from(auditLogs)
        .where(whereClause)
        .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
        .limit(limit)
        .offset(offset),
    ]);

    return {
      items: rows.map((row) => this.toDTO(row)),
      count: Number(countRows[0]?.total ?? 0),
      limit,
      offset,
    };
  }
}

function matchesAuditLogFilter(
  entry: AuditLogDTO,
  params: ListAuditLogsParams,
  qLower: string,
  afterMs: number,
  beforeMs: number,
): boolean {
  if (params.resourceType && entry.resourceType !== params.resourceType) {
    return false;
  }

  if (params.resourceId && entry.resourceId !== params.resourceId) {
    return false;
  }

  if (params.actorId && entry.actorId !== params.actorId) {
    return false;
  }

  if (params.action && entry.action !== params.action) {
    return false;
  }

  const createdMs = Date.parse(entry.createdAt);

  if (!Number.isNaN(afterMs) && createdMs < afterMs) {
    return false;
  }

  if (!Number.isNaN(beforeMs) && createdMs > beforeMs) {
    return false;
  }

  if (qLower.length === 0) {
    return true;
  }

  const haystacks = [
    entry.action,
    entry.actorEmail ?? "",
    entry.resourceId,
    entry.resourceLabel ?? "",
  ];

  return haystacks.some((v) => v.toLowerCase().includes(qLower));
}

export class InMemoryAuditLogRepository implements AuditLogRepository {
  private readonly rows: AuditLogDTO[] = [];

  async append(input: CreateAuditLogInput): Promise<AuditLogDTO> {
    const entry: AuditLogDTO = {
      id: generateEntityId("aud"),
      actorId: input.actorId ?? null,
      actorEmail: input.actorEmail ?? null,
      actorType: input.actorType ?? "admin",
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      resourceLabel: input.resourceLabel ?? null,
      diff: input.diff ?? null,
      requestId: input.requestId ?? null,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      createdAt: new Date().toISOString(),
    };

    this.rows.unshift(entry);
    return entry;
  }

  async listPaginated(
    params: ListAuditLogsParams,
  ): Promise<{ items: AuditLogDTO[]; count: number; limit: number; offset: number }> {
    const limit = normalizeLimit(params.limit);
    const offset = normalizeOffset(params.offset);
    const qLower = params.q?.trim().toLowerCase() ?? "";
    const afterMs = params.createdAfter ? Date.parse(params.createdAfter) : Number.NaN;
    const beforeMs = params.createdBefore ? Date.parse(params.createdBefore) : Number.NaN;

    const filtered = this.rows.filter((entry) =>
      matchesAuditLogFilter(entry, params, qLower, afterMs, beforeMs),
    );

    return {
      items: filtered.slice(offset, offset + limit),
      count: filtered.length,
      limit,
      offset,
    };
  }
}
