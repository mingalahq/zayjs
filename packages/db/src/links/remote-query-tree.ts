import type {
  RemoteQueryLimits,
  RemoteQueryLinkConfig,
  RemoteQueryPagination,
  RemoteQuerySortOrder,
} from "@zay/types";

export interface LinkTreeNode {
  /** Linked entity or embedded relation, optionally qualified as `module.entity`. */
  segment: string;
  filters?: Record<string, unknown>;
  sort?: Record<string, RemoteQuerySortOrder>;
  pagination?: RemoteQueryPagination;
  fields?: string[];
  children: Map<string, LinkTreeNode>;
}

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

function mergeLinkNodeConfig(
  node: LinkTreeNode,
  config: Omit<RemoteQueryLinkConfig, "path">,
): void {
  if (config.filters) {
    node.filters = { ...(node.filters ?? {}), ...config.filters };
  }

  if (config.sort) {
    node.sort = { ...(node.sort ?? {}), ...config.sort };
  }

  if (config.pagination) {
    node.pagination = normalizePagination(config.pagination);
  }

  if (config.fields) {
    node.fields = [...(node.fields ?? []), ...config.fields];
  }
}

function insertLinkSegments(
  root: Map<string, LinkTreeNode>,
  segments: readonly string[],
): LinkTreeNode | undefined {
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

  return currentNode;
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

    const leafNode = insertLinkSegments(root, segments);

    if (leafNode) {
      mergeLinkNodeConfig(leafNode, config);
    }
  }

  return root;
}
