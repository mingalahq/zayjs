import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { useDebouncedValue } from "./useDebouncedValue";

export interface UseListParamsOptions {
  debounceMs?: number;
}

export interface ListParamsController {
  search: string;
  debouncedSearch: string;
  offset: number;
  setSearch: (value: string) => void;
  setOffset: (nextOffset: number) => void;
  getFilter: (key: string, fallback?: string) => string;
  setFilter: (key: string, value: string, fallback?: string) => void;
}

/**
 * URL-backed table search, pagination, and filter state synced with React Router
 * `useSearchParams`. Automatically resets `offset` to `0` when search or filters change.
 */
export function useListParams(options: UseListParamsOptions = {}): ListParamsController {
  const { debounceMs = 250 } = options;
  const [searchParams, setSearchParams] = useSearchParams();

  const search = searchParams.get("q") ?? "";
  const debouncedSearch = useDebouncedValue(search.trim(), debounceMs);
  const rawOffset = Number(searchParams.get("offset") ?? "0");
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;

  const setSearch = useCallback(
    (value: string) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);

          if (value) {
            next.set("q", value);
          } else {
            next.delete("q");
          }

          next.delete("offset");

          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const setOffset = useCallback(
    (nextOffset: number) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const safeOffset = Math.max(0, Math.floor(nextOffset));

          if (safeOffset > 0) {
            next.set("offset", String(safeOffset));
          } else {
            next.delete("offset");
          }

          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const getFilter = useCallback(
    (key: string, fallback = ""): string => {
      return searchParams.get(key) ?? fallback;
    },
    [searchParams],
  );

  const setFilter = useCallback(
    (key: string, value: string, fallback = "") => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);

          if (value && value !== fallback) {
            next.set(key, value);
          } else {
            next.delete(key);
          }

          next.delete("offset");

          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  return {
    search,
    debouncedSearch,
    offset,
    setSearch,
    setOffset,
    getFilter,
    setFilter,
  };
}
