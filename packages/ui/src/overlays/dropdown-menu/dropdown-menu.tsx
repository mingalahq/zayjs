import { Menu as BaseMenu } from "@base-ui/react/menu";
import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "#utils";

export interface DropdownMenuProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}

export function DropdownMenu({ open, defaultOpen, onOpenChange, children }: DropdownMenuProps) {
  return (
    <BaseMenu.Root open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
      {children}
    </BaseMenu.Root>
  );
}

export const DropdownMenuTrigger = BaseMenu.Trigger;

export interface DropdownMenuContentProps extends HTMLAttributes<HTMLDivElement> {
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  sideOffset?: number;
}

export const DropdownMenuContent = forwardRef<HTMLDivElement, DropdownMenuContentProps>(
  function DropdownMenuContent(
    { className, side = "bottom", align = "end", sideOffset = 6, children, ...props },
    ref,
  ) {
    return (
      <BaseMenu.Portal>
        <BaseMenu.Positioner
          side={side}
          align={align}
          sideOffset={sideOffset}
          className="z-50 outline-none"
        >
          <BaseMenu.Popup
            ref={ref}
            className={cn(
              "min-w-44 rounded-xl bg-[var(--zay-bg,#ffffff)] p-1.5 shadow-xl ring-1 ring-[var(--zay-border,rgba(15,23,42,0.1))] outline-none",
              className,
            )}
            {...props}
          >
            {children}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    );
  },
);

export interface DropdownMenuItemProps {
  onSelect?: () => void;
  onClick?: () => void;
  disabled?: boolean;
  destructive?: boolean;
  className?: string;
  children: ReactNode;
}

export function DropdownMenuItem({
  onSelect,
  onClick,
  disabled,
  destructive,
  className,
  children,
}: DropdownMenuItemProps) {
  return (
    <BaseMenu.Item
      disabled={disabled}
      onClick={() => {
        onSelect?.();
        onClick?.();
      }}
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none transition data-[highlighted]:bg-[var(--zay-bg-muted,#f1f5f9)] data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40",
        destructive
          ? "text-[var(--zay-danger,#e11d48)]"
          : "text-[var(--zay-fg,#334155)] data-[highlighted]:text-[var(--zay-fg,#0f172a)]",
        className,
      )}
    >
      {children}
    </BaseMenu.Item>
  );
}

export function DropdownMenuSeparator({ className }: { className?: string }) {
  return (
    <BaseMenu.Separator className={cn("my-1 h-px bg-[var(--zay-bg-muted,#f1f5f9)]", className)} />
  );
}

export function DropdownMenuLabel({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "px-2.5 py-1 text-[11px] font-semibold text-[var(--zay-fg-subtle,#94a3b8)] uppercase",
        className,
      )}
    >
      {children}
    </div>
  );
}
