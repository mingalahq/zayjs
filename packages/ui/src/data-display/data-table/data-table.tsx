import {
  IconArrowDown as ArrowDown,
  IconArrowUp as ArrowUp,
  IconArrowsSort as ArrowUpDown,
} from "@tabler/icons-react";
import { type ReactNode, useMemo, useState } from "react";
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
  sortValue?: (row: T) => string | number;
  sortable?: boolean;
  className?: string;
}

export interface DataTableProps<T> {
  data: T[];
  columns: DataTableColumn<T>[];
  getRowKey: (row: T, index: number) => string;
  loading?: boolean;
  emptyState?: ReactNode;
  pageSize?: number;
  sort?: DataTableSort | null;
  onSortChange?: (sort: DataTableSort | null) => void;
  onRowClick?: (row: T) => void;
  className?: string;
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

    if (!col?.sortValue) {
      return data;
    }

    const getVal = col.sortValue;

    return [...data].sort((a, b) => {
      const av = getVal(a);
      const bv = getVal(b);

      if (av === bv) {
        return 0;
      }

      const cmp = av < bv ? -1 : 1;

      return activeSort.dir === "asc" ? cmp : -cmp;
    });
  }, [data, columns, activeSort, controlledSort]);

  const activePageSize = typeof pageSize === "number" && pageSize > 0 ? pageSize : null;
  const totalPages = activePageSize
    ? Math.max(1, Math.ceil(sortedData.length / activePageSize))
    : 1;
  const safePage = Math.min(page, totalPages);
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
              const isSortable = Boolean(col.sortValue || col.sortable);
              const isActiveSort = activeSort?.id === col.id;
              let ariaSort: "ascending" | "descending" | "none" | undefined;

              if (isSortable) {
                if (isActiveSort) {
                  ariaSort = activeSort.dir === "asc" ? "ascending" : "descending";
                } else {
                  ariaSort = "none";
                }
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
                      className="inline-flex cursor-pointer items-center gap-1 hover:text-[var(--zay-fg,#0f172a)]"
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
              className={
                onRowClick
                  ? "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--zay-ring,#0f172a)] focus-visible:ring-inset"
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
