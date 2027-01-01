import { createHash } from "node:crypto";
import type { IdempotencyRepository } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import { HTTP_HEADERS, MAX_IDEMPOTENCY_KEY_LENGTH, ZAY_ERROR_CODES } from "@zay/types";
import type { Context, MiddlewareHandler } from "hono";
import type { ContentfulStatusCode, StatusCode } from "hono/utils/http-status";
import { resolveClientIp } from "#http/middleware/rate-limit";
import { MUTATING_METHODS } from "#http/utils";
import { logNonCriticalError } from "#kernel/logger";
import type { ZayHonoEnv } from "#rbac/middleware";

const EMPTY_BODY_STATUSES = new Set([204, 205, 304]);
const PRESERVED_RESPONSE_HEADERS = ["content-type", "location", "etag", "cache-control"] as const;

interface StoredIdempotencyEnvelope {
  __zayIdempotencyEnvelope: true;
  body: unknown;
  headers: Record<string, string>;
}

function isStoredEnvelope(value: unknown): value is StoredIdempotencyEnvelope {
  return (
    typeof value === "object" &&
    value !== null &&
    "__zayIdempotencyEnvelope" in value &&
    (value as { __zayIdempotencyEnvelope?: unknown }).__zayIdempotencyEnvelope === true
  );
}

function normalizeQueryString(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const entries = Array.from(parsed.searchParams.entries()).sort(([aKey, aVal], [bKey, bVal]) =>
      aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey),
    );

    return new URLSearchParams(entries).toString();
  } catch {
    return "";
  }
}

function resolveScopedIdempotencyKey(
  c: Context<ZayHonoEnv>,
  rawKey: string,
  trustProxy: boolean | number = false,
): string {
  const principal = c.get("principal") as { id?: string } | null | undefined;
  const authUser = c.get("authUser") as { id?: string } | null | undefined;
  const apiKey = c.get("apiKey") as { id?: string } | null | undefined;

  let actorPrefix: string;

  if (principal?.id) {
    actorPrefix = `admin:${principal.id}`;
  } else if (authUser?.id) {
    actorPrefix = `customer:${authUser.id}`;
  } else if (apiKey?.id) {
    actorPrefix = `apikey:${apiKey.id}`;
  } else {
    const clientIp = resolveClientIp(c, trustProxy);
    const anonScope = createHash("sha256")
      .update(`${c.req.path}:${clientIp}`)
      .digest("hex")
      .slice(0, 16);
    actorPrefix = `anon:${anonScope}`;
  }

  const scoped = `${actorPrefix}:${rawKey}`;

  if (scoped.length <= 255) {
    return scoped;
  }

  const digest = createHash("sha256").update(scoped).digest("hex");

  return `${actorPrefix.slice(0, 64)}:${digest}`;
}

export interface IdempotencyMiddlewareOptions {
  /** Reclaim abandoned `in_progress` locks older than this threshold (default: 60s). */
  inProgressTimeoutMs?: number;
  /** Reverse-proxy hop trust configuration for anonymous client IP scoping. */
  trustProxy?: boolean | number;
}

/**
 * Idempotency-Key middleware for mutating commerce endpoints.
 * Activates only when the `Idempotency-Key` header is supplied.
 */
const NON_CACHEABLE_CREDENTIAL_PATHS = new Set([
  "/admin/api-keys",
  "/admin/invites",
  "/admin/webhooks",
]);

function replayStoredResponse(
  c: Context<ZayHonoEnv>,
  record: { responseStatus?: number | null; responseBody?: unknown },
): Response {
  c.header(HTTP_HEADERS.IDEMPOTENCY_REPLAYED, "true");
  const status = (record.responseStatus ?? 200) as StatusCode;
  const rawStored = record.responseBody;
  const replayBody = isStoredEnvelope(rawStored) ? rawStored.body : rawStored;
  const replayHeaders = isStoredEnvelope(rawStored) ? (rawStored.headers ?? {}) : {};

  for (const [headerName, headerValue] of Object.entries(replayHeaders)) {
    if (headerName.toLowerCase() !== "content-type") {
      c.header(headerName, headerValue);
    }
  }

  if (EMPTY_BODY_STATUSES.has(status) || replayBody === null || replayBody === undefined) {
    return c.body(null, status);
  }

  return c.json(replayBody, status as ContentfulStatusCode);
}

async function buildIdempotencyEnvelope(
  c: Context<ZayHonoEnv>,
  status: number,
): Promise<StoredIdempotencyEnvelope> {
  const capturedHeaders: Record<string, string> = {};

  for (const name of PRESERVED_RESPONSE_HEADERS) {
    const headerValue = c.res.headers.get(name);

    if (headerValue) {
      capturedHeaders[name] = headerValue;
    }
  }

  let responseBody: unknown = null;
  const contentType = c.res.headers.get("content-type") ?? "";

  if (!EMPTY_BODY_STATUSES.has(status) && contentType.includes("application/json")) {
    responseBody = await c.res
      .clone()
      .json()
      .catch(() => null);
  }

  return {
    __zayIdempotencyEnvelope: true,
    body: responseBody,
    headers: capturedHeaders,
  };
}

function resolvePreExistingIdempotencyResponse(
  c: Context<ZayHonoEnv>,
  acquired: Awaited<ReturnType<IdempotencyRepository["acquire"]>>,
): Response | null {
  if (acquired.state === "mismatch") {
    return respond.error(c, {
      status: 409,
      code: ZAY_ERROR_CODES.IDEMPOTENCY_KEY_MISMATCH,
      message: "Idempotency-Key was already used with a different request payload.",
    });
  }

  if (acquired.state === "in_progress") {
    return respond.error(c, {
      status: 409,
      code: ZAY_ERROR_CODES.IDEMPOTENCY_IN_PROGRESS,
      message: "A request with this Idempotency-Key is currently being processed.",
    });
  }

  if (acquired.state === "replay") {
    return replayStoredResponse(c, acquired.record);
  }

  return null;
}

export function createIdempotencyMiddleware(
  repo: IdempotencyRepository,
  options: IdempotencyMiddlewareOptions = {},
): MiddlewareHandler<ZayHonoEnv> {
  return async (c, next) => {
    const normalizedPath = c.req.path.replace(/\/+$/, "") || "/";
    const rawKey = c.req.header(HTTP_HEADERS.IDEMPOTENCY_KEY)?.trim();

    if (
      !MUTATING_METHODS.has(c.req.method) ||
      NON_CACHEABLE_CREDENTIAL_PATHS.has(normalizedPath) ||
      !rawKey
    ) {
      await next();
      return;
    }

    if (rawKey.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
      return respond.error(c, {
        status: 400,
        code: ZAY_ERROR_CODES.INVALID_IDEMPOTENCY_KEY,
        message: `${HTTP_HEADERS.IDEMPOTENCY_KEY} header must be ${MAX_IDEMPOTENCY_KEY_LENGTH} characters or fewer.`,
      });
    }

    const bodyText = await c.req.raw
      .clone()
      .text()
      .catch(() => "");
    const normalizedQuery = normalizeQueryString(c.req.url);
    const requestHash = createHash("sha256")
      .update(`${c.req.method}:${c.req.path}?${normalizedQuery}:${bodyText}`)
      .digest("hex");
    const storageKey = resolveScopedIdempotencyKey(c, rawKey, options.trustProxy ?? false);
    const acquired = await repo.acquire({
      key: storageKey,
      method: c.req.method,
      path: c.req.path,
      requestHash,
      inProgressTimeoutMs: options.inProgressTimeoutMs,
    });
    const earlyResponse = resolvePreExistingIdempotencyResponse(c, acquired);

    if (earlyResponse) {
      return earlyResponse;
    }

    let handlerCompleted = false;

    try {
      await next();
      handlerCompleted = true;
      const status = c.res.status;

      if (status >= 500) {
        await repo.release(storageKey);
        return;
      }

      const envelope = await buildIdempotencyEnvelope(c, status);

      // Do not release the lock if persisting the completed response fails after the handler committed
      try {
        await repo.complete(storageKey, status, envelope);
      } catch (completeErr) {
        logNonCriticalError("idempotency:complete", completeErr);
      }
    } catch (err) {
      if (!handlerCompleted) {
        await repo.release(storageKey);
      }

      throw err;
    }
  };
}
