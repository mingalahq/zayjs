import type { RemoteQueryPagination, RemoteQuerySortOrder } from "@zay/types";

const FILTER_OPERATORS = new Set([
  "$eq",
  "$ne",
  "$in",
  "$nin",
  "$gt",
  "$gte",
  "$lt",
  "$lte",
  "$contains",
]);

/** Thrown when a filter or sort uses an unknown field, an unsupported operator, or a bad operand. */
export class RemoteQueryFilterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RemoteQueryFilterError";
  }
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date)
  );
}

function isOperatorObject(value: unknown): value is Record<string, unknown> {
  if (!isPlainObject(value)) {
    return false;
  }

  const keys = Object.keys(value);

  return keys.length > 0 && keys.every((k) => FILTER_OPERATORS.has(k));
}

function assertValidCondition(path: string, condition: unknown): void {
  if (!isPlainObject(condition)) {
    return;
  }

  const entries = Object.entries(condition);
  const operators = entries.filter(([key]) => key.startsWith("$"));

  if (entries.length === 0) {
    throw new RemoteQueryFilterError(`Filter "${path}" has an empty condition`);
  }

  if (operators.length === 0) {
    for (const [key, nested] of entries) {
      assertValidCondition(`${path}.${key}`, nested);
    }

    return;
  }

  if (operators.length !== entries.length) {
    throw new RemoteQueryFilterError(`Filter "${path}" mixes operators with field names`);
  }

  for (const [operator, operand] of operators) {
    if (!FILTER_OPERATORS.has(operator)) {
      throw new RemoteQueryFilterError(`Filter "${path}" uses unsupported operator "${operator}"`);
    }

    if (operand === undefined) {
      throw new RemoteQueryFilterError(`Filter "${path}" has no value for "${operator}"`);
    }

    if ((operator === "$in" || operator === "$nin") && !Array.isArray(operand)) {
      throw new RemoteQueryFilterError(`Filter "${path}" requires an array for "${operator}"`);
    }
  }
}

/** Rejects malformed conditions that would otherwise be ignored and widen the result set. */
export function assertValidFilters(filters?: Record<string, unknown>): void {
  for (const [path, condition] of Object.entries(filters ?? {})) {
    assertValidCondition(path, condition);
  }
}

/** Rejects filter or sort paths whose first segment is not a known field. */
export function assertKnownFields(
  entity: string,
  paths: string[],
  knownFields: Iterable<string>,
): void {
  const known = new Set(knownFields);

  for (const path of paths) {
    if (!known.has(path.split(".")[0] ?? path)) {
      throw new RemoteQueryFilterError(`Unknown field "${path}" on entity "${entity}"`);
    }
  }
}

export function cloneRecordShallow(record: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...record };

  for (const [key, val] of Object.entries(out)) {
    if (Array.isArray(val)) {
      out[key] = val.map((item) => (isPlainObject(item) ? cloneRecordShallow(item) : item));
    } else if (isPlainObject(val)) {
      out[key] = cloneRecordShallow(val);
    }
  }

  return out;
}

function compareScalars(a: unknown, b: unknown): number {
  if (a === b) {
    return 0;
  }

  if (a === null || a === undefined) {
    return 1;
  }

  if (b === null || b === undefined) {
    return -1;
  }

  if (typeof a === "number" && typeof b === "number") {
    return a - b;
  }

  if (a instanceof Date && b instanceof Date) {
    return a.getTime() - b.getTime();
  }

  return String(a).localeCompare(String(b));
}

const FORBIDDEN_PATH_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);

function getValueAtPath(record: Record<string, unknown>, path: string): unknown {
  const parts = path.split(".").filter(Boolean);
  let current: unknown = record;

  for (const part of parts) {
    if (
      FORBIDDEN_PATH_SEGMENTS.has(part) ||
      !isPlainObject(current) ||
      !Object.hasOwn(current, part)
    ) {
      return undefined;
    }

    current = current[part];
  }

  return current;
}

function matchesOperators(value: unknown, ops: Record<string, unknown>): boolean {
  for (const [op, target] of Object.entries(ops)) {
    switch (op) {
      case "$eq":
        if (value !== target) {
          return false;
        }

        break;
      case "$ne":
        if (value === target) {
          return false;
        }

        break;
      case "$in":
        if (!Array.isArray(target) || !target.includes(value)) {
          return false;
        }

        break;
      case "$nin":
        if (!Array.isArray(target) || target.includes(value)) {
          return false;
        }

        break;
      case "$gt":
        if (value === null || value === undefined || compareScalars(value, target) <= 0) {
          return false;
        }

        break;
      case "$gte":
        if (value === null || value === undefined || compareScalars(value, target) < 0) {
          return false;
        }

        break;
      case "$lt":
        if (value === null || value === undefined || compareScalars(value, target) >= 0) {
          return false;
        }

        break;
      case "$lte":
        if (value === null || value === undefined || compareScalars(value, target) > 0) {
          return false;
        }

        break;
      case "$contains":
        if (typeof value === "string") {
          if (!value.toLowerCase().includes(String(target).toLowerCase())) {
            return false;
          }
        } else if (Array.isArray(value)) {
          if (!value.includes(target)) {
            return false;
          }
        } else {
          return false;
        }

        break;
    }
  }

  return true;
}

function matchesPath(current: unknown, segments: string[], condition: unknown): boolean {
  if (segments.length === 0) {
    if (isOperatorObject(condition)) {
      return matchesOperators(current, condition);
    }

    if (isPlainObject(condition)) {
      if (!isPlainObject(current)) {
        return false;
      }

      return matchesFilters(current, condition);
    }

    return current === condition;
  }

  if (Array.isArray(current)) {
    return current.some((item) => matchesPath(item, segments, condition));
  }

  if (!isPlainObject(current)) {
    return false;
  }

  const [head, ...rest] = segments;

  if (!head) {
    return false;
  }

  return matchesPath(current[head], rest, condition);
}

export function matchesFilters(
  record: Record<string, unknown>,
  filters?: Record<string, unknown>,
): boolean {
  if (!filters || Object.keys(filters).length === 0) {
    return true;
  }

  for (const [rawKey, condition] of Object.entries(filters)) {
    if (condition === undefined) {
      continue;
    }

    const segments = rawKey.split(".").filter(Boolean);

    if (!matchesPath(record, segments, condition)) {
      return false;
    }
  }

  return true;
}

export function sortRecords(
  records: Record<string, unknown>[],
  sort?: Record<string, RemoteQuerySortOrder>,
): Record<string, unknown>[] {
  if (!sort || Object.keys(sort).length === 0 || records.length <= 1) {
    return records;
  }

  const entries = Object.entries(sort);

  return [...records].sort((left, right) => {
    for (const [path, order] of entries) {
      const cmp = compareScalars(getValueAtPath(left, path), getValueAtPath(right, path));

      if (cmp !== 0) {
        return order === "desc" ? -cmp : cmp;
      }
    }

    // Deterministic tie-breaker when all sort keys are equal
    return compareScalars(left.id, right.id);
  });
}

export function paginateRecords(
  records: Record<string, unknown>[],
  pagination?: RemoteQueryPagination,
): Record<string, unknown>[] {
  if (!pagination) {
    return records;
  }

  const offset = Math.max(0, pagination.offset ?? 0);

  if (pagination.limit === undefined) {
    return offset > 0 ? records.slice(offset) : records;
  }

  const limit = Math.max(0, pagination.limit);

  return records.slice(offset, offset + limit);
}

interface FieldSpec {
  wildcard: boolean;
  children: Map<string, FieldSpec>;
}

function buildFieldSpec(fields: string[]): FieldSpec {
  const root: FieldSpec = { wildcard: false, children: new Map() };

  for (const raw of fields) {
    const trimmed = raw.trim();

    if (!trimmed) {
      continue;
    }

    if (trimmed === "*") {
      root.wildcard = true;
      continue;
    }

    const parts = trimmed.split(".").filter(Boolean);
    let node = root;

    for (const part of parts) {
      if (part === "*") {
        node.wildcard = true;
        break;
      }

      let next = node.children.get(part);

      if (!next) {
        next = { wildcard: false, children: new Map() };
        node.children.set(part, next);
      }

      node = next;
    }
  }

  return root;
}

function projectByFieldSpec(value: unknown, spec: FieldSpec, preservedKeys?: Set<string>): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => projectByFieldSpec(item, spec));
  }

  if (!isPlainObject(value)) {
    return value;
  }

  if (spec.wildcard || spec.children.size === 0) {
    return cloneRecordShallow(value);
  }

  const out: Record<string, unknown> = {};

  for (const [key, childSpec] of spec.children.entries()) {
    if (key in value) {
      out[key] = projectByFieldSpec(value[key], childSpec);
    }
  }

  // Backward-compatibility: hydrated top-level links stay present unless the
  // caller explicitly projected sub-fields for that link key.
  if (preservedKeys) {
    for (const key of preservedKeys) {
      if (key in value && !(key in out) && !spec.children.has(key)) {
        out[key] = value[key];
      }
    }
  }

  return out;
}

export function applyFields(
  record: Record<string, unknown>,
  fields?: string[],
  preservedKeys?: Set<string>,
): Record<string, unknown> {
  if (!fields || fields.length === 0) {
    return record;
  }

  const spec = buildFieldSpec(fields);

  return projectByFieldSpec(record, spec, preservedKeys) as Record<string, unknown>;
}
