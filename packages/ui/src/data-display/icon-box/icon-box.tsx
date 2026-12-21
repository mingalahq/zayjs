import { forwardRef, type HTMLAttributes } from "react";
import { cn } from "#utils";

export type IconBoxTone = "neutral" | "accent" | "primary" | "success" | "warning" | "danger";
export type IconBoxSize = "sm" | "md" | "lg";

export interface IconBoxProps extends HTMLAttributes<HTMLDivElement> {
  tone?: IconBoxTone;
  size?: IconBoxSize;
}

const TONE_CLASSES: Record<IconBoxTone, string> = {
  neutral: "bg-[var(--zay-bg-muted,#f1f5f9)] text-[var(--zay-fg-muted,#475569)]",
  accent: "bg-[var(--zay-accent-bg,#eef2ff)] text-[var(--zay-accent,#4f46e5)]",
  primary: "bg-[var(--zay-primary,#0f172a)] text-[var(--zay-primary-fg,#ffffff)]",
  success: "bg-[var(--zay-success-bg,#ecfdf5)] text-[var(--zay-success,#059669)]",
  warning: "bg-[var(--zay-warning-bg,#fffbeb)] text-[var(--zay-warning,#d97706)]",
  danger: "bg-[var(--zay-danger-bg,#fff1f2)] text-[var(--zay-danger,#e11d48)]",
};

const SIZE_CLASSES: Record<IconBoxSize, string> = {
  sm: "h-8 w-8 rounded-lg",
  md: "h-9 w-9 rounded-xl",
  lg: "h-10 w-10 rounded-xl",
};

export const IconBox = forwardRef<HTMLDivElement, IconBoxProps>(function IconBox(
  { tone = "neutral", size = "sm", className, children, ...props },
  ref,
) {
  return (
    <div
      ref={ref}
      className={cn(
        "flex shrink-0 items-center justify-center",
        SIZE_CLASSES[size],
        TONE_CLASSES[tone],
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
});
