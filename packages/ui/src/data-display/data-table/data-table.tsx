import {
  IconArrowDown as ArrowDown,
  IconArrowUp as ArrowUp,
  IconArrowsSort as ArrowUpDown,
} from "@tabler/icons-react";
import { type MouseEvent, type ReactNode, useMemo, useState } from "react";
import { cn } from "#utils";
import { Pagination } from "../pagination/pagination.js";
import { Skeleton } from "../skeleton/skeleton.js";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../table/table.js";

export interface DataTableSort {
  id: string;
  dir: "asc" | "desc";
}

export interface DataTableColumn<T> {
  id: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** Value used for local sorting. */
  sortValue?: (row: T) => string | number;
  /**
   * Marks a column the caller sorts through `onSortChange`. `false` disables sorting even when
   * `sortValue` is set.
   */
  sortable?: boolean;
  className?: string;
}

export interface DataTableProps<T> {
  data: T[];
  columns: DataTableColumn<T>[];
  getRowKey: (row: T, index: number) => string;
  loading?: boolean;
  emptyState?: ReactNode;
  /** Rows per page, rounded down. Values below 1 disable pagination. */
  pageSize?: number;
  sort?: DataTableSort | null;
  onSortChange?: (sort: DataTableSort | null) => void;
  onRowClick?: (row: T) => void;
  className?: string;
}

const INTERACTIVE_SELECTOR = [
  "a",
  "button",
  "input",
  "label",
  "select",
  "summary",
  "textarea",
  "[role=button]",
  "[role=checkbox]",
  "[role=combobox]",
  "[role=link]",
  "[role=menuitem]",
  "[role=radio]",
  "[role=switch]",
].join(",");

const textCollator = new Intl.Collator("en");

/** True for clicks on a control in the row, or in a menu or dialog portaled out of it. */
function isNestedInteraction(event: MouseEvent<HTMLTableRowElement>): boolean {
  if (!(event.target instanceof Element)) {
    return false;
  }

  const target = event.target;

  if (!event.currentTarget.contains(target)) {
    return true;
  }

  return target.closest(INTERACTIVE_SELECTOR) !== null;
}

function isEmptySortValue(value: string | number | null | undefined): boolean {
  return value === null || value === undefined || value === "" || Number.isNaN(value);
}

/** Orders numbers before text and keeps empty values last in both directions. */
function compareSortValues(
  a: string | number,
  b: string | number,
  dir: DataTableSort["dir"],
): number {
  const aEmpty = isEmptySortValue(a);
  const bEmpty = isEmptySortValue(b);

  if (aEmpty || bEmpty) {
    return Number(aEmpty) - Number(bEmpty);
  }

  let result: number;

  if (typeof a === "number" && typeof b === "number") {
    result = a < b ? -1 : Number(a > b);
  } else if (typeof a === "string" && typeof b === "string") {
    result = textCollator.compare(a, b);
  } else {
    result = typeof a === "number" ? -1 : 1;
  }

  return dir === "asc" ? result : -result;
}

export function DataTable<T>({
  data,
  columns,
  getRowKey,
  loading = false,
  emptyState,
  pageSize,
  sort: controlledSort,
  onSortChange,
  onRowClick,
  className,
}: DataTableProps<T>) {
  const [internalSort, setInternalSort] = useState<DataTableSort | null>(null);
  const [page, setPage] = useState(1);

  const activeSort = controlledSort !== undefined ? controlledSort : internalSort;

  const sortedData = useMemo(() => {
    if (!activeSort || controlledSort !== undefined) {
      return data;
    }

    const col = columns.find((c) => c.id === activeSort.id);

    if (!col?.sortValue || col.sortable === false) {
      return data;
    }

    const getVal = col.sortValue;

    return [...data].sort((a, b) => compareSortValues(getVal(a), getVal(b), activeSort.dir));
  }, [data, columns, activeSort, controlledSort]);

  const activePageSize =
    pageSize !== undefined && Number.isFinite(pageSize) && pageSize >= 1
      ? Math.floor(pageSize)
      : null;
  const totalPages = activePageSize
    ? Math.max(1, Math.ceil(sortedData.length / activePageSize))
    : 1;
  const safePage = Math.min(page, totalPages);

  // Forget a page that no longer exists, so later data growth doesn't jump back to it.
  if (!loading && page !== safePage) {
    setPage(safePage);
  }

  const pagedData = activePageSize
    ? sortedData.slice((safePage - 1) * activePageSize, safePage * activePageSize)
    : sortedData;

  if (loading) {
    return (
      <div className={cn("space-y-2", className)}>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  }

  if (data.length === 0 && emptyState) {
    return <>{emptyState}</>;
  }

  const canSortColumn = (col: DataTableColumn<T>): boolean => {
    if (col.sortable === false) {
      return false;
    }

    if (controlledSort !== undefined) {
      return Boolean(onSortChange && (col.sortValue || col.sortable));
    }

    return Boolean(col.sortValue || (col.sortable && onSortChange));
  };

  const toggleSort = (colId: string) => {
    setPage(1);

    let nextSort: DataTableSort | null = null;

    if (!activeSort || activeSort.id !== colId) {
      nextSort = { id: colId, dir: "asc" };
    } else if (activeSort.dir === "asc") {
      nextSort = { id: colId, dir: "desc" };
    }

    if (controlledSort === undefined) {
      setInternalSort(nextSort);
    }

    onSortChange?.(nextSort);
  };

  return (
    <div className={cn("space-y-3", className)}>
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((col) => {
              const isSortable = canSortColumn(col);
              const isActiveSort = activeSort?.id === col.id;
              let ariaSort: "ascending" | "descending" | "none" | undefined;

              if (isActiveSort) {
                ariaSort = activeSort.dir === "asc" ? "ascending" : "descending";
              } else if (isSortable) {
                ariaSort = "none";
              }

              let sortIcon = <ArrowUpDown className="h-3 w-3 opacity-50" aria-hidden="true" />;

              if (isActiveSort) {
                sortIcon =
                  activeSort.dir === "asc" ? (
                    <ArrowUp className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <ArrowDown className="h-3 w-3" aria-hidden="true" />
                  );
              }

              return (
                <TableHead key={col.id} aria-sort={ariaSort} className={col.className}>
                  {isSortable ? (
                    <button
                      type="button"
                      onClick={() => toggleSort(col.id)}
                      className="inline-flex cursor-pointer items-center gap-1 hover:text-fg"
                    >
                      <span>{col.header}</span>
                      {sortIcon}
                    </button>
                  ) : (
                    col.header
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {pagedData.map((row, index) => (
            <TableRow
              key={getRowKey(row, index)}
              tabIndex={onRowClick ? 0 : undefined}
              onClick={
                onRowClick
                  ? (event) => {
                      if (!isNestedInteraction(event)) {
                        onRowClick(row);
                      }
                    }
                  : undefined
              }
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
              className={
                onRowClick
                  ? "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  : undefined
              }
            >
              {columns.map((col) => (
                <TableCell key={col.id} className={col.className}>
                  {col.cell(row)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {activePageSize !== null && (
        <Pagination page={safePage} totalPages={totalPages} onPageChange={setPage} />
      )}
    </div>
  );
}
