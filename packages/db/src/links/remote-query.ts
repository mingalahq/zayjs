import type { RemoteQueryLimits } from "@zay/types";
import type { LinkRegistry } from "./link-registry.js";
import { RemoteQueryEngine } from "./remote-query-engine.js";

/**
 * Public entry point for the cross-module read engine (RemoteQuery v2).
 *
 * The engine is split so each concern stays reviewable:
 * - `remote-query-tree.ts`: link-tree building, limits, and limit errors.
 * - `remote-query-entities.ts`: adapter registration and entity identity.
 * - `remote-query-engine.ts`: traversal, filtering, projection, and pagination.
 * - `remote-query-filters.ts`: pure filter/sort/projection primitives.
 */
export { RemoteQueryEngine } from "./remote-query-engine.js";
export { RemoteQueryFilterError } from "./remote-query-filters.js";
export {
  AmbiguousEntityError,
  buildLinkTree,
  DEFAULT_REMOTE_QUERY_LIMITS,
  type LinkTreeNode,
  measureLinkTree,
  RemoteQueryLimitError,
} from "./remote-query-tree.js";

export function createRemoteQuery(
  linkRegistry: LinkRegistry,
  limits?: Partial<RemoteQueryLimits>,
): RemoteQueryEngine {
  return new RemoteQueryEngine(linkRegistry, limits);
}
