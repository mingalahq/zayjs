import {
  IconChevronLeft as ChevronLeft,
  IconChevronRight as ChevronRight,
} from "@tabler/icons-react";
import { Button } from "#primitives/button/button";
import { cn } from "#utils";

export interface PaginationProps {
  className?: string;
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

type PageEntry = number | "ellipsis-left" | "ellipsis-right";

function buildPageRange(current: number, total: number, siblingCount = 1): PageEntry[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }

  const left = Math.max(2, current - siblingCount);
  const right = Math.min(total - 1, current + siblingCount);
  const entries: PageEntry[] = [1];

  if (left > 2) {
    entries.push("ellipsis-left");
  }

  for (let p = left; p <= right; p += 1) {
    entries.push(p);
  }

  if (right < total - 1) {
    entries.push("ellipsis-right");
  }

  entries.push(total);

  return entries;
}

export function Pagination({
  className,
  page: requestedPage,
  totalPages,
  onPageChange,
}: PaginationProps) {
  if (totalPages <= 1) {
    return null;
  }

  const safeRequestedPage = Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1;
  const page = Math.min(Math.max(1, safeRequestedPage), totalPages);
  const pages = buildPageRange(page, totalPages);

  return (
    <nav
      aria-label="Pagination"
      className={cn("flex items-center justify-center gap-1", className)}
    >
      <Button
        variant="ghost"
        size="sm"
        aria-label="Previous page"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>
      {pages.map((entry) =>
        typeof entry === "number" ? (
          <Button
            key={entry}
            variant={entry === page ? "primary" : "ghost"}
            size="sm"
            aria-current={entry === page ? "page" : undefined}
            onClick={() => onPageChange(entry)}
          >
            {entry}
          </Button>
        ) : (
          <span key={entry} aria-hidden="true" className="px-1.5 text-xs text-fg-subtle">
            …
          </span>
        ),
      )}
      <Button
        variant="ghost"
        size="sm"
        aria-label="Next page"
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
    </nav>
  );
}
