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
function isInList(col: PgColumn, values: unknown[]): SQL {
  const nonNull = values.filter((value) => value !== null);
  const matchesValue =
    nonNull.length > 0 ? sql`(${isNotNull(col)} AND ${inArray(col, nonNull)})` : sql`FALSE`;

  return values.includes(null) ? sql`(${isNull(col)} OR ${matchesValue})` : matchesValue;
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

  const clauses: Array<SQL | undefined> = [];

  for (const [key, condition] of Object.entries(filters)) {
    if (condition === undefined) {
      continue;
    }

    const col = requireColumn(columns, entity, key);

    if (
      typeof condition === "object" &&
      condition !== null &&
      !Array.isArray(condition) &&
      !(condition instanceof Date)
    ) {
      for (const [op, val] of Object.entries(condition as Record<string, unknown>)) {
        switch (op) {
          case "$eq":
            clauses.push(val === null ? isNull(col) : eq(col, val));
            break;
          case "$ne":
            clauses.push(val === null ? isNotNull(col) : or(ne(col, val), isNull(col)));
            break;
          case "$in":
            clauses.push(isInList(col, val as unknown[]));
            break;
          case "$nin":
            clauses.push(not(isInList(col, val as unknown[])));
            break;
          case "$gt":
            clauses.push(gt(col, val));
            break;
          case "$gte":
            clauses.push(gte(col, val));
            break;
          case "$lt":
            clauses.push(lt(col, val));
            break;
          case "$lte":
            clauses.push(lte(col, val));
            break;
          case "$contains":
            clauses.push(ilike(col, `%${escapeLikePattern(String(val))}%`));
            break;
          default:
            throw new RemoteQueryFilterError(`Filter "${key}" uses unsupported operator "${op}"`);
        }
      }
    } else {
      clauses.push(condition === null ? isNull(col) : eq(col, condition));
    }
  }

  return clauses.filter((clause) => clause !== undefined);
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
  const toRecord = (row: Record<string, unknown>): TRecord =>
    mapRow ? mapRow(row) : (row as TRecord);

  function withSoftDelete(clauses: SQL[]): SQL[] {
    return deletedAtColumn ? [isNull(deletedAtColumn), ...clauses] : clauses;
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

      return rows.map((r) => toRecord(r as Record<string, unknown>));
    },

    async findAll(
      filters?: Record<string, unknown>,
      findOptions: RemoteQueryFindAllOptions = {},
    ): Promise<TRecord[]> {
      const clauses = withSoftDelete(buildWhereConditions(entity, filters, columns));
      const filtered = db
        .select()
        .from(table)
        .where(and(...clauses))
        .$dynamic();
      const rows =
        findOptions.limit === undefined ? await filtered : await filtered.limit(findOptions.limit);

      return rows.map((r) => toRecord(r as Record<string, unknown>));
    },

    async query(queryOptions: RemoteQueryAdapterQueryOptions = {}): Promise<TRecord[]> {
      const clauses = withSoftDelete(buildWhereConditions(entity, queryOptions.filters, columns));
      const orderByClauses: SQL[] = [];

      if (queryOptions.sort) {
        for (const [field, direction] of Object.entries(queryOptions.sort)) {
          const col = requireColumn(columns, entity, field);
          orderByClauses.push(direction === "desc" ? desc(col) : asc(col));
        }
      }

      // Unique tie-breaker: LIMIT/OFFSET pages overlap without a total order.
      orderByClauses.push(asc(idColumn));

      const baseQuery = db.select().from(table).$dynamic();
      const filtered = clauses.length > 0 ? baseQuery.where(and(...clauses)) : baseQuery;
      const ordered = filtered.orderBy(...orderByClauses);
      const { limit, offset = 0 } = normalizePagination(queryOptions.pagination ?? {});
      const limited = limit === undefined ? ordered : ordered.limit(limit);
      const rows = await (offset > 0 ? limited.offset(offset) : limited);

      return rows.map((r) => toRecord(r as Record<string, unknown>));
    },

    async count(filters?: Record<string, unknown>): Promise<number> {
      const clauses = withSoftDelete(buildWhereConditions(entity, filters, columns));
      const res =
        clauses.length > 0
          ? await db
              .select({ total: count() })
              .from(table)
              .where(and(...clauses))
          : await db.select({ total: count() }).from(table);

      return Number(res[0]?.total ?? 0);
    },
  };
}
