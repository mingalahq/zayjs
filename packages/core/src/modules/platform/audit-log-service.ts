import { loadEnv } from "@zay/config";
import type { AuditLogRepository } from "@zay/db/internal";
import type {
  AuditActorType,
  AuditFieldChange,
  AuditLogDiff,
  AuditLogDTO,
  CreateAuditLogInput,
  ListAuditLogsParams,
} from "@zay/types";
import type { Context } from "hono";
import { resolveClientIp } from "#http/middleware/rate-limit";
import { zayLogger } from "#kernel/logger";
import type { ZayHonoEnv } from "#rbac/middleware";

const DEFAULT_REDACTED_KEYS = new Set([
  "token",
  "secret",
  "password",
  "passwordHash",
  "password_hash",
  "hash",
  "apiKey",
  "api_key",
  "privateKey",
  "private_key",
  "accessToken",
  "refreshToken",
]);

function isSensitiveKey(key: string, extraRedacted?: ReadonlySet<string>): boolean {
  if (DEFAULT_REDACTED_KEYS.has(key) || extraRedacted?.has(key)) {
    return true;
  }

  const lower = key.toLowerCase();
  return (
    lower.includes("secret") ||
    lower.includes("password") ||
    lower.includes("token") ||
    lower.includes("private_key") ||
    lower.includes("privatekey")
  );
}

function sanitizeValue(key: string, value: unknown, extraRedacted?: ReadonlySet<string>): unknown {
  if (isSensitiveKey(key, extraRedacted)) {
    return value === null || value === undefined ? value : "[REDACTED]";
  }

  if (Array.isArray(value)) {
    return value.map((item) =>
      item && typeof item === "object" && !Array.isArray(item)
        ? sanitizeRecord(item as Record<string, unknown>, extraRedacted)
        : item,
    );
  }

  if (value && typeof value === "object") {
    return sanitizeRecord(value as Record<string, unknown>, extraRedacted);
  }

  return value;
}

export function sanitizeRecord(
  record: Record<string, unknown>,
  extraRedacted?: ReadonlySet<string>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(record)) {
    result[key] = sanitizeValue(key, value, extraRedacted);
  }

  return result;
}

function stableEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }

  if (typeof a !== typeof b || a === null || b === null) {
    return false;
  }

  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return false;
    }

    return a.every((value, index) => stableEqual(value, b[index]));
  }

  if (typeof a === "object" && typeof b === "object") {
    const aKeys = Object.keys(a as Record<string, unknown>).sort();
    const bKeys = Object.keys(b as Record<string, unknown>).sort();

    if (aKeys.length !== bKeys.length) {
      return false;
    }

    return aKeys.every(
      (key, idx) =>
        key === bKeys[idx] &&
        stableEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    );
  }

  return false;
}

/**
 * Computes a field-level diff between `before` and `after` snapshots.
 * Unchanged fields are omitted, and sensitive keys (tokens, secrets, passwords)
 * are automatically redacted so credentials never leak into audit logs.
 */
export function computeFieldDiff(
  before: object | null | undefined,
  after: object | null | undefined,
  options?: {
    ignoreKeys?: ReadonlyArray<string>;
    redactKeys?: ReadonlyArray<string>;
    metadata?: Record<string, unknown>;
  },
): AuditLogDiff {
  const ignore = new Set(
    options?.ignoreKeys ?? ["updatedAt", "updated_at", "createdAt", "created_at"],
  );
  const extraRedacted = options?.redactKeys ? new Set(options.redactKeys) : undefined;
  const beforeObj = (before ?? {}) as Record<string, unknown>;
  const afterObj = (after ?? {}) as Record<string, unknown>;
  const keys = new Set([...Object.keys(beforeObj), ...Object.keys(afterObj)]);
  const changes: Record<string, AuditFieldChange> = {};

  for (const key of keys) {
    if (ignore.has(key)) {
      continue;
    }

    const fromVal = beforeObj[key];
    const toVal = afterObj[key];

    if (stableEqual(fromVal, toVal)) {
      continue;
    }

    changes[key] = {
      from: fromVal === undefined ? null : sanitizeValue(key, fromVal, extraRedacted),
      to: toVal === undefined ? null : sanitizeValue(key, toVal, extraRedacted),
    };
  }

  const diff: AuditLogDiff = { changes };

  if (options?.metadata && Object.keys(options.metadata).length > 0) {
    diff.metadata = sanitizeRecord(options.metadata, extraRedacted);
  }

  return diff;
}

export interface AuditActorContext {
  actorId: string | null;
  actorEmail: string | null;
  actorType: AuditActorType;
  requestId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
}

export function extractAuditActor(c: Context<ZayHonoEnv>): AuditActorContext {
  const requestId = c.get("requestId") ?? null;
  const ipAddress = resolveClientIp(c, loadEnv().trustProxy);
  const rawUa = c.req.header("user-agent")?.trim();
  const userAgent = rawUa ? rawUa.slice(0, 512) : null;
  const apiKey = c.get("apiKey");

  if (apiKey) {
    return {
      actorId: apiKey.id,
      actorEmail: apiKey.title,
      actorType: "api_key",
      requestId,
      ipAddress,
      userAgent,
    };
  }

  const authUser = c.get("authUser");
  const principal = c.get("principal");

  if (authUser || principal) {
    return {
      actorId: authUser?.id ?? principal?.id ?? null,
      actorEmail: authUser?.email ?? principal?.email ?? null,
      actorType: "admin",
      requestId,
      ipAddress,
      userAgent,
    };
  }

  return {
    actorId: null,
    actorEmail: null,
    actorType: "system",
    requestId,
    ipAddress,
    userAgent,
  };
}

export class AuditLogService {
  constructor(private readonly repo: AuditLogRepository) {}

  record(input: CreateAuditLogInput): Promise<AuditLogDTO> {
    return this.repo.append(input);
  }

  async recordFromContext(
    c: Context<ZayHonoEnv>,
    entry: Omit<
      CreateAuditLogInput,
      "actorId" | "actorEmail" | "actorType" | "requestId" | "ipAddress" | "userAgent"
    >,
  ): Promise<AuditLogDTO | null> {
    const actor = extractAuditActor(c);

    try {
      return await this.repo.append({
        ...actor,
        ...entry,
      });
    } catch (err) {
      zayLogger.error("[zay:audit] Failed to persist audit log entry:", {
        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId,
        actorId: actor.actorId,
        requestId: actor.requestId,
        err,
      });
      return null;
    }
  }

  listPaginated(
    params: ListAuditLogsParams,
  ): Promise<{ items: AuditLogDTO[]; count: number; limit: number; offset: number }> {
    return this.repo.listPaginated(params);
  }
}
