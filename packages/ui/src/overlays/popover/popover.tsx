import { Popover as BasePopover } from "@base-ui/react/popover";
import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "#utils";

export interface PopoverProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}

export function Popover({ open, defaultOpen, onOpenChange, children }: PopoverProps) {
  return (
    <BasePopover.Root open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
      {children}
    </BasePopover.Root>
  );
}

export const PopoverTrigger = BasePopover.Trigger;
export const PopoverClose = BasePopover.Close;

export interface PopoverContentProps extends HTMLAttributes<HTMLDivElement> {
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  sideOffset?: number;
}

export const PopoverContent = forwardRef<HTMLDivElement, PopoverContentProps>(
  function PopoverContent(
    { className, side = "bottom", align = "center", sideOffset = 8, children, ...props },
    ref,
  ) {
    return (
      <BasePopover.Portal>
        <BasePopover.Positioner
          side={side}
          align={align}
          sideOffset={sideOffset}
          className="z-50 outline-none"
        >
          <BasePopover.Popup
            ref={ref}
            className={cn(
              "w-72 rounded-2xl text-[var(--zay-fg,inherit)] bg-[var(--zay-bg,#ffffff)] p-4 shadow-xl ring-1 ring-[var(--zay-border,rgba(15,23,42,0.1))] outline-none",
              className,
            )}
            {...props}
          >
            {children}
          </BasePopover.Popup>
        </BasePopover.Positioner>
      </BasePopover.Portal>
    );
  },
);
