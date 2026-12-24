import type { LinkRecord, ModuleEntityDescriptor, ModuleLinkDefinition } from "@zay/types";
import { sanitizeIdentifier } from "./define-link.js";

export class DuplicateLinkRegistrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DuplicateLinkRegistrationError";
  }
}

export class AmbiguousLinkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AmbiguousLinkError";
  }
}

function matchesEntityRef(desc: ModuleEntityDescriptor, ref: string): boolean {
  const normalized = ref.split(".").map(sanitizeIdentifier).join(".");

  if (normalized.includes(".")) {
    return `${desc.module}.${desc.entity}` === normalized;
  }

  return desc.entity === normalized;
}

export interface LinkLookupOptions {
  /** Maximum number of link rows to read across all given IDs. */
  limit?: number;
}

export interface LinkStore {
  create(
    link: ModuleLinkDefinition,
    leftId: string,
    rightId: string,
    metadata?: Record<string, unknown>,
  ): Promise<LinkRecord>;
  dismiss(link: ModuleLinkDefinition, leftId: string, rightId: string): Promise<boolean>;
  findByLeftIds(
    link: ModuleLinkDefinition,
    leftIds: string[],
    options?: LinkLookupOptions,
  ): Promise<LinkRecord[]>;
  findByRightIds(
    link: ModuleLinkDefinition,
    rightIds: string[],
    options?: LinkLookupOptions,
  ): Promise<LinkRecord[]>;
}

export class LinkRegistry {
  private readonly definitions = new Map<string, ModuleLinkDefinition>();
  private readonly store: LinkStore;

  constructor(store: LinkStore) {
    this.store = store;
  }

  register(link: ModuleLinkDefinition): void {
    const existingByTable = this.definitions.get(link.tableName);

    if (existingByTable) {
      throw new DuplicateLinkRegistrationError(
        `Link table "${link.tableName}" is already registered by "${existingByTable.name}" (attempted to register "${link.name}")`,
      );
    }

    this.assertNameAvailable(link);
    this.definitions.set(link.tableName, link);
  }

  /**
   * Swaps the definition registered on `link.tableName`, or registers it when the table is new.
   * To move a link to another table, `unregister()` the old table first.
   */
  replace(link: ModuleLinkDefinition): void {
    this.assertNameAvailable(link);
    this.definitions.set(link.tableName, link);
  }

  private assertNameAvailable(link: ModuleLinkDefinition): void {
    for (const existing of this.definitions.values()) {
      if (existing.name === link.name && existing.tableName !== link.tableName) {
        throw new DuplicateLinkRegistrationError(
          `Link "${link.name}" is already registered on table "${existing.tableName}"`,
        );
      }
    }
  }

  unregister(tableName: string): boolean {
    return this.definitions.delete(tableName);
  }

  list(): ModuleLinkDefinition[] {
    return Array.from(this.definitions.values());
  }

  getTables(): Record<string, unknown> {
    const tables: Record<string, unknown> = {};

    for (const def of this.definitions.values()) {
      tables[def.tableName] = def.table;
    }

    return tables;
  }

  findLinkBetween(
    sourceEntity: string,
    targetEntity: string,
  ): { link: ModuleLinkDefinition; direction: "forward" | "reverse" } | undefined {
    const matches: Array<{ link: ModuleLinkDefinition; direction: "forward" | "reverse" }> = [];

    for (const def of this.definitions.values()) {
      if (matchesEntityRef(def.left, sourceEntity) && matchesEntityRef(def.right, targetEntity)) {
        matches.push({ link: def, direction: "forward" });
      } else if (
        matchesEntityRef(def.right, sourceEntity) &&
        matchesEntityRef(def.left, targetEntity)
      ) {
        matches.push({ link: def, direction: "reverse" });
      }
    }

    if (matches.length > 1) {
      const names = matches.map((m) => m.link.name).join(", ");
      throw new AmbiguousLinkError(
        `Multiple links connect "${sourceEntity}" and "${targetEntity}": ${names}. Qualify with "module.entity".`,
      );
    }

    return matches[0];
  }

  async createLink(
    linkOrTableName: ModuleLinkDefinition | string,
    leftId: string,
    rightId: string,
    metadata?: Record<string, unknown>,
  ): Promise<LinkRecord> {
    const def =
      typeof linkOrTableName === "string" ? this.definitions.get(linkOrTableName) : linkOrTableName;

    if (!def) {
      throw new Error(`Link "${String(linkOrTableName)}" is not registered`);
    }

    return this.store.create(def, leftId, rightId, metadata);
  }

  async dismissLink(
    linkOrTableName: ModuleLinkDefinition | string,
    leftId: string,
    rightId: string,
  ): Promise<boolean> {
    const def =
      typeof linkOrTableName === "string" ? this.definitions.get(linkOrTableName) : linkOrTableName;

    if (!def) {
      throw new Error(`Link "${String(linkOrTableName)}" is not registered`);
    }

    return this.store.dismiss(def, leftId, rightId);
  }

  async findLinkedIds(
    sourceEntity: string,
    targetEntity: string,
    sourceIds: string[],
    options?: LinkLookupOptions,
  ): Promise<{
    link: ModuleLinkDefinition;
    map: Map<string, string[]>;
  }> {
    const { link, recordsBySource } = await this.findLinkedRecords(
      sourceEntity,
      targetEntity,
      sourceIds,
      options,
    );
    const map = new Map<string, string[]>();

    for (const [fromId, recs] of recordsBySource.entries()) {
      map.set(
        fromId,
        recs.map((r) => (r.leftId === fromId ? r.rightId : r.leftId)),
      );
    }

    return { link, map };
  }

  async findLinkedRecords(
    sourceEntity: string,
    targetEntity: string,
    sourceIds: string[],
    options?: LinkLookupOptions,
  ): Promise<{
    link: ModuleLinkDefinition;
    direction: "forward" | "reverse";
    recordsBySource: Map<string, LinkRecord[]>;
  }> {
    const found = this.findLinkBetween(sourceEntity, targetEntity);

    if (!found) {
      throw new Error(`No registered link connects "${sourceEntity}" and "${targetEntity}"`);
    }

    const { link, direction } = found;
    const rows =
      direction === "forward"
        ? await this.store.findByLeftIds(link, sourceIds, options)
        : await this.store.findByRightIds(link, sourceIds, options);

    const recordsBySource = new Map<string, LinkRecord[]>();

    for (const row of rows) {
      const fromId = direction === "forward" ? row.leftId : row.rightId;
      const existing = recordsBySource.get(fromId) ?? [];
      existing.push(row);
      recordsBySource.set(fromId, existing);
    }

    return { link, direction, recordsBySource };
  }
}
