import { IconChevronRight as ChevronRight } from "@tabler/icons-react";
import type { AnchorHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { cn } from "#utils";

export function Breadcrumb({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <nav aria-label="Breadcrumb" className={cn("text-xs", className)} {...props} />;
}

export function BreadcrumbList({ className, ...props }: HTMLAttributes<HTMLOListElement>) {
  return (
    <ol
      className={cn(
        "flex flex-wrap items-center gap-1.5 text-[var(--zay-fg-muted,#64748b)]",
        className,
      )}
      {...props}
    />
  );
}

export function BreadcrumbItem({ className, ...props }: HTMLAttributes<HTMLLIElement>) {
  return <li className={cn("inline-flex items-center gap-1.5", className)} {...props} />;
}

export function BreadcrumbLink({ className, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a
      className={cn("transition-colors hover:text-[var(--zay-fg,#0f172a)]", className)}
      {...props}
    />
  );
}

export function BreadcrumbPage({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      aria-current="page"
      className={cn("font-medium text-[var(--zay-fg,#0f172a)]", className)}
      {...props}
    />
  );
}

export function BreadcrumbSeparator({ children }: { children?: ReactNode }) {
  return (
    <li aria-hidden="true" className="text-[var(--zay-fg-subtle,#94a3b8)]">
      {children ?? <ChevronRight className="h-3.5 w-3.5" />}
    </li>
  );
}
