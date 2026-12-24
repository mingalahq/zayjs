import { forwardRef, type HTMLAttributes } from "react";
import { cn } from "#utils";

export type SkeletonVariant = "default" | "circular" | "text";

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  variant?: SkeletonVariant;
}

const VARIANT_CLASSES: Record<SkeletonVariant, string> = {
  default: "rounded-lg",
  circular: "rounded-full",
  text: "h-4 w-full rounded-md",
};

export const Skeleton = forwardRef<HTMLDivElement, SkeletonProps>(function Skeleton(
  { className, variant = "default", ...props },
  ref,
) {
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={cn(
        "animate-pulse bg-[var(--zay-bg-muted,#f1f5f9)]",
        VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    />
  );
});
