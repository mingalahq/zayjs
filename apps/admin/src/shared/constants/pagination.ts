export const DEFAULT_PAGE_SIZE = 20;

export function clampPaginationOffset(offset: number, totalCount: number, limit: number): number {
  if (totalCount <= 0 || limit <= 0) {
    return 0;
  }

  const maxValidOffset = Math.floor((totalCount - 1) / limit) * limit;
  return Math.min(Math.max(0, offset), maxValidOffset);
}
