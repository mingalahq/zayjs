import type {
  RemoteQueryAdapter,
  RemoteQueryAdapterQueryOptions,
  RemoteQueryFindAllOptions,
} from "@zay/types";
import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  not,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { escapeLikePattern } from "../query-utils.js";
import { assertValidFilters, RemoteQueryFilterError } from "./remote-query-filters.js";
import { normalizePagination } from "./remote-query-tree.js";

export interface DrizzleRemoteQueryAdapterOptions<
  TRecord extends Record<string, unknown> = Record<string, unknown>,
> {
  db: NodePgDatabase<Record<string, unknown>>;
  table: PgTable;
  module: string;
  entity: string;
  idColumn: PgColumn;
  columns: Record<string, PgColumn>;
  /** Optional soft-delete column; when set, every query automatically filters `deletedAt IS NULL`. */
  deletedAtColumn?: PgColumn;
  embeddedRelations?: Record<string, string>;
  mapRow?: (row: Record<string, unknown>) => TRecord;
}

function requireColumn(columns: Record<string, PgColumn>, entity: string, field: string): PgColumn {
  const column = Object.hasOwn(columns, field) ? columns[field] : undefined;

  if (!column) {
    throw new RemoteQueryFilterError(`Unknown field "${field}" on entity "${entity}"`);
  }

  return column;
}

/** Never evaluates to SQL `NULL`, so negating it keeps rows whose column is null. */
function isInList(column: PgColumn, values: unknown[]): SQL {
  const nonNullValues = values.filter((value) => value !== null);

  const matchesValue =
    nonNullValues.length > 0
      ? sql`(${isNotNull(column)} AND ${inArray(column, nonNullValues)})`
      : sql`FALSE`;

  if (values.includes(null)) {
    return sql`(${isNull(column)} OR ${matchesValue})`;
  }

  return matchesValue;
}

function buildOperatorClause(key: string, column: PgColumn, operator: string, value: unknown): SQL {
  switch (operator) {
    case "$eq":
      return value === null ? isNull(column) : eq(column, value);

    case "$ne":
      return value === null ? isNotNull(column) : (or(ne(column, value), isNull(column)) as SQL);

    case "$in":
      return isInList(column, value as unknown[]);

    case "$nin":
      return not(isInList(column, value as unknown[]));

    case "$gt":
      return gt(column, value);

    case "$gte":
      return gte(column, value);

    case "$lt":
      return lt(column, value);

    case "$lte":
      return lte(column, value);

    case "$contains":
      return ilike(column, `%${escapeLikePattern(String(value))}%`);

    default:
      throw new RemoteQueryFilterError(`Filter "${key}" uses unsupported operator "${operator}"`);
  }
}

function isOperatorMap(condition: unknown): condition is Record<string, unknown> {
  if (typeof condition !== "object") {
    return false;
  }

  if (condition === null || Array.isArray(condition) || condition instanceof Date) {
    return false;
  }

  return true;
}

function buildWhereConditions(
  entity: string,
  filters: Record<string, unknown> | undefined,
  columns: Record<string, PgColumn>,
): SQL[] {
  if (!filters) {
    return [];
  }

  assertValidFilters(filters);

  const clauses: SQL[] = [];

  for (const [field, condition] of Object.entries(filters)) {
    if (condition === undefined) {
      continue;
    }

    const column = requireColumn(columns, entity, field);

    if (!isOperatorMap(condition)) {
      clauses.push(condition === null ? isNull(column) : eq(column, condition));
      continue;
    }

    for (const [operator, value] of Object.entries(condition)) {
      clauses.push(buildOperatorClause(field, column, operator, value));
    }
  }

  return clauses;
}

/**
 * Creates a SQL-pushdown `RemoteQueryAdapter` backed directly by a Drizzle PgTable.
 * Pushes filtering, sorting, LIMIT/OFFSET pagination, and COUNT(*) into PostgreSQL.
 */
export function createDrizzleRemoteQueryAdapter<
  TRecord extends Record<string, unknown> = Record<string, unknown>,
>(options: DrizzleRemoteQueryAdapterOptions<TRecord>): RemoteQueryAdapter<TRecord> {
  const {
    db,
    table,
    module,
    entity,
    idColumn,
    columns,
    deletedAtColumn,
    embeddedRelations,
    mapRow,
  } = options;

  function toRecord(row: Record<string, unknown>): TRecord {
    return mapRow ? mapRow(row) : (row as TRecord);
  }

  function mapRows(rows: Record<string, unknown>[]): TRecord[] {
    return rows.map(toRecord);
  }

  function withSoftDelete(clauses: SQL[]): SQL[] {
    if (!deletedAtColumn) {
      return clauses;
    }

    return [isNull(deletedAtColumn), ...clauses];
  }

  function buildCountQuery(filters?: Record<string, unknown>) {
    const clauses = withSoftDelete(buildWhereConditions(entity, filters, columns));
    const query = db.select({ total: count() }).from(table);

    return clauses.length > 0 ? query.where(and(...clauses)) : query;
  }

  return {
    module,
    entity,
    embeddedRelations,

    // `mapRow` can rename or add fields, so the record shape is only known without it.
    fields: mapRow ? undefined : Object.keys({ ...getTableColumns(table), ...columns }),

    async findByIds(ids: string[]): Promise<TRecord[]> {
      if (ids.length === 0) {
        return [];
      }

      const clauses = withSoftDelete([inArray(idColumn, ids)]);
      const rows = await db
        .select()
        .from(table)
        .where(and(...clauses));

      return mapRows(rows as Record<string, unknown>[]);
    },

    async findAll(
      filters?: Record<string, unknown>,
      findOptions: RemoteQueryFindAllOptions = {},
    ): Promise<TRecord[]> {
      const clauses = withSoftDelete(buildWhereConditions(entity, filters, columns));

      const query = db
        .select()
        .from(table)
        .where(and(...clauses))
        .$dynamic();

      const rows =
        findOptions.limit === undefined ? await query : await query.limit(findOptions.limit);

      return mapRows(rows as Record<string, unknown>[]);
    },

    async query(queryOptions: RemoteQueryAdapterQueryOptions = {}): Promise<TRecord[]> {
      const clauses = withSoftDelete(buildWhereConditions(entity, queryOptions.filters, columns));

      const orderByClauses: SQL[] = [];

      if (queryOptions.sort) {
        for (const [field, direction] of Object.entries(queryOptions.sort)) {
          const column = requireColumn(columns, entity, field);
          const orderBy = direction === "desc" ? desc(column) : asc(column);

          orderByClauses.push(orderBy);
        }
      }

      // Unique tie-breaker: LIMIT/OFFSET pages overlap without a total order.
      orderByClauses.push(asc(idColumn));

      const query = db.select().from(table).$dynamic();
      const filtered = clauses.length > 0 ? query.where(and(...clauses)) : query;
      const ordered = filtered.orderBy(...orderByClauses);

      const { limit, offset = 0 } = normalizePagination(queryOptions.pagination ?? {});

      const limited = limit === undefined ? ordered : ordered.limit(limit);
      const rows = await (offset > 0 ? limited.offset(offset) : limited);

      return mapRows(rows as Record<string, unknown>[]);
    },

    async count(filters?: Record<string, unknown>): Promise<number> {
      const result = await buildCountQuery(filters);

      return Number(result[0]?.total ?? 0);
    },
  };
}
