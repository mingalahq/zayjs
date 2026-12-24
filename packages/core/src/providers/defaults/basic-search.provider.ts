import type { SearchDocument, SearchProvider, SearchQuery, SearchResult } from "@zay/types";

/**
 * Built-in zero-dependency SearchProvider fallback.
 * Replaceable by any external search plugin (Meilisearch, Algolia, Typesense, Postgres tsvector).
 */
export class BasicSearchProvider implements SearchProvider {
  readonly id = "basic-search";
  private readonly indices = new Map<string, Map<string, SearchDocument>>();

  private getIndex(indexName: string): Map<string, SearchDocument> {
    let idx = this.indices.get(indexName);

    if (!idx) {
      idx = new Map();
      this.indices.set(indexName, idx);
    }

    return idx;
  }

  async indexDocuments(indexName: string, documents: SearchDocument[]): Promise<void> {
    const idx = this.getIndex(indexName);

    for (const doc of documents) {
      idx.set(doc.id, { ...doc });
    }
  }

  async deleteDocuments(indexName: string, ids: string[]): Promise<void> {
    const idx = this.getIndex(indexName);

    for (const id of ids) {
      idx.delete(id);
    }
  }

  async search(indexName: string, query: SearchQuery): Promise<SearchResult> {
    const idx = this.getIndex(indexName);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const offset = Math.max(0, query.offset ?? 0);
    const needle = query.q?.trim().toLowerCase() ?? "";
    const filters = query.filters ?? {};

    const matched = Array.from(idx.values()).filter((doc) => {
      for (const [key, expected] of Object.entries(filters)) {
        if (expected === undefined || expected === null || expected === "") {
          continue;
        }

        const fieldValue = doc[key];

        if (Array.isArray(expected)) {
          if (Array.isArray(fieldValue)) {
            if (!expected.some((item) => fieldValue.includes(item))) {
              return false;
            }
          } else if (!expected.includes(fieldValue)) {
            return false;
          }
        } else if (Array.isArray(fieldValue)) {
          if (!fieldValue.includes(expected)) {
            return false;
          }
        } else if (fieldValue !== expected) {
          return false;
        }
      }

      if (!needle) {
        return true;
      }

      const haystack = Object.values(doc)
        .filter((v) => typeof v === "string")
        .join(" ")
        .toLowerCase();

      return haystack.includes(needle);
    });

    return {
      hits: matched.slice(offset, offset + limit),
      count: matched.length,
      limit,
      offset,
    };
  }
}
