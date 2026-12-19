import type { RemoteQueryAdapter, RemoteQueryAdapterQueryOptions } from "@zay/types";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notInArray,
  type SQL,
  sql,
} from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { escapeLikePattern } from "../query-utils.js";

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

function buildWhereConditions(
  filters: Record<string, unknown> | undefined,
  columns: Record<string, PgColumn>,
): SQL[] {
  if (!filters) {
    return [];
  }

  const clauses: SQL[] = [];

  for (const [key, condition] of Object.entries(filters)) {
    if (condition === undefined) {
      continue;
    }

    const col = columns[key];

    if (!col) {
      continue;
    }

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
            clauses.push(val === null ? isNotNull(col) : ne(col, val));
            break;
          case "$in":
            if (Array.isArray(val)) {
              if (val.length > 0) {
                clauses.push(inArray(col, val));
              } else {
                clauses.push(sql`FALSE`);
              }
            }

            break;
          case "$nin":
            if (Array.isArray(val) && val.length > 0) {
              clauses.push(notInArray(col, val));
            }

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
        }
      }
    } else {
      clauses.push(condition === null ? isNull(col) : eq(col, condition));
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
  const toRecord = (row: Record<string, unknown>): TRecord =>
    mapRow ? mapRow(row) : (row as TRecord);

  function withSoftDelete(clauses: SQL[]): SQL[] {
    return deletedAtColumn ? [isNull(deletedAtColumn), ...clauses] : clauses;
  }

  return {
    module,
    entity,
    embeddedRelations,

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

    async findAll(filters?: Record<string, unknown>): Promise<TRecord[]> {
      const clauses = withSoftDelete(buildWhereConditions(filters, columns));
      const rows =
        clauses.length > 0
          ? await db
              .select()
              .from(table)
              .where(and(...clauses))
          : await db.select().from(table);

      return rows.map((r) => toRecord(r as Record<string, unknown>));
    },

    async query(queryOptions: RemoteQueryAdapterQueryOptions = {}): Promise<TRecord[]> {
      const clauses = withSoftDelete(buildWhereConditions(queryOptions.filters, columns));
      const orderByClauses: SQL[] = [];

      if (queryOptions.sort) {
        for (const [field, direction] of Object.entries(queryOptions.sort)) {
          const col = columns[field];

          if (col) {
            orderByClauses.push(direction === "desc" ? desc(col) : asc(col));
          }
        }
      }

      const baseQuery = db.select().from(table).$dynamic();
      const filtered = clauses.length > 0 ? baseQuery.where(and(...clauses)) : baseQuery;
      const ordered = orderByClauses.length > 0 ? filtered.orderBy(...orderByClauses) : filtered;
      const rawLimit = queryOptions.pagination?.limit;
      const limited =
        rawLimit !== undefined && Number.isFinite(rawLimit)
          ? ordered.limit(Math.max(0, Math.floor(rawLimit)))
          : ordered;
      const rawOffset = queryOptions.pagination?.offset;
      const safeOffset =
        rawOffset !== undefined && Number.isFinite(rawOffset)
          ? Math.max(0, Math.floor(rawOffset))
          : 0;
      const offset = safeOffset > 0 ? limited.offset(safeOffset) : limited;

      const rows = await offset;

      return rows.map((r) => toRecord(r as Record<string, unknown>));
    },

    async count(filters?: Record<string, unknown>): Promise<number> {
      const clauses = withSoftDelete(buildWhereConditions(filters, columns));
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
