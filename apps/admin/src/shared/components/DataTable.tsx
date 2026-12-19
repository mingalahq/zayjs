import {
  IconAlertCircle as AlertCircle,
  IconChevronLeft as ChevronLeft,
  IconChevronRight as ChevronRight,
  IconRefresh as RefreshCw,
  IconSearch as Search,
  IconArrowsSort as Sort,
  IconX as X,
} from "@tabler/icons-react";
import {
  Button,
  Card,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Skeleton,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@zay/ui";
import { isValidElement, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
  DataTableFilterBar,
  type DataTableFilterDefinition,
} from "@/shared/components/DataTableFilterBar";
import { clampPaginationOffset, DEFAULT_PAGE_SIZE } from "@/shared/constants/pagination";
import { getErrorMessage } from "@/shared/lib/format";

export type DataTableSortDirection = "asc" | "desc";

export interface DataTableSort {
  key: string;
  direction: DataTableSortDirection;
}

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: "left" | "right";
  nowrap?: boolean;
  maxWidth?: number;
  truncate?: boolean;
  text?: (row: T) => string | null | undefined;
  tooltip?: (row: T) => string | null | undefined;
  sortable?: boolean;
  sortValue?: (row: T) => string | number | Date | null | undefined;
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
  searchableName?: string;
  filters?: FilterPill[];
  activeFilter?: string;
  onFilterChange?: (val: string) => void;
  filterDefinitions?: readonly DataTableFilterDefinition[];
  filterValues?: Record<string, string>;
  onFilterValuesChange?: (updates: Record<string, string | null>) => void;
  onClearAllFilters?: () => void;
  count?: number;
  limit?: number;
  offset?: number;
  onPageChange?: (nextOffset: number) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  sortKey?: string;
  sortDirection?: DataTableSortDirection;
  onSortChange?: (sort: DataTableSort) => void;
}

function getReactNodeText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(getReactNodeText).join(" ");
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return getReactNodeText(node.props.children);
  }
  return "";
}

interface DataTableTruncatedCellProps {
  children: ReactNode;
  tooltipText?: string | null;
  maxWidth?: number;
  className?: string;
}

export function DataTableTruncatedCell({
  children,
  tooltipText,
  maxWidth = 200,
  className,
}: DataTableTruncatedCellProps) {
  const textRef = useRef<HTMLDivElement>(null);
  const [isOverflowing, setIsOverflowing] = useState(false);

  const updateOverflow = useCallback(() => {
    const element = textRef.current;
    if (!element) {
      return;
    }

    const hasOverflowingChild = Array.from(element.querySelectorAll<HTMLElement>("*")).some(
      (child) => child.scrollWidth > child.clientWidth,
    );
    setIsOverflowing(element.scrollWidth > element.clientWidth || hasOverflowingChild);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Reobserve replaced child nodes when content changes.
  useEffect(() => {
    const element = textRef.current;
    if (!element) {
      return;
    }

    updateOverflow();

    const resizeObserver = new ResizeObserver(updateOverflow);
    resizeObserver.observe(element);
    for (const child of element.querySelectorAll<HTMLElement>("*")) {
      resizeObserver.observe(child);
    }
    return () => resizeObserver.disconnect();
  }, [children, updateOverflow]);

  const canShowTooltip = isOverflowing && Boolean(tooltipText);

  return (
    <Tooltip>
      <TooltipTrigger
        disabled={!canShowTooltip}
        onMouseEnter={updateOverflow}
        onFocus={updateOverflow}
        render={
          <div
            ref={textRef}
            className={cn("overflow-hidden text-ellipsis whitespace-nowrap", className)}
            style={{ maxWidth }}
          />
        }
      >
        {children}
      </TooltipTrigger>
      {canShowTooltip && (
        <TooltipContent side="top" className="max-w-xs break-words">
          {tooltipText}
        </TooltipContent>
      )}
    </Tooltip>
  );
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
  searchableName = "records",
  filters,
  activeFilter,
  onFilterChange,
  filterDefinitions,
  filterValues,
  onFilterValuesChange,
  onClearAllFilters,
  count,
  limit = DEFAULT_PAGE_SIZE,
  offset = 0,
  onPageChange,
  emptyTitle = "No records found",
  emptyDescription = "Try adjusting your search or filter criteria.",
  emptyAction,
  sortKey,
  sortDirection = "asc",
  onSortChange,
}: DataTableProps<T>) {
  const isControlledPagination = Boolean(onPageChange);
  const [internalOffset, setInternalOffset] = useState(0);
  const effectiveSort = sortKey ? { key: sortKey, direction: sortDirection } : null;
  const sortableColumns = columns.filter(
    (column) => column.sortable === true && column.header.trim().length > 0,
  );
  const handleSortChange = (nextSort: DataTableSort) => {
    onSortChange?.(nextSort);
  };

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
        {columns.map((col) => {
          const renderedContent = col.render(row);
          const extractedText = getReactNodeText(renderedContent);
          const tooltipText = col.text?.(row) ?? col.tooltip?.(row) ?? extractedText;
          const shouldTruncate =
            col.header.trim().length > 0 &&
            (!col.nowrap || Boolean(col.text) || Boolean(col.truncate)) &&
            (Boolean(col.text) || Boolean(col.truncate) || extractedText.trim().length > 0);

          return (
            <td
              key={col.key}
              style={col.maxWidth ? { maxWidth: col.maxWidth } : undefined}
              className={cn(
                "px-3.5 py-3.5 sm:px-5",
                col.align === "right" && "whitespace-nowrap text-right",
                col.nowrap && "whitespace-nowrap",
                col.maxWidth && "overflow-hidden",
              )}
            >
              {shouldTruncate ? (
                <DataTableTruncatedCell
                  maxWidth={col.maxWidth ?? 220}
                  tooltipText={tooltipText || null}
                >
                  {renderedContent}
                </DataTableTruncatedCell>
              ) : (
                renderedContent
              )}
            </td>
          );
        })}
      </tr>
    ));
  };

  return (
    <Card className="overflow-hidden p-0 sm:p-0">
      {(onSearchChange ||
        (filters && filters.length > 0) ||
        (filterDefinitions && filterDefinitions.length > 0) ||
        (onSortChange && sortableColumns.length > 0)) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-3.5 py-3 sm:px-5 sm:py-3.5">
          {filterDefinitions &&
            filterDefinitions.length > 0 &&
            filterValues &&
            onFilterValuesChange &&
            onClearAllFilters && (
              <DataTableFilterBar
                definitions={filterDefinitions}
                values={filterValues}
                onChange={onFilterValuesChange}
                onClearAll={onClearAllFilters}
              />
            )}
          {filters && filters.length > 0 && (
            <div className="flex max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto sm:flex-wrap">
              {filters.map((f) => (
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
          )}

          <div className="flex w-full items-center gap-2 sm:w-auto">
            {onSearchChange && (
              <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={searchValue ?? ""}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={`Search by ${searchableName}...`}
                  aria-label={`Search by ${searchableName}`}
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

            {onSortChange && sortableColumns.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label="Sort table"
                  className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-500 outline-none transition hover:bg-slate-100 hover:text-slate-900 data-[popup-open]:bg-slate-100 data-[popup-open]:text-slate-900"
                >
                  <Sort className="h-4 w-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  <DropdownMenuLabel>Sort by</DropdownMenuLabel>
                  {sortableColumns.map((column) => (
                    <DropdownMenuItem
                      key={column.key}
                      onSelect={() =>
                        handleSortChange({
                          key: column.key,
                          direction: effectiveSort?.direction ?? "asc",
                        })
                      }
                      className="justify-between"
                    >
                      <span>{column.header}</span>
                      {effectiveSort?.key === column.key && (
                        <span className="h-1.5 w-1.5 rounded-full bg-slate-900" />
                      )}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  {(["asc", "desc"] as const).map((direction) => (
                    <DropdownMenuItem
                      key={direction}
                      onSelect={() => {
                        const key = effectiveSort?.key ?? sortableColumns[0]?.key;
                        if (key) {
                          handleSortChange({ key, direction });
                        }
                      }}
                      className="justify-between"
                    >
                      <span>{direction === "asc" ? "Ascending" : "Descending"}</span>
                      {effectiveSort?.direction === direction && (
                        <span className="h-1.5 w-1.5 rounded-full bg-slate-900" />
                      )}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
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
            <thead className="border-b border-slate-100 text-sm font-medium text-slate-500">
              <tr>
                {columns.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    style={col.maxWidth ? { maxWidth: col.maxWidth } : undefined}
                    className={cn(
                      "whitespace-nowrap px-3.5 py-3 sm:px-5",
                      col.align === "right" && "text-right",
                      col.nowrap && "whitespace-nowrap",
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
