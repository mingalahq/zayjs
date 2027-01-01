import type { PaginationParams } from "@zay/types";

export type ListQueryValue = string | number | boolean | Date | null | undefined;

export type ListQuerySortFields<T> = Record<string, (item: T) => ListQueryValue>;

function isEmptyQueryValue(value: ListQueryValue): boolean {
  return value === null || value === undefined || value === "";
}

function compareListQueryValues(left: ListQueryValue, right: ListQueryValue): number {
  const leftEmpty = isEmptyQueryValue(left);
  const rightEmpty = isEmptyQueryValue(right);

  if (leftEmpty && rightEmpty) {
    return 0;
  }

  if (leftEmpty) {
    return 1;
  }

  if (rightEmpty) {
    return -1;
  }

  const leftComparable = left instanceof Date ? left.getTime() : left;
  const rightComparable = right instanceof Date ? right.getTime() : right;

  if (typeof leftComparable === "number" && typeof rightComparable === "number") {
    return leftComparable - rightComparable;
  }

  return String(leftComparable).localeCompare(String(rightComparable), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

export function applyListQuery<T>(
  items: readonly T[],
  params: Pick<PaginationParams, "q" | "sort" | "direction">,
  options: {
    searchText?: (item: T) => string;
    sortFields?: ListQuerySortFields<T>;
  } = {},
): T[] {
  const query = params.q?.trim().toLowerCase();
  const searchText = options.searchText;
  const filtered =
    query && searchText
      ? items.filter((item) => searchText(item).toLowerCase().includes(query))
      : [...items];

  const sortAccessor =
    params.sort && options.sortFields && Object.hasOwn(options.sortFields, params.sort)
      ? options.sortFields[params.sort]
      : undefined;

  if (!sortAccessor) {
    return filtered;
  }

  const directionMultiplier = params.direction === "desc" ? -1 : 1;

  return filtered.sort((left, right) => {
    const leftValue = sortAccessor(left);
    const rightValue = sortAccessor(right);
    const comparison = compareListQueryValues(leftValue, rightValue);

    if (isEmptyQueryValue(leftValue) || isEmptyQueryValue(rightValue)) {
      return comparison;
    }

    return directionMultiplier * comparison;
  });
}

export function applyPagination<T>(
  items: T[],
  params: PaginationParams,
  extractSearchText?: (item: T) => string,
  sortFields?: ListQuerySortFields<T>,
): { items: T[]; count: number; limit: number; offset: number } {
  const filtered = applyListQuery(items, params, {
    searchText: extractSearchText,
    sortFields,
  });
  const count = filtered.length;
  const page = filtered.slice(params.offset, params.offset + params.limit);

  return {
    items: page,
    count,
    limit: params.limit,
    offset: params.offset,
  };
}
