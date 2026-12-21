import { forwardRef, type HTMLAttributes } from "react";
import { cn } from "#utils";

export type HeadingTag = "h1" | "h2" | "h3" | "h4";
export type HeadingSize = "xs" | "sm" | "md" | "lg";

export interface HeadingProps extends HTMLAttributes<HTMLHeadingElement> {
  as?: HeadingTag;
  size?: HeadingSize;
}

const HEADING_SIZE_CLASSES: Record<HeadingSize, string> = {
  xs: "text-xs font-semibold uppercase tracking-wide text-[var(--zay-fg-muted,#475569)]",
  sm: "text-sm font-semibold text-[var(--zay-fg,#0f172a)]",
  md: "text-base font-semibold text-[var(--zay-fg,#0f172a)]",
  lg: "text-xl font-semibold tracking-tight text-[var(--zay-fg,#0f172a)]",
};

export const Heading = forwardRef<HTMLHeadingElement, HeadingProps>(function Heading(
  { as = "h2", size = "sm", className, children, ...props },
  ref,
) {
  const Tag = as;

  return (
    <Tag ref={ref} className={cn(HEADING_SIZE_CLASSES[size], className)} {...props}>
      {children}
    </Tag>
  );
});

export type TextTag = "p" | "span" | "div";
export type TextSize = "xs" | "sm" | "md";
export type TextTone = "default" | "muted" | "subtle" | "mono" | "danger" | "success";

export interface TextProps extends HTMLAttributes<HTMLElement> {
  as?: TextTag;
  size?: TextSize;
  tone?: TextTone;
}

const TEXT_SIZE_CLASSES: Record<TextSize, string> = {
  xs: "text-xs",
  sm: "text-sm",
  md: "text-base",
};

const TEXT_TONE_CLASSES: Record<TextTone, string> = {
  default: "text-[var(--zay-fg,#0f172a)]",
  muted: "text-[var(--zay-fg-muted,#475569)]",
  subtle: "text-[var(--zay-fg-subtle,#94a3b8)]",
  mono: "font-mono text-[var(--zay-fg-muted,#475569)]",
  danger: "text-[var(--zay-danger,#e11d48)]",
  success: "text-[var(--zay-success,#059669)]",
};

export const Text = forwardRef<HTMLElement, TextProps>(function Text(
  { as = "p", size = "sm", tone = "default", className, children, ...props },
  ref,
) {
  const Tag = as;

  return (
    <Tag
      ref={ref as never}
      className={cn(TEXT_SIZE_CLASSES[size], TEXT_TONE_CLASSES[tone], className)}
      {...props}
    >
      {children}
    </Tag>
  );
});
