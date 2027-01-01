import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { useDebouncedValue } from "./useDebouncedValue";

interface UseListParamsOptions {
  debounceMs?: number;
  queryPrefix?: string;
}

interface ListParamsController {
  search: string;
  debouncedSearch: string;
  offset: number;
  sortKey: string;
  sortDirection: "asc" | "desc";
  setSort: (key: string, direction: "asc" | "desc") => void;
  setSearch: (value: string) => void;
  setOffset: (nextOffset: number) => void;
  getFilter: (key: string, fallback?: string) => string;
  setFilter: (key: string, value: string, fallback?: string) => void;
  setFilters: (updates: Record<string, string | null | undefined>) => void;
  clearFilters: (keys: readonly string[]) => void;
}

function normalizeOffset(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }

  return Math.floor(value);
}

/**
 * URL-backed table search, pagination, and filter state synced with React Router.
 * Automatically resets `offset` to `0` when search, sorting, or filters change.
 */
export function useListParams(options: UseListParamsOptions = {}): ListParamsController {
  const { debounceMs = 250, queryPrefix } = options;
  const [searchParams, setSearchParams] = useSearchParams();

  const getQueryKey = useCallback(
    (key: string) => (queryPrefix ? `${queryPrefix}_${key}` : key),
    [queryPrefix],
  );

  const updateSearchParams = useCallback(
    (update: (params: URLSearchParams) => void) => {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          update(next);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const search = searchParams.get(getQueryKey("q")) ?? "";
  const debouncedSearch = useDebouncedValue(search.trim(), debounceMs);
  const offset = normalizeOffset(Number(searchParams.get(getQueryKey("offset")) ?? "0"));

  const sortKey = searchParams.get(getQueryKey("sort")) ?? "";
  const rawDirection = searchParams.get(getQueryKey("direction"));
  const sortDirection = rawDirection === "desc" ? "desc" : "asc";

  const setSort = useCallback(
    (key: string, direction: "asc" | "desc") => {
      updateSearchParams((next) => {
        next.set(getQueryKey("sort"), key);
        next.set(getQueryKey("direction"), direction);
        next.delete(getQueryKey("offset"));
      });
    },
    [getQueryKey, updateSearchParams],
  );

  const setSearch = useCallback(
    (value: string) => {
      updateSearchParams((next) => {
        const searchKey = getQueryKey("q");

        if (value) {
          next.set(searchKey, value);
        } else {
          next.delete(searchKey);
        }

        next.delete(getQueryKey("offset"));
      });
    },
    [getQueryKey, updateSearchParams],
  );

  const setOffset = useCallback(
    (nextOffset: number) => {
      updateSearchParams((next) => {
        const safeOffset = normalizeOffset(nextOffset);
        const offsetKey = getQueryKey("offset");

        if (safeOffset > 0) {
          next.set(offsetKey, String(safeOffset));
        } else {
          next.delete(offsetKey);
        }
      });
    },
    [getQueryKey, updateSearchParams],
  );

  const getFilter = useCallback(
    (key: string, fallback = ""): string => {
      return searchParams.get(getQueryKey(key)) ?? fallback;
    },
    [getQueryKey, searchParams],
  );

  const setFilter = useCallback(
    (key: string, value: string, fallback = "") => {
      updateSearchParams((next) => {
        const filterKey = getQueryKey(key);

        if (value && value !== fallback) {
          next.set(filterKey, value);
        } else {
          next.delete(filterKey);
        }

        next.delete(getQueryKey("offset"));
      });
    },
    [getQueryKey, updateSearchParams],
  );

  const setFilters = useCallback(
    (updates: Record<string, string | null | undefined>) => {
      updateSearchParams((next) => {
        for (const [key, value] of Object.entries(updates)) {
          const filterKey = getQueryKey(key);

          if (value) {
            next.set(filterKey, value);
          } else {
            next.delete(filterKey);
          }
        }

        next.delete(getQueryKey("offset"));
      });
    },
    [getQueryKey, updateSearchParams],
  );

  const clearFilters = useCallback(
    (keys: readonly string[]) => {
      updateSearchParams((next) => {
        for (const key of keys) {
          next.delete(getQueryKey(key));
        }

        next.delete(getQueryKey("offset"));
      });
    },
    [getQueryKey, updateSearchParams],
  );

  return {
    search,
    debouncedSearch,
    offset,
    sortKey,
    sortDirection,
    setSort,
    setSearch,
    setOffset,
    getFilter,
    setFilter,
    setFilters,
    clearFilters,
  };
}
