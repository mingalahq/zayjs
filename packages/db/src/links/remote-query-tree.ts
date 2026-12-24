import type {
  RemoteQueryLimits,
  RemoteQueryLinkConfig,
  RemoteQueryPagination,
  RemoteQuerySortOrder,
} from "@zay/types";

export const DEFAULT_REMOTE_QUERY_LIMITS: RemoteQueryLimits = {
  maxDepth: 5,
  maxLimit: 200,
  maxLinkBranches: 15,
  maxLinkedRecords: 10_000,
};

/** Maximum number of linked records requested per `findByIds` round-trip. */
export const RELATION_BATCH_SIZE = 500;

export class RemoteQueryLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RemoteQueryLimitError";
  }
}

/** Thrown when an unqualified entity name matches adapters from several modules. */
export class AmbiguousEntityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AmbiguousEntityError";
  }
}

/** Validates pagination and truncates fractions; `NaN` would otherwise bypass every limit. */
export function normalizePagination(pagination: RemoteQueryPagination): RemoteQueryPagination {
  const normalized: RemoteQueryPagination = {};

  for (const key of ["limit", "offset"] as const) {
    const value = pagination[key];

    if (value === undefined) {
      continue;
    }

    if (!Number.isFinite(value)) {
      throw new RemoteQueryLimitError(`Pagination ${key} must be a finite number (got ${value})`);
    }

    normalized[key] = Math.max(0, Math.floor(value));
  }

  return normalized;
}

export interface LinkTreeNode {
  /** Linked entity or embedded relation, optionally qualified as `module.entity`. */
  segment: string;
  filters?: Record<string, unknown>;
  sort?: Record<string, RemoteQuerySortOrder>;
  pagination?: RemoteQueryPagination;
  fields?: string[];
  children: Map<string, LinkTreeNode>;
}

export function measureLinkTree(
  nodes: Map<string, LinkTreeNode>,
  currentDepth = 1,
): { maxDepth: number; totalBranches: number } {
  let maxDepth = 0;
  let totalBranches = 0;

  for (const node of nodes.values()) {
    totalBranches += 1;
    maxDepth = Math.max(maxDepth, currentDepth);

    if (node.children.size > 0) {
      const child = measureLinkTree(node.children, currentDepth + 1);
      maxDepth = Math.max(maxDepth, child.maxDepth);
      totalBranches += child.totalBranches;
    }
  }

  return { maxDepth, totalBranches };
}

export function buildLinkTree(
  links?: Array<string | RemoteQueryLinkConfig>,
  /** Joins `module` and `entity` path parts that form one qualified segment. */
  joinQualifiedSegments: (segments: string[]) => string[] = (segments) => segments,
): Map<string, LinkTreeNode> {
  const root = new Map<string, LinkTreeNode>();

  if (!links || links.length === 0) {
    return root;
  }

  for (const entry of links) {
    const rawPath = typeof entry === "string" ? entry : entry.path;
    const config: Omit<RemoteQueryLinkConfig, "path"> = typeof entry === "string" ? {} : entry;
    const segments = joinQualifiedSegments(
      rawPath
        .split(".")
        .map((s) => s.trim())
        .filter(Boolean),
    );

    if (segments.length === 0) {
      continue;
    }

    let levelMap = root;
    let currentNode: LinkTreeNode | undefined;

    for (const segment of segments) {
      currentNode = levelMap.get(segment);

      if (!currentNode) {
        currentNode = { segment, children: new Map() };
        levelMap.set(segment, currentNode);
      }

      levelMap = currentNode.children;
    }

    if (currentNode) {
      if (config.filters) {
        currentNode.filters = { ...(currentNode.filters ?? {}), ...config.filters };
      }

      if (config.sort) {
        currentNode.sort = { ...(currentNode.sort ?? {}), ...config.sort };
      }

      if (config.pagination) {
        currentNode.pagination = normalizePagination(config.pagination);
      }

      if (config.fields) {
        currentNode.fields = [...(currentNode.fields ?? []), ...config.fields];
      }
    }
  }

  return root;
}
