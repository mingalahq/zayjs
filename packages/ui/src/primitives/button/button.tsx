import { Button as BaseButton } from "@base-ui/react/button";
import { type ComponentPropsWithoutRef, forwardRef } from "react";
import { Spinner } from "#feedback/spinner/spinner";
import { cn } from "#utils";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "danger" | "link";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ComponentPropsWithoutRef<typeof BaseButton> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--zay-primary,#0f172a)] text-[var(--zay-primary-fg,#ffffff)] hover:opacity-90 active:opacity-95",
  secondary:
    "bg-[var(--zay-bg-muted,#f1f5f9)] text-[var(--zay-fg,#0f172a)] hover:opacity-85 active:opacity-95",
  outline:
    "border border-[var(--zay-border,rgba(15,23,42,0.1))] bg-[var(--zay-bg-subtle,#f8fafc)] text-[var(--zay-fg-muted,#475569)] hover:bg-[var(--zay-bg-muted,#f1f5f9)] hover:text-[var(--zay-fg,#0f172a)] active:bg-[var(--zay-bg-muted,#f1f5f9)] data-[popup-open]:bg-[var(--zay-bg-muted,#f1f5f9)] data-[popup-open]:text-[var(--zay-fg,#0f172a)]",
  ghost:
    "text-[var(--zay-fg-muted,#475569)] hover:bg-[var(--zay-bg-muted,#f1f5f9)] hover:text-[var(--zay-fg,#0f172a)] data-[popup-open]:bg-[var(--zay-bg-muted,#f1f5f9)] data-[popup-open]:text-[var(--zay-fg,#0f172a)]",
  danger: "bg-[var(--zay-danger,#e11d48)] text-white hover:opacity-90 active:opacity-95",
  link: "text-[var(--zay-fg,#0f172a)] underline-offset-4 hover:underline",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "px-3 py-1.5 text-xs",
  md: "px-4 py-2 text-sm",
  lg: "px-5 py-2.5 text-sm",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    className,
    variant = "primary",
    size = "md",
    type = "button",
    loading = false,
    disabled,
    children,
    ...props
  },
  ref,
) {
  const isDisabled = Boolean(disabled || loading);

  return (
    <BaseButton
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--zay-ring,#0f172a)] focus-visible:ring-offset-1 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45 disabled:cursor-not-allowed disabled:opacity-45",
        variant !== "link" && SIZE_CLASSES[size],
        VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    >
      {loading && <Spinner size={size === "lg" ? "sm" : "xs"} />}
      {children}
    </BaseButton>
  );
});
