import type {
  RemoteQueryAdapter,
  RemoteQueryEngineLike,
  RemoteQueryGraphRequest,
  RemoteQueryGraphResult,
  RemoteQueryLimits,
} from "@zay/types";
import type { LinkRegistry } from "./link-registry.js";
import {
  linkPropertyName,
  type RemoteQueryEntity,
  RemoteQueryEntityMap,
  type ResolvedLink,
} from "./remote-query-entities.js";
import {
  applyFields,
  assertKnownFields,
  assertValidFilters,
  cloneRecordShallow,
  isPlainObject,
  matchesFilters,
  paginateRecords,
  sortRecords,
} from "./remote-query-filters.js";
import {
  AmbiguousEntityError,
  buildLinkTree,
  DEFAULT_REMOTE_QUERY_LIMITS,
  type LinkTreeNode,
  measureLinkTree,
  normalizePagination,
  RELATION_BATCH_SIZE,
  RemoteQueryLimitError,
} from "./remote-query-tree.js";

/**
 * Cross-module read engine (RemoteQuery v2) enforcing Zay's Domain Isolation Rule.
 *
 * Modules register their own read adapters; `graph()` and `graphWithCount()`
 * traverse multi-hop `defineLink` pivots and declared embedded relations while
 * supporting operator filtering, dot-path projection, multi-key sorting, and pagination.
 * Entities are identified by `module.entity`; bare names work while they are unambiguous.
 */
export class RemoteQueryEngine implements RemoteQueryEngineLike {
  private readonly entities: RemoteQueryEntityMap;
  private readonly limits: RemoteQueryLimits;

  constructor(
    private readonly linkRegistry: LinkRegistry,
    limits: Partial<RemoteQueryLimits> = {},
  ) {
    this.entities = new RemoteQueryEntityMap(linkRegistry);
    this.limits = { ...DEFAULT_REMOTE_QUERY_LIMITS, ...limits };
  }

  registerAdapter(adapter: RemoteQueryAdapter): void {
    this.entities.register(adapter);
  }

  async graph<TRecord extends Record<string, unknown> = Record<string, unknown>>(
    request: RemoteQueryGraphRequest,
  ): Promise<TRecord[]> {
    const res = await this.graphWithCount<TRecord>(request);
    return res.data;
  }

  async graphWithCount<TRecord extends Record<string, unknown> = Record<string, unknown>>(
    request: RemoteQueryGraphRequest,
  ): Promise<RemoteQueryGraphResult<TRecord>> {
    const baseEntity = this.entities.resolve(request.entity);
    const baseAdapter = baseEntity.adapter;

    if (!baseAdapter) {
      throw new Error(`No RemoteQueryAdapter registered for entity "${request.entity}"`);
    }

    const { limit = this.limits.maxLimit, offset = 0 } = normalizePagination(
      request.pagination ?? {},
    );

    if (limit > this.limits.maxLimit) {
      throw new RemoteQueryLimitError(
        `Requested pagination limit (${limit}) exceeds maxLimit (${this.limits.maxLimit})`,
      );
    }

    const linkTree = buildLinkTree(request.links, (segments) =>
      this.entities.joinQualifiedSegments(baseEntity, segments),
    );
    const { maxDepth, totalBranches } = measureLinkTree(linkTree);

    if (maxDepth > this.limits.maxDepth) {
      throw new RemoteQueryLimitError(
        `Link traversal depth (${maxDepth}) exceeds maxDepth (${this.limits.maxDepth})`,
      );
    }

    if (totalBranches > this.limits.maxLinkBranches) {
      throw new RemoteQueryLimitError(
        `Link branch count (${totalBranches}) exceeds maxLinkBranches (${this.limits.maxLinkBranches})`,
      );
    }

    this.assertValidRequest(baseAdapter, request, linkTree);

    const linkRootNames = new Set(Array.from(linkTree.keys(), linkPropertyName));

    const preFilters: Record<string, unknown> = {};
    const postFilters: Record<string, unknown> = {};

    if (request.filters) {
      for (const [key, val] of Object.entries(request.filters)) {
        const rootSegment = key.split(".")[0] ?? key;

        if (linkRootNames.has(rootSegment)) {
          postFilters[key] = val;
        } else {
          preFilters[key] = val;
        }
      }
    }

    const hasPostFilters = Object.keys(postFilters).length > 0;
    const hasLinkedSort = Boolean(
      request.sort &&
        Object.keys(request.sort).some((key) => {
          const rootSegment = key.split(".")[0] ?? key;
          return key.includes(".") || linkRootNames.has(rootSegment);
        }),
    );

    const pushedFilters = Object.keys(preFilters).length > 0 ? preFilters : undefined;
    const canPushdown =
      !hasPostFilters &&
      !hasLinkedSort &&
      (baseAdapter.canQuery?.({ filters: pushedFilters, sort: request.sort }) ?? true);

    let totalCount: number;
    let pagedRecords: Record<string, unknown>[];

    const effectivePagination = { offset, limit };

    if (canPushdown && baseAdapter.query) {
      const [rows, pushedCount] = await Promise.all([
        baseAdapter.query({
          filters: pushedFilters,
          sort: request.sort,
          pagination: effectivePagination,
        }),
        baseAdapter.count ? baseAdapter.count(pushedFilters) : Promise.resolve<number | null>(null),
      ]);

      pagedRecords = rows.map((rec) => cloneRecordShallow(rec));
      totalCount = pushedCount ?? pagedRecords.length;

      if (pagedRecords.length > 0 && linkTree.size > 0) {
        await this.hydrateNodes(baseEntity, pagedRecords, linkTree, new Set([baseEntity.key]), 0);
      }
    } else {
      const fallbackCap = this.limits.maxLimit * 10;
      const fetched = await baseAdapter.findAll(pushedFilters, { limit: fallbackCap + 1 });

      if (fetched.length > fallbackCap) {
        throw new RemoteQueryLimitError(
          `Query on "${request.entity}" must scan more than ${fallbackCap} records in memory. Narrow it with filters the adapter can run in SQL.`,
        );
      }

      let workingRecords = fetched
        .filter((rec) => matchesFilters(rec, preFilters))
        .map((rec) => cloneRecordShallow(rec));

      if (workingRecords.length > 0 && linkTree.size > 0) {
        await this.hydrateNodes(baseEntity, workingRecords, linkTree, new Set([baseEntity.key]), 0);
      }

      if (hasPostFilters) {
        workingRecords = workingRecords.filter((rec) => matchesFilters(rec, postFilters));
      }

      workingRecords = sortRecords(workingRecords, request.sort);
      totalCount = workingRecords.length;
      pagedRecords = paginateRecords(workingRecords, effectivePagination);
    }

    const preservedLinkKeys = linkRootNames.size > 0 ? linkRootNames : undefined;
    const projected = pagedRecords.map((rec) =>
      applyFields(rec, request.fields, preservedLinkKeys),
    );

    return {
      data: projected as TRecord[],
      metadata: {
        count: totalCount,
        limit: request.pagination?.limit ?? null,
        offset,
      },
    };
  }

  /** Rejects malformed or unknown filter and sort fields before any query runs. */
  private assertValidRequest(
    adapter: RemoteQueryAdapter,
    request: RemoteQueryGraphRequest,
    linkTree: Map<string, LinkTreeNode>,
  ): void {
    this.assertValidPredicates(request.entity, adapter, request, linkTree);

    const pending = Array.from(linkTree.values());

    for (const node of pending) {
      assertValidFilters(node.filters);
      pending.push(...node.children.values());
    }
  }

  private assertValidPredicates(
    entity: string,
    adapter: RemoteQueryAdapter | undefined,
    predicates: Pick<RemoteQueryGraphRequest, "filters" | "sort">,
    children: Map<string, LinkTreeNode>,
  ): void {
    assertValidFilters(predicates.filters);

    if (adapter?.fields) {
      assertKnownFields(
        entity,
        [...Object.keys(predicates.filters ?? {}), ...Object.keys(predicates.sort ?? {})],
        [
          ...adapter.fields,
          ...Object.keys(adapter.embeddedRelations ?? {}),
          ...Array.from(children.keys(), linkPropertyName),
        ],
      );
    }
  }

  private async hydrateNodes(
    source: RemoteQueryEntity,
    sourceRecords: Record<string, unknown>[],
    nodes: Map<string, LinkTreeNode>,
    visitedEntities: Set<string>,
    depth: number,
  ): Promise<void> {
    if (depth >= this.limits.maxDepth || sourceRecords.length === 0 || nodes.size === 0) {
      return;
    }

    const propertyNames = new Set<string>();

    for (const node of nodes.values()) {
      const propertyName = linkPropertyName(node.segment);

      if (propertyNames.has(propertyName)) {
        throw new AmbiguousEntityError(
          `Links on "${source.key}" would both write to "${propertyName}". Request them in separate queries.`,
        );
      }

      propertyNames.add(propertyName);
      const resolvedLink = this.entities.findLink(source, node.segment);

      if (resolvedLink) {
        await this.hydratePivotHop(resolvedLink, sourceRecords, node, visitedEntities, depth);
        continue;
      }

      const embeddedAlias = source.adapter?.embeddedRelations?.[node.segment];
      const hasEmbeddedData =
        embeddedAlias !== undefined || sourceRecords.some((rec) => rec[node.segment] !== undefined);

      if (!hasEmbeddedData) {
        throw new Error(`No registered link connects "${source.key}" and "${node.segment}"`);
      }

      const embeddedEntity = this.entities.resolveEmbedded(source, embeddedAlias ?? node.segment);
      await this.hydrateEmbeddedHop(embeddedEntity, sourceRecords, node, visitedEntities, depth);
    }
  }

  private async hydratePivotHop(
    resolvedLink: ResolvedLink,
    sourceRecords: Record<string, unknown>[],
    node: LinkTreeNode,
    visitedEntities: Set<string>,
    depth: number,
  ): Promise<void> {
    const target = this.entities.resolveLinkTarget(resolvedLink, node.segment);
    const targetAdapter = target.adapter;

    if (!targetAdapter) {
      throw new Error(`No RemoteQueryAdapter registered for linked entity "${node.segment}"`);
    }

    this.assertValidPredicates(node.segment, targetAdapter, node, node.children);

    const sourceIds = sourceRecords.map((r) => String(r.id ?? "")).filter((id) => id.length > 0);

    const { link, map } = await this.linkRegistry.findLinkedIds(
      resolvedLink.sourceRef,
      node.segment,
      sourceIds,
      { limit: this.limits.maxLinkedRecords + 1 },
    );
    const linkedIds = Array.from(map.values()).flat();

    if (linkedIds.length > this.limits.maxLinkedRecords) {
      throw new RemoteQueryLimitError(
        `Link "${node.segment}" loads more than maxLinkedRecords (${this.limits.maxLinkedRecords}). Request fewer parent records.`,
      );
    }

    const allTargetIds = Array.from(new Set(linkedIds));
    const targetRecords: Record<string, unknown>[] = [];

    for (let i = 0; i < allTargetIds.length; i += RELATION_BATCH_SIZE) {
      const batch = allTargetIds.slice(i, i + RELATION_BATCH_SIZE);
      const batchRows = await targetAdapter.findByIds(batch);
      targetRecords.push(...batchRows);
    }

    const hydratedTargets = targetRecords.map((rec) => cloneRecordShallow(rec));

    if (node.children.size > 0 && hydratedTargets.length > 0 && !visitedEntities.has(target.key)) {
      const nextVisited = new Set(visitedEntities);
      nextVisited.add(target.key);
      await this.hydrateNodes(target, hydratedTargets, node.children, nextVisited, depth + 1);
    }

    const targetById = new Map<string, Record<string, unknown>>();

    for (const rec of hydratedTargets) {
      if (rec.id !== undefined) {
        targetById.set(String(rec.id), rec);
      }
    }

    const childNames = new Set(Array.from(node.children.keys(), linkPropertyName));

    for (const parent of sourceRecords) {
      const sourceId = String(parent.id ?? "");
      const linkedIds = map.get(sourceId) ?? [];
      let attached = linkedIds
        .map((id) => targetById.get(id))
        .filter((r): r is Record<string, unknown> => r !== undefined)
        .map((r) => cloneRecordShallow(r));

      if (node.filters) {
        attached = attached.filter((r) => matchesFilters(r, node.filters));
      }

      attached = sortRecords(attached, node.sort);
      attached = paginateRecords(attached, node.pagination);

      if (node.fields && node.fields.length > 0) {
        const preserved = childNames.size > 0 ? childNames : undefined;
        attached = attached.map((r) => applyFields(r, node.fields, preserved));
      }

      parent[linkPropertyName(node.segment)] = link.isList ? attached : (attached[0] ?? null);
    }
  }

  private async hydrateEmbeddedHop(
    embeddedEntity: RemoteQueryEntity,
    sourceRecords: Record<string, unknown>[],
    node: LinkTreeNode,
    visitedEntities: Set<string>,
    depth: number,
  ): Promise<void> {
    const childPool: Record<string, unknown>[] = [];

    for (const parent of sourceRecords) {
      const raw = parent[node.segment];

      if (Array.isArray(raw)) {
        for (const item of raw) {
          if (isPlainObject(item)) {
            childPool.push(item);
          }
        }
      } else if (isPlainObject(raw)) {
        childPool.push(raw);
      }
    }

    if (
      node.children.size > 0 &&
      childPool.length > 0 &&
      !visitedEntities.has(embeddedEntity.key)
    ) {
      const nextVisited = new Set(visitedEntities);
      nextVisited.add(embeddedEntity.key);
      await this.hydrateNodes(embeddedEntity, childPool, node.children, nextVisited, depth + 1);
    }

    const childNames = new Set(Array.from(node.children.keys(), linkPropertyName));

    for (const parent of sourceRecords) {
      const raw = parent[node.segment];

      if (Array.isArray(raw)) {
        let items = raw.filter(isPlainObject);

        if (node.filters) {
          items = items.filter((r) => matchesFilters(r, node.filters));
        }

        items = sortRecords(items, node.sort);
        items = paginateRecords(items, node.pagination);

        if (node.fields && node.fields.length > 0) {
          const preserved = childNames.size > 0 ? childNames : undefined;
          items = items.map((r) => applyFields(r, node.fields, preserved));
        }

        parent[node.segment] = items;
      } else if (isPlainObject(raw)) {
        if (node.filters && !matchesFilters(raw, node.filters)) {
          parent[node.segment] = null;
        } else if (node.fields && node.fields.length > 0) {
          const preserved = childNames.size > 0 ? childNames : undefined;
          parent[node.segment] = applyFields(raw, node.fields, preserved);
        }
      }
    }
  }
}
