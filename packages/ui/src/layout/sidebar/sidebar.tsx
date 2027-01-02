import type { AnchorHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { cn } from "#utils";

export interface SidebarItemProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  active?: boolean;
  icon?: ReactNode;
}

export function Sidebar({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <aside
      className={cn(
        "flex h-full w-64 shrink-0 flex-col border-r border-border bg-surface",
        className,
      )}
      {...props}
    />
  );
}

export function SidebarHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("border-b border-border-subtle px-4 py-3.5", className)} {...props} />;
}

export function SidebarContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex-1 space-y-4 overflow-y-auto px-3 py-4", className)} {...props} />;
}

export function SidebarFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("border-t border-border-subtle px-4 py-3", className)} {...props} />;
}

export function SidebarGroup({
  label,
  className,
  children,
}: {
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("space-y-1", className)}>
      {label && (
        <p className="px-2.5 text-[11px] font-semibold tracking-wider text-fg-subtle uppercase">
          {label}
        </p>
      )}
      <nav aria-label={label} className="space-y-0.5">
        {children}
      </nav>
    </div>
  );
}

export function SidebarItem({
  active = false,
  className,
  icon,
  children,
  ...props
}: SidebarItemProps) {
  return (
    <a
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium transition-colors",
        active
          ? "bg-primary text-primary-fg"
          : "text-fg-muted hover:bg-surface-muted hover:text-fg",
        className,
      )}
      {...props}
    >
      {icon && <span className="shrink-0">{icon}</span>}
      <span className="truncate">{children}</span>
    </a>
  );
}
