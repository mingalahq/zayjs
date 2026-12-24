import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "#utils";

export interface EmptyStateProps extends HTMLAttributes<HTMLDivElement> {
  title: string;
  description: string;
  icon?: ReactNode;
  action?: ReactNode;
}

export const EmptyState = forwardRef<HTMLDivElement, EmptyStateProps>(function EmptyState(
  { title, description, icon, action, className, ...props },
  ref,
) {
  return (
    <div
      ref={ref}
      className={cn("flex flex-col items-center justify-center px-6 py-14 text-center", className)}
      {...props}
    >
      {icon && <div className="mb-3 text-[var(--zay-fg-subtle,#94a3b8)]">{icon}</div>}
      <p className="text-sm font-semibold text-[var(--zay-fg,#0f172a)]">{title}</p>
      <p className="mt-1 max-w-sm text-xs text-[var(--zay-fg-muted,#64748b)]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
});
