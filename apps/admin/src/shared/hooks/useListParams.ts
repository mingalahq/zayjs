import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { useDebouncedValue } from "./useDebouncedValue";

export interface UseListParamsOptions {
  debounceMs?: number;
  queryPrefix?: string;
}

export interface ListParamsController {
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

/**
 * URL-backed table search, pagination, and filter state synced with React Router
 * `useSearchParams`. Automatically resets `offset` to `0` when search or filters change.
 */
export function useListParams(options: UseListParamsOptions = {}): ListParamsController {
  const { debounceMs = 250, queryPrefix } = options;
  const [searchParams, setSearchParams] = useSearchParams();
  const getQueryKey = useCallback(
    (key: string) => (queryPrefix ? `${queryPrefix}_${key}` : key),
    [queryPrefix],
  );

  const search = searchParams.get(getQueryKey("q")) ?? "";
  const debouncedSearch = useDebouncedValue(search.trim(), debounceMs);
  const rawOffset = Number(searchParams.get(getQueryKey("offset")) ?? "0");
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
  const sortKey = searchParams.get(getQueryKey("sort")) ?? "";
  const rawDirection = searchParams.get(getQueryKey("direction"));
  const sortDirection = rawDirection === "desc" ? "desc" : "asc";

  const setSort = useCallback(
    (key: string, direction: "asc" | "desc") => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set(getQueryKey("sort"), key);
          next.set(getQueryKey("direction"), direction);
          next.delete(getQueryKey("offset"));
          return next;
        },
        { replace: true },
      );
    },
    [getQueryKey, setSearchParams],
  );

  const setSearch = useCallback(
    (value: string) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const searchKey = getQueryKey("q");

          if (value) {
            next.set(searchKey, value);
          } else {
            next.delete(searchKey);
          }

          next.delete(getQueryKey("offset"));

          return next;
        },
        { replace: true },
      );
    },
    [getQueryKey, setSearchParams],
  );

  const setOffset = useCallback(
    (nextOffset: number) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const safeOffset = Math.max(0, Math.floor(nextOffset));
          const offsetKey = getQueryKey("offset");

          if (safeOffset > 0) {
            next.set(offsetKey, String(safeOffset));
          } else {
            next.delete(offsetKey);
          }

          return next;
        },
        { replace: true },
      );
    },
    [getQueryKey, setSearchParams],
  );

  const getFilter = useCallback(
    (key: string, fallback = ""): string => {
      return searchParams.get(getQueryKey(key)) ?? fallback;
    },
    [getQueryKey, searchParams],
  );

  const setFilter = useCallback(
    (key: string, value: string, fallback = "") => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const filterKey = getQueryKey(key);

          if (value && value !== fallback) {
            next.set(filterKey, value);
          } else {
            next.delete(filterKey);
          }

          next.delete(getQueryKey("offset"));

          return next;
        },
        { replace: true },
      );
    },
    [getQueryKey, setSearchParams],
  );

  const setFilters = useCallback(
    (updates: Record<string, string | null | undefined>) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);

          for (const [key, value] of Object.entries(updates)) {
            const filterKey = getQueryKey(key);

            if (value) {
              next.set(filterKey, value);
            } else {
              next.delete(filterKey);
            }
          }

          next.delete(getQueryKey("offset"));

          return next;
        },
        { replace: true },
      );
    },
    [getQueryKey, setSearchParams],
  );

  const clearFilters = useCallback(
    (keys: readonly string[]) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);

          for (const key of keys) {
            next.delete(getQueryKey(key));
          }

          next.delete(getQueryKey("offset"));

          return next;
        },
        { replace: true },
      );
    },
    [getQueryKey, setSearchParams],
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
