import type { ModuleLinkDefinition, RemoteQueryAdapter } from "@zay/types";
import { sanitizeIdentifier } from "./define-link.js";
import { AmbiguousLinkError, type LinkRegistry } from "./link-registry.js";
import { AmbiguousEntityError } from "./remote-query-tree.js";

/** An entity reached during traversal, with the names that identify it in `LinkRegistry`. */
export interface RemoteQueryEntity {
  /** Unique identity: `module.entity`, or the bare name when no adapter owns the entity. */
  key: string;
  adapter?: RemoteQueryAdapter;
  /** `LinkRegistry` references, most specific first. */
  linkRefs: string[];
}

export interface ResolvedLink {
  link: ModuleLinkDefinition;
  /** The source reference that matched the link. */
  sourceRef: string;
  targetKey: string;
}

function entityKey(moduleName: string | undefined, entity: string): string {
  const name = sanitizeIdentifier(entity);

  return moduleName ? `${sanitizeIdentifier(moduleName)}.${name}` : name;
}

function normalizeRef(ref: string): string {
  return ref.split(".").map(sanitizeIdentifier).join(".");
}

/** Property that holds a hydrated link: the entity name without its module qualifier. */
export function linkPropertyName(segment: string): string {
  return segment.slice(segment.lastIndexOf(".") + 1);
}

/** Registers adapters by `module.entity` and resolves the references used in graph requests. */
export class RemoteQueryEntityMap {
  private readonly adapters = new Map<string, RemoteQueryAdapter>();

  constructor(private readonly linkRegistry: LinkRegistry) {}

  register(adapter: RemoteQueryAdapter): void {
    const key = entityKey(adapter.module, adapter.entity);

    if (this.adapters.has(key)) {
      throw new Error(
        `RemoteQueryAdapter for entity "${key}" is already registered and cannot be overwritten`,
      );
    }

    this.adapters.set(key, adapter);
  }

  /** Resolves `entity` or `module.entity`; throws when a bare name matches several modules. */
  resolve(ref: string): RemoteQueryEntity {
    const normalized = normalizeRef(ref);
    const exact = this.adapters.get(normalized);

    if (exact) {
      return { key: normalized, adapter: exact, linkRefs: [normalized] };
    }

    const matches = this.findKeysByName(normalized);
    const [key] = matches;

    if (matches.length > 1) {
      throw new AmbiguousEntityError(
        `Entity "${ref}" is registered by several modules: ${matches.join(", ")}. Qualify with "module.entity".`,
      );
    }

    return key ? this.describe(key) : { key: normalized, linkRefs: [normalized] };
  }

  /** Resolves an embedded relation, preferring an entity owned by the parent's module. */
  resolveEmbedded(source: RemoteQueryEntity, entity: string): RemoteQueryEntity {
    const siblingKey = entityKey(source.adapter?.module, entity);

    return this.adapters.has(siblingKey) ? this.describe(siblingKey) : this.resolve(entity);
  }

  findLink(source: RemoteQueryEntity, targetRef: string): ResolvedLink | undefined {
    for (const sourceRef of source.linkRefs) {
      const found = this.linkRegistry.findLinkBetween(sourceRef, targetRef);

      if (found) {
        const target = found.direction === "forward" ? found.link.right : found.link.left;

        return { link: found.link, sourceRef, targetKey: entityKey(target.module, target.entity) };
      }
    }

    return undefined;
  }

  /** The link names the exact target module, which settles names shared across modules. */
  resolveLinkTarget(resolved: ResolvedLink, segment: string): RemoteQueryEntity {
    return this.adapters.has(resolved.targetKey)
      ? this.describe(resolved.targetKey)
      : this.resolve(segment);
  }

  /**
   * Joins `module`, `entity` pairs in a link path into one `module.entity` segment. A pair that
   * already reads as two valid hops (such as `variants.price_set`) is left alone.
   */
  joinQualifiedSegments(root: RemoteQueryEntity, segments: string[]): string[] {
    const joined: string[] = [];
    let source: RemoteQueryEntity | undefined = root;

    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i]!;
      const next = segments[i + 1];
      const hop: RemoteQueryEntity | undefined = source && this.followHop(source, segment);

      if (source && next && !(hop && this.followHop(hop, next))) {
        const qualified = `${segment}.${next}`;
        const target: RemoteQueryEntity | undefined = this.adapters.has(normalizeRef(qualified))
          ? this.followHop(source, qualified)
          : undefined;

        if (target) {
          joined.push(qualified);
          source = target;
          i++;
          continue;
        }
      }

      joined.push(segment);
      source = hop;
    }

    return joined;
  }

  private followHop(source: RemoteQueryEntity, segment: string): RemoteQueryEntity | undefined {
    try {
      const link = this.findLink(source, segment);

      if (link) {
        return this.resolveLinkTarget(link, segment);
      }

      const embedded = source.adapter?.embeddedRelations?.[segment];

      return embedded ? this.resolveEmbedded(source, embedded) : undefined;
    } catch (error) {
      // An ambiguous bare name is not a usable hop; traversal reports it if it stays unqualified.
      if (error instanceof AmbiguousLinkError || error instanceof AmbiguousEntityError) {
        return undefined;
      }

      throw error;
    }
  }

  private describe(key: string): RemoteQueryEntity {
    const adapter = this.adapters.get(key);
    const name = linkPropertyName(key);
    const isShared = this.findKeysByName(name).length > 1;

    // The bare name keeps links working when their module label differs from the adapter's.
    return { key, adapter, linkRefs: isShared || key === name ? [key] : [key, name] };
  }

  private findKeysByName(name: string): string[] {
    return Array.from(this.adapters.keys()).filter((key) => linkPropertyName(key) === name);
  }
}
