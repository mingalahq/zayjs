import { forwardRef, type HTMLAttributes } from "react";
import { cn } from "#utils";

export type BadgeVariant =
  | "neutral"
  | "success"
  | "info"
  | "accent"
  | "warning"
  | "danger"
  | "outline";
export type BadgeSize = "sm" | "md";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  size?: BadgeSize;
}

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  neutral: "border border-border bg-surface-subtle text-fg-muted",
  success: "border border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  info: "border border-sky-500/20 bg-sky-500/10 text-sky-700 dark:text-sky-400",
  accent: "border border-violet-500/20 bg-violet-500/10 text-violet-700 dark:text-violet-400",
  warning: "border border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  danger: "border border-rose-500/20 bg-rose-500/10 text-rose-700 dark:text-rose-400",
  outline: "border border-border bg-transparent text-fg-muted",
};

const SIZE_CLASSES: Record<BadgeSize, string> = {
  sm: "px-1.5 py-0.5 text-[11px]",
  md: "px-2 py-0.5 text-xs",
};

export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(function Badge(
  { className, variant = "neutral", size = "md", ...props },
  ref,
) {
  return (
    <span
      ref={ref}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md font-medium",
        SIZE_CLASSES[size],
        BADGE_CLASSES[variant],
        className,
      )}
      {...props}
    />
  );
});
