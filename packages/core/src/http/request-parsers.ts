import { type PaginationParams, ZAY_ERROR_CODES } from "@zay/types";
import type { Context } from "hono";
import type { ZodType, ZodTypeDef } from "zod";
import { BadRequestError, ZayHttpError } from "./errors.js";

export const MUTATING_METHODS: ReadonlySet<string> = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export async function parseJsonBody<T = Record<string, unknown>>(
  context: Context,
  schema?: ZodType<T, ZodTypeDef, unknown>,
  options?: { allowEmpty?: boolean },
): Promise<T> {
  const rawBody = await readJsonPayload(context, Boolean(options?.allowEmpty));

  return schema ? schema.parse(rawBody) : (rawBody as T);
}

async function readJsonPayload(context: Context, allowEmpty: boolean): Promise<unknown> {
  const rawText = await context.req.text();

  if (!rawText.trim()) {
    if (allowEmpty) {
      return {};
    }

    throw new BadRequestError("Request body is empty", { code: ZAY_ERROR_CODES.INVALID_JSON });
  }

  const contentType = context.req.header("content-type")?.toLowerCase() ?? "";
  const isJsonContentType =
    contentType.includes("application/json") || contentType.includes("+json");

  if (!isJsonContentType) {
    throw new ZayHttpError(
      415,
      ZAY_ERROR_CODES.UNSUPPORTED_MEDIA_TYPE,
      "Content-Type must be application/json",
    );
  }

  try {
    return JSON.parse(rawText);
  } catch {
    throw new BadRequestError("Malformed JSON request body", {
      code: ZAY_ERROR_CODES.INVALID_JSON,
    });
  }
}

export interface ParsePaginationOptions {
  defaultLimit?: number;
  maxLimit?: number;
}

export function parsePagination(
  context: Context,
  options: ParsePaginationOptions = {},
): PaginationParams {
  const defaultLimit = options.defaultLimit ?? 20;
  const maxLimit = options.maxLimit ?? 100;

  const q = context.req.query("q")?.trim() || undefined;
  const status = context.req.query("status")?.trim() || undefined;
  const sort = context.req.query("sort")?.trim() || undefined;

  const direction = context.req.query("direction") === "desc" ? "desc" : "asc";

  const parsedLimit = Number(context.req.query("limit") ?? defaultLimit);
  const parsedOffset = Number(context.req.query("offset") ?? 0);

  const limit = Number.isFinite(parsedLimit)
    ? Math.min(maxLimit, Math.max(1, Math.floor(parsedLimit)))
    : defaultLimit;

  const offset = Number.isFinite(parsedOffset) ? Math.max(0, Math.floor(parsedOffset)) : 0;

  return {
    q,
    status,
    sort,
    direction,
    limit,
    offset,
  };
}

/**
 * Parses an ISO date (`YYYY-MM-DD`) or ISO timestamp query parameter into a `Date`.
 * Date-only values normalize to UTC start-of-day (`00:00:00.000Z`) or end-of-day
 * (`23:59:59.999Z`) depending on `boundary`. Returns `undefined` for empty or invalid values.
 */
export function parseDateQueryBoundary(
  rawValue: string | undefined,
  boundary: "start" | "end",
): Date | undefined {
  const trimmed = rawValue?.trim();

  if (!trimmed) {
    return undefined;
  }

  const timeSuffix = boundary === "end" ? "23:59:59.999" : "00:00:00.000";
  const normalized = DATE_ONLY_PATTERN.test(trimmed) ? `${trimmed}T${timeSuffix}Z` : trimmed;
  const parsed = new Date(normalized);

  if (Number.isNaN(parsed.getTime())) {
    return undefined;
  }

  return parsed;
}

export function parseDateRangeQuery(
  context: Context,
  prefix: "created" | "updated",
): { after?: Date; before?: Date } {
  return {
    after: parseDateQueryBoundary(context.req.query(`${prefix}_after`), "start"),
    before: parseDateQueryBoundary(context.req.query(`${prefix}_before`), "end"),
  };
}

export function matchesDateRange(
  value: string | Date | null | undefined,
  range: { after?: Date; before?: Date },
): boolean {
  if (!range.after && !range.before) {
    return true;
  }

  if (!value) {
    return false;
  }

  const timestamp = value instanceof Date ? value.getTime() : new Date(value).getTime();

  if (Number.isNaN(timestamp)) {
    return false;
  }

  if (range.after && timestamp < range.after.getTime()) {
    return false;
  }

  if (range.before && timestamp > range.before.getTime()) {
    return false;
  }

  return true;
}
