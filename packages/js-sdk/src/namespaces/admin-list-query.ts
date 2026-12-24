import type { ZayRequestOptions } from "../types.js";

export type AdminListQuery = {
  q?: string;
  sort?: string;
  direction?: "asc" | "desc";
};

/**
 * Supports both `list(params, options)` and the older `list(options)` call style by detecting
 * request-option keys on the first argument.
 */
export function getListQuery(
  paramsOrOptions: AdminListQuery | ZayRequestOptions,
  options?: ZayRequestOptions,
): { params: AdminListQuery; options?: ZayRequestOptions } {
  const isRequestOptions = (
    value: AdminListQuery | ZayRequestOptions,
  ): value is ZayRequestOptions =>
    "headers" in value ||
    "query" in value ||
    "signal" in value ||
    "timeoutMs" in value ||
    "cache" in value ||
    "idempotencyKey" in value;

  if (isRequestOptions(paramsOrOptions)) {
    return { params: {}, options: paramsOrOptions };
  }

  return { params: paramsOrOptions, options };
}
