import { forwardRef, type HTMLAttributes } from "react";
import { cn } from "#utils";

export type SurfaceVariant = "subtle" | "bordered" | "interactive" | "accent";
export type SurfacePadding = "none" | "sm" | "md";

export interface SurfaceProps extends HTMLAttributes<HTMLDivElement> {
  variant?: SurfaceVariant;
  padding?: SurfacePadding;
}

const VARIANT_CLASSES: Record<SurfaceVariant, string> = {
  subtle: "rounded-xl bg-surface-subtle",
  bordered: "rounded-xl bg-surface-subtle ring-1 ring-border-subtle",
  interactive:
    "rounded-xl bg-surface-subtle ring-1 ring-border-subtle transition hover:bg-surface-muted",
  accent: "rounded-xl bg-accent-bg ring-1 ring-accent/30",
};

const PADDING_CLASSES: Record<SurfacePadding, string> = {
  none: "",
  sm: "px-3 py-2",
  md: "p-3",
};

export const Surface = forwardRef<HTMLDivElement, SurfaceProps>(function Surface(
  { variant = "subtle", padding = "md", className, children, ...props },
  ref,
) {
  return (
    <div
      ref={ref}
      className={cn(VARIANT_CLASSES[variant], PADDING_CLASSES[padding], className)}
      {...props}
    >
      {children}
    </div>
  );
});
