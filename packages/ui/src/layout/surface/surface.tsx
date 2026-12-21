import { forwardRef, type HTMLAttributes } from "react";
import { cn } from "#utils";

export type SurfaceVariant = "subtle" | "bordered" | "interactive" | "accent";
export type SurfacePadding = "none" | "sm" | "md";

export interface SurfaceProps extends HTMLAttributes<HTMLDivElement> {
  variant?: SurfaceVariant;
  padding?: SurfacePadding;
}

const VARIANT_CLASSES: Record<SurfaceVariant, string> = {
  subtle: "rounded-xl bg-[var(--zay-bg-subtle,#f8fafc)]",
  bordered:
    "rounded-xl bg-[var(--zay-bg-subtle,#f8fafc)] ring-1 ring-[var(--zay-border-subtle,rgba(15,23,42,0.06))]",
  interactive:
    "rounded-xl bg-[var(--zay-bg-subtle,#f8fafc)] ring-1 ring-[var(--zay-border-subtle,rgba(15,23,42,0.06))] transition hover:bg-[var(--zay-bg-muted,#f1f5f9)]",
  accent: "rounded-xl bg-[var(--zay-accent-bg,#eef2ff)] ring-1 ring-[var(--zay-accent,#4f46e5)]/30",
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
