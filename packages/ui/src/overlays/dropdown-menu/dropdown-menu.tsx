import { Menu as BaseMenu } from "@base-ui/react/menu";
import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "#utils";

export interface DropdownMenuProps {
  open?: boolean;
  defaultOpen?: boolean;
  children: ReactNode;
  onOpenChange?: (open: boolean) => void;
}

export interface DropdownMenuContentProps extends HTMLAttributes<HTMLDivElement> {
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  sideOffset?: number;
}

export interface DropdownMenuItemProps {
  disabled?: boolean;
  destructive?: boolean;
  className?: string;
  children: ReactNode;
  onSelect?: () => void;
  onClick?: () => void;
}

export function DropdownMenu({ open, defaultOpen, children, onOpenChange }: DropdownMenuProps) {
  return (
    <BaseMenu.Root open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
      {children}
    </BaseMenu.Root>
  );
}

export const DropdownMenuTrigger = BaseMenu.Trigger;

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
              "min-w-44 rounded-xl bg-surface p-1.5 shadow-xl ring-1 ring-border outline-none",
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

export function DropdownMenuItem({
  disabled,
  destructive,
  className,
  children,
  onSelect,
  onClick,
}: DropdownMenuItemProps) {
  return (
    <BaseMenu.Item
      disabled={disabled}
      onClick={() => {
        onSelect?.();
        onClick?.();
      }}
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none transition data-[highlighted]:bg-surface-muted data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40",
        destructive ? "text-danger" : "text-fg data-[highlighted]:text-fg",
        className,
      )}
    >
      {children}
    </BaseMenu.Item>
  );
}

export function DropdownMenuSeparator({ className }: { className?: string }) {
  return <BaseMenu.Separator className={cn("my-1 h-px bg-surface-muted", className)} />;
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
      className={cn("px-2.5 py-1 text-[11px] font-semibold text-fg-subtle uppercase", className)}
    >
      {children}
    </div>
  );
}
