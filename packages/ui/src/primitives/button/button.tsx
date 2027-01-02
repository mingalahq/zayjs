import { Button as BaseButton } from "@base-ui/react/button";
import { type ComponentPropsWithoutRef, forwardRef } from "react";
import { Spinner } from "#feedback/spinner/spinner";
import { cn } from "#utils";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "danger" | "link";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ComponentPropsWithoutRef<typeof BaseButton> {
  loading?: boolean;
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "border border-primary bg-primary text-primary-fg shadow-xs hover:opacity-90 active:opacity-95",
  secondary:
    "border border-border bg-surface-subtle text-fg shadow-xs hover:bg-surface-muted active:bg-surface-muted",
  outline:
    "border border-border bg-surface-subtle text-fg-muted hover:bg-surface-muted hover:text-fg active:bg-surface-muted data-[popup-open]:bg-surface-muted data-[popup-open]:text-fg",
  ghost:
    "text-fg-muted hover:bg-surface-muted hover:text-fg data-[popup-open]:bg-surface-muted data-[popup-open]:text-fg",
  danger: "border border-danger bg-danger text-white shadow-xs hover:opacity-90 active:opacity-95",
  link: "text-fg underline-offset-4 hover:underline",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "px-2.5 py-1 text-xs",
  md: "px-3 py-1.5 text-xs",
  lg: "px-4 py-2 text-sm",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    loading = false,
    disabled,
    variant = "primary",
    size = "md",
    type = "button",
    children,
    className,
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
        "inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45 disabled:cursor-not-allowed disabled:opacity-45",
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
