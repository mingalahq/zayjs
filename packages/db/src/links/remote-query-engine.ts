import type {
  RemoteQueryAdapter,
  RemoteQueryEngineLike,
  RemoteQueryGraphRequest,
  RemoteQueryGraphResult,
  RemoteQueryLimits,
} from "@zay/types";
import type { LinkRegistry } from "./link-registry.js";
import {
  applyFields,
  cloneRecordShallow,
  isPlainObject,
  matchesFilters,
  paginateRecords,
  sortRecords,
} from "./remote-query-filters.js";
import {
  buildLinkTree,
  DEFAULT_REMOTE_QUERY_LIMITS,
  type LinkTreeNode,
  measureLinkTree,
  RELATION_BATCH_SIZE,
  RemoteQueryLimitError,
} from "./remote-query-tree.js";

/**
 * Cross-module read engine (RemoteQuery v2) enforcing Zay's Domain Isolation Rule.
 *
 * Modules register their own read adapters; `graph()` and `graphWithCount()`
 * traverse multi-hop `defineLink` pivots and declared embedded relations while
 * supporting operator filtering, dot-path projection, multi-key sorting, and pagination.
 */
export class RemoteQueryEngine implements RemoteQueryEngineLike {
  private readonly adapters = new Map<string, RemoteQueryAdapter>();
  private readonly limits: RemoteQueryLimits;

  constructor(
    private readonly linkRegistry: LinkRegistry,
    limits: Partial<RemoteQueryLimits> = {},
  ) {
    this.limits = { ...DEFAULT_REMOTE_QUERY_LIMITS, ...limits };
  }

  registerAdapter(adapter: RemoteQueryAdapter): void {
    if (this.adapters.has(adapter.entity)) {
      throw new Error(
        `RemoteQueryAdapter for entity "${adapter.entity}" is already registered and cannot be overwritten`,
      );
    }

    this.adapters.set(adapter.entity, adapter);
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
    const baseAdapter = this.adapters.get(request.entity);

    if (!baseAdapter) {
      throw new Error(`No RemoteQueryAdapter registered for entity "${request.entity}"`);
    }

    if (
      request.pagination?.limit !== undefined &&
      request.pagination.limit > this.limits.maxLimit
    ) {
      throw new RemoteQueryLimitError(
        `Requested pagination limit (${request.pagination.limit}) exceeds maxLimit (${this.limits.maxLimit})`,
      );
    }

    const linkTree = buildLinkTree(request.links);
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

    const linkRootNames = new Set(linkTree.keys());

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

    const canPushdown = Boolean(baseAdapter.query) && !hasPostFilters && !hasLinkedSort;

    let totalCount: number;
    let pagedRecords: Record<string, unknown>[];

    const effectivePagination = {
      offset: Math.max(0, request.pagination?.offset ?? 0),
      limit: request.pagination?.limit ?? this.limits.maxLimit,
    };

    if (canPushdown && baseAdapter.query) {
      const [rows, pushedCount] = await Promise.all([
        baseAdapter.query({
          filters: Object.keys(preFilters).length > 0 ? preFilters : undefined,
          sort: request.sort,
          pagination: effectivePagination,
        }),
        baseAdapter.count
          ? baseAdapter.count(Object.keys(preFilters).length > 0 ? preFilters : undefined)
          : Promise.resolve<number | null>(null),
      ]);

      pagedRecords = rows.map((rec) => cloneRecordShallow(rec));
      totalCount = pushedCount ?? pagedRecords.length;

      if (pagedRecords.length > 0 && linkTree.size > 0) {
        await this.hydrateNodes(
          request.entity,
          pagedRecords,
          linkTree,
          new Set([request.entity]),
          0,
        );
      }
    } else {
      const fallbackCap = this.limits.maxLimit * 10;
      const fetched = await baseAdapter.findAll(
        Object.keys(preFilters).length > 0 ? preFilters : undefined,
      );
      let workingRecords = fetched
        .slice(0, fallbackCap)
        .filter((rec) => matchesFilters(rec, preFilters))
        .map((rec) => cloneRecordShallow(rec));

      if (workingRecords.length > 0 && linkTree.size > 0) {
        await this.hydrateNodes(
          request.entity,
          workingRecords,
          linkTree,
          new Set([request.entity]),
          0,
        );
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
        offset: Math.max(0, request.pagination?.offset ?? 0),
      },
    };
  }

  private async hydrateNodes(
    sourceEntity: string,
    sourceRecords: Record<string, unknown>[],
    nodes: Map<string, LinkTreeNode>,
    visitedEntities: Set<string>,
    depth: number,
  ): Promise<void> {
    if (depth >= this.limits.maxDepth || sourceRecords.length === 0 || nodes.size === 0) {
      return;
    }

    const sourceAdapter = this.adapters.get(sourceEntity);

    for (const node of nodes.values()) {
      const targetEntityFromAlias = sourceAdapter?.embeddedRelations?.[node.segment];
      const hasRegisteredLink = Boolean(
        this.linkRegistry.findLinkBetween(sourceEntity, node.segment),
      );

      if (hasRegisteredLink) {
        await this.hydratePivotHop(sourceEntity, sourceRecords, node, visitedEntities, depth);
      } else {
        const hasEmbeddedData =
          targetEntityFromAlias !== undefined ||
          sourceRecords.some((rec) => rec[node.segment] !== undefined);

        if (!hasEmbeddedData) {
          throw new Error(`No registered link connects "${sourceEntity}" and "${node.segment}"`);
        }

        const embeddedEntity = targetEntityFromAlias ?? node.segment;
        await this.hydrateEmbeddedHop(embeddedEntity, sourceRecords, node, visitedEntities, depth);
      }
    }
  }

  private async hydratePivotHop(
    sourceEntity: string,
    sourceRecords: Record<string, unknown>[],
    node: LinkTreeNode,
    visitedEntities: Set<string>,
    depth: number,
  ): Promise<void> {
    const targetEntity = node.segment;
    const targetAdapter = this.adapters.get(targetEntity);

    if (!targetAdapter) {
      throw new Error(`No RemoteQueryAdapter registered for linked entity "${targetEntity}"`);
    }

    const sourceIds = sourceRecords.map((r) => String(r.id ?? "")).filter((id) => id.length > 0);

    const { link, map } = await this.linkRegistry.findLinkedIds(
      sourceEntity,
      targetEntity,
      sourceIds,
    );

    const allTargetIds = Array.from(new Set(Array.from(map.values()).flat()));
    const targetRecords: Record<string, unknown>[] = [];

    for (let i = 0; i < allTargetIds.length; i += RELATION_BATCH_SIZE) {
      const batch = allTargetIds.slice(i, i + RELATION_BATCH_SIZE);
      const batchRows = await targetAdapter.findByIds(batch);
      targetRecords.push(...batchRows);
    }

    const hydratedTargets = targetRecords.map((rec) => cloneRecordShallow(rec));

    if (
      node.children.size > 0 &&
      hydratedTargets.length > 0 &&
      !visitedEntities.has(targetEntity)
    ) {
      const nextVisited = new Set(visitedEntities);
      nextVisited.add(targetEntity);
      await this.hydrateNodes(targetEntity, hydratedTargets, node.children, nextVisited, depth + 1);
    }

    const targetById = new Map<string, Record<string, unknown>>();

    for (const rec of hydratedTargets) {
      if (rec.id !== undefined) {
        targetById.set(String(rec.id), rec);
      }
    }

    const childNames = new Set(node.children.keys());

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

      parent[targetEntity] = link.isList ? attached : (attached[0] ?? null);
    }
  }

  private async hydrateEmbeddedHop(
    embeddedEntity: string,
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

    if (node.children.size > 0 && childPool.length > 0 && !visitedEntities.has(embeddedEntity)) {
      const nextVisited = new Set(visitedEntities);
      nextVisited.add(embeddedEntity);
      await this.hydrateNodes(embeddedEntity, childPool, node.children, nextVisited, depth + 1);
    }

    const childNames = new Set(node.children.keys());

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
