import { Button as BaseButton } from "@base-ui/react/button";
import { IconX as X } from "@tabler/icons-react";
import { type ComponentPropsWithoutRef, forwardRef } from "react";
import { cn } from "#utils";

export type ChipSize = "sm" | "md";

export interface ChipProps extends ComponentPropsWithoutRef<typeof BaseButton> {
  active?: boolean;
  size?: ChipSize;
  onRemove?: () => void;
  removeLabel?: string;
}

const SIZE_CLASSES: Record<ChipSize, string> = {
  sm: "px-2.5 py-1 text-xs rounded-lg",
  md: "px-3.5 py-1.5 text-xs rounded-full",
};

export const Chip = forwardRef<HTMLButtonElement, ChipProps>(function Chip(
  {
    className,
    active = false,
    size = "sm",
    onRemove,
    removeLabel = "Remove",
    type = "button",
    disabled,
    children,
    ...props
  },
  ref,
) {
  if (onRemove) {
    return (
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium transition",
          SIZE_CLASSES[size],
          active ? "bg-primary text-primary-fg" : "bg-surface-muted text-fg",
          className,
        )}
      >
        <span>{children}</span>
        <BaseButton
          ref={ref}
          type="button"
          aria-label={removeLabel}
          disabled={disabled}
          onClick={onRemove}
          className="relative inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full opacity-70 transition before:absolute before:-inset-1 before:content-[''] hover:bg-black/10 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
          {...props}
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </BaseButton>
      </span>
    );
  }

  return (
    <BaseButton
      ref={ref}
      type={type}
      disabled={disabled}
      aria-pressed={active}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
        SIZE_CLASSES[size],
        active
          ? "bg-primary text-primary-fg"
          : "bg-surface-muted text-fg-muted hover:opacity-85 hover:text-fg",
        className,
      )}
      {...props}
    >
      {children}
    </BaseButton>
  );
});
