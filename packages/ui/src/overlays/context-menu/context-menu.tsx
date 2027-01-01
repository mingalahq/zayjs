import { ContextMenu as BaseContextMenu } from "@base-ui/react/context-menu";
import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "#utils";

export function ContextMenu({ children }: { children: ReactNode }) {
  return <BaseContextMenu.Root>{children}</BaseContextMenu.Root>;
}

export const ContextMenuTrigger = BaseContextMenu.Trigger;

export const ContextMenuContent = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  function ContextMenuContent({ className, children, ...props }, ref) {
    return (
      <BaseContextMenu.Portal>
        <BaseContextMenu.Positioner className="z-50 outline-none">
          <BaseContextMenu.Popup
            ref={ref}
            className={cn(
              "min-w-44 rounded-xl bg-surface p-1.5 shadow-xl ring-1 ring-border outline-none",
              className,
            )}
            {...props}
          >
            {children}
          </BaseContextMenu.Popup>
        </BaseContextMenu.Positioner>
      </BaseContextMenu.Portal>
    );
  },
);

export function ContextMenuItem({
  onSelect,
  disabled,
  destructive,
  className,
  children,
}: {
  onSelect?: () => void;
  disabled?: boolean;
  destructive?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <BaseContextMenu.Item
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium outline-none transition data-[highlighted]:bg-surface-muted data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40",
        destructive ? "text-danger" : "text-fg",
        className,
      )}
    >
      {children}
    </BaseContextMenu.Item>
  );
}

export function ContextMenuSeparator({ className }: { className?: string }) {
  return <BaseContextMenu.Separator className={cn("my-1 h-px bg-surface-muted", className)} />;
}
