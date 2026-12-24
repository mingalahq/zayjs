import type { ModuleEntityDescriptor, ModuleLinkDefinition, ModuleLinkOptions } from "@zay/types";
import { getTableName, sql } from "drizzle-orm";
import {
  index,
  jsonb,
  type PgTable,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/** Normalizes module and entity names so links, adapters, and references compare equal. */
export function sanitizeIdentifier(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function normalizeDescriptor(desc: ModuleEntityDescriptor): Required<ModuleEntityDescriptor> {
  const entity = sanitizeIdentifier(desc.entity);
  const moduleName = sanitizeIdentifier(desc.module);

  return {
    module: moduleName,
    entity,
    primaryKey: desc.primaryKey ?? "id",
    linkKey: desc.linkKey ?? `${entity}_id`,
  };
}

/**
 * Clean-room cross-module link factory.
 *
 * Generates a decoupled Drizzle pivot table (`link_<left>_<right>`) connecting two
 * isolated domain modules without introducing cross-module SQL FOREIGN KEY constraints.
 */
export function defineLink(
  leftInput: ModuleEntityDescriptor,
  rightInput: ModuleEntityDescriptor,
  options: ModuleLinkOptions = {},
): ModuleLinkDefinition {
  const left = normalizeDescriptor(leftInput);
  const right = normalizeDescriptor(rightInput);

  if (left.module === right.module && left.entity === right.entity) {
    throw new Error(
      `defineLink requires two distinct entities (got "${left.module}.${left.entity}" on both sides)`,
    );
  }

  const formatTablePart = (desc: Required<ModuleEntityDescriptor>): string =>
    desc.entity === desc.module || desc.entity.startsWith(`${desc.module}_`)
      ? desc.entity
      : `${desc.module}_${desc.entity}`;

  const tableName = options.tableName ?? `link_${formatTablePart(left)}_${formatTablePart(right)}`;
  const linkName = `${left.module}.${left.entity}<->${right.module}.${right.entity}`;
  const isList = options.isList ?? true;

  const pivotTable = pgTable(
    tableName,
    {
      id: text("id").primaryKey(),
      leftId: text(left.linkKey).notNull(),
      rightId: text(right.linkKey).notNull(),
      metadata: jsonb("metadata").$type<Record<string, unknown>>(),
      createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
      deletedAt: timestamp("deleted_at", { withTimezone: true }),
    },
    (table) => [
      uniqueIndex(`uq_${tableName}_pair`).on(table.leftId, table.rightId),
      ...(!isList
        ? [
            uniqueIndex(`uq_${tableName}_active_left`)
              .on(table.leftId)
              .where(sql`${table.deletedAt} IS NULL`),
          ]
        : []),
      index(`idx_${tableName}_left`).on(table.leftId),
      index(`idx_${tableName}_right`).on(table.rightId),
    ],
  );

  return {
    name: linkName,
    tableName,
    left,
    right,
    isList,
    table: pivotTable,
  };
}

export function getLinkTableName(link: ModuleLinkDefinition): string {
  return getTableName(link.table as PgTable);
}
