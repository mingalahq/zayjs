import { forwardRef, type HTMLAttributes } from "react";
import { cn } from "#utils";

export type IconBoxTone = "neutral" | "accent" | "primary" | "success" | "warning" | "danger";
export type IconBoxSize = "sm" | "md" | "lg";

export interface IconBoxProps extends HTMLAttributes<HTMLDivElement> {
  tone?: IconBoxTone;
  size?: IconBoxSize;
}

const TONE_CLASSES: Record<IconBoxTone, string> = {
  neutral: "bg-surface-muted text-fg-muted",
  accent: "bg-accent-bg text-accent",
  primary: "bg-primary text-primary-fg",
  success: "bg-success-bg text-success",
  warning: "bg-warning-bg text-warning",
  danger: "bg-danger-bg text-danger",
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
