import {
  IconAlertCircle as AlertCircle,
  IconChevronLeft as ChevronLeft,
  IconChevronRight as ChevronRight,
  IconRefresh as RefreshCw,
  IconSearch as Search,
  IconX as X,
} from "@tabler/icons-react";
import { Button, Card, cn, EmptyState, Skeleton } from "@zay/ui";
import { type ReactNode, useState } from "react";
import { clampPaginationOffset, DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { getErrorMessage } from "@/shared/lib/format";

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: "left" | "right";
  render: (row: T) => ReactNode;
}

export interface FilterPill {
  value: string;
  label: string;
}

export interface DataTableProps<T> {
  rows: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  searchValue?: string;
  onSearchChange?: (q: string) => void;
  searchPlaceholder?: string;
  filters?: FilterPill[];
  activeFilter?: string;
  onFilterChange?: (val: string) => void;
  count?: number;
  limit?: number;
  offset?: number;
  onPageChange?: (nextOffset: number) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  onRowClick,
  loading,
  error,
  onRetry,
  searchValue,
  onSearchChange,
  searchPlaceholder = "Search...",
  filters,
  activeFilter,
  onFilterChange,
  count,
  limit = DEFAULT_PAGE_SIZE,
  offset = 0,
  onPageChange,
  emptyTitle = "No records found",
  emptyDescription = "Try adjusting your search or filter criteria.",
  emptyAction,
}: DataTableProps<T>) {
  const isControlledPagination = Boolean(onPageChange);
  const [internalOffset, setInternalOffset] = useState(0);

  const totalCount = count ?? rows.length;
  const effectiveOffset = isControlledPagination
    ? offset
    : clampPaginationOffset(internalOffset, totalCount, limit);
  const displayRows = isControlledPagination
    ? rows
    : rows.slice(effectiveOffset, effectiveOffset + limit);
  const handlePageChange = isControlledPagination ? onPageChange : setInternalOffset;

  const start = displayRows.length === 0 ? 0 : Math.min(effectiveOffset + 1, totalCount);
  const end = Math.min(totalCount, effectiveOffset + displayRows.length);

  const renderTableRows = () => {
    if (loading) {
      return ["skeleton-1", "skeleton-2", "skeleton-3", "skeleton-4"].map((skeletonKey) => (
        <tr key={skeletonKey}>
          {columns.map((col) => (
            <td key={col.key} className="px-3.5 py-4 sm:px-5">
              <Skeleton className="h-4 w-24" />
            </td>
          ))}
        </tr>
      ));
    }

    if (displayRows.length === 0) {
      return (
        <tr>
          <td colSpan={columns.length}>
            <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
          </td>
        </tr>
      );
    }

    return displayRows.map((row) => (
      <tr
        key={rowKey(row)}
        tabIndex={onRowClick ? 0 : undefined}
        onClick={onRowClick ? () => onRowClick(row) : undefined}
        onKeyDown={
          onRowClick
            ? (e) => {
                if (e.target !== e.currentTarget) {
                  return;
                }

                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onRowClick(row);
                }
              }
            : undefined
        }
        className={cn(
          "transition hover:bg-slate-50/80",
          onRowClick &&
            "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-900",
        )}
      >
        {columns.map((col) => (
          <td
            key={col.key}
            className={cn(
              "px-3.5 py-3.5 sm:px-5",
              col.align === "right" && "whitespace-nowrap text-right",
            )}
          >
            {col.render(row)}
          </td>
        ))}
      </tr>
    ));
  };

  return (
    <Card className="overflow-hidden p-0 sm:p-0">
      {(onSearchChange || (filters && filters.length > 0)) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-3.5 py-3 sm:px-5 sm:py-3.5">
          <div className="flex max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto sm:flex-wrap">
            {filters?.map((f) => (
              <button
                key={f.value}
                type="button"
                aria-pressed={activeFilter === f.value}
                onClick={() => onFilterChange?.(f.value)}
                className={cn(
                  "shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium transition",
                  activeFilter === f.value
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200/80 hover:text-slate-900",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>

          {onSearchChange && (
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={searchValue ?? ""}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="w-full rounded-xl bg-slate-50 py-1.5 pr-8 pl-8 text-xs text-slate-900 placeholder:text-slate-400 ring-1 ring-slate-900/10 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
              {searchValue && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => onSearchChange("")}
                  className="absolute top-1/2 right-2 flex h-5 w-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {error ? (
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <AlertCircle className="h-5 w-5 text-rose-500" />
          <p className="mt-2 text-sm font-semibold text-slate-900">Failed to load records</p>
          <p className="mt-1 max-w-md text-xs text-slate-500">{getErrorMessage(error)}</p>
          {onRetry && (
            <Button size="sm" variant="secondary" className="mt-4" onClick={onRetry}>
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                {columns.map((col) => (
                  <th
                    key={col.key}
                    className={cn(
                      "whitespace-nowrap px-3.5 py-3 sm:px-5",
                      col.align === "right" && "text-right",
                    )}
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">{renderTableRows()}</tbody>
          </table>
        </div>
      )}

      {!error && handlePageChange && totalCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-3.5 py-3 text-xs text-slate-500 sm:px-5">
          <span className="tabular-nums">
            {start}–{end} of {totalCount}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              disabled={effectiveOffset === 0}
              onClick={() => handlePageChange(Math.max(0, effectiveOffset - limit))}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={effectiveOffset + limit >= totalCount}
              onClick={() => handlePageChange(effectiveOffset + limit)}
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
