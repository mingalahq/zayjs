import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "#utils";

export function TooltipProvider({
  delay = 300,
  children,
}: {
  delay?: number;
  children: ReactNode;
}) {
  return <BaseTooltip.Provider delay={delay}>{children}</BaseTooltip.Provider>;
}

export interface TooltipProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}

export function Tooltip({ open, defaultOpen, onOpenChange, children }: TooltipProps) {
  return (
    <BaseTooltip.Root open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
      {children}
    </BaseTooltip.Root>
  );
}

export const TooltipTrigger = BaseTooltip.Trigger;

export interface TooltipContentProps extends HTMLAttributes<HTMLDivElement> {
  side?: "top" | "bottom" | "left" | "right";
  sideOffset?: number;
}

export const TooltipContent = forwardRef<HTMLDivElement, TooltipContentProps>(
  function TooltipContent({ className, side = "top", sideOffset = 6, children, ...props }, ref) {
    return (
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner side={side} sideOffset={sideOffset} className="z-60 outline-none">
          <BaseTooltip.Popup
            ref={ref}
            className={cn(
              "rounded-lg bg-[var(--zay-primary,#0f172a)] px-2.5 py-1 text-xs font-medium text-[var(--zay-primary-fg,#ffffff)] shadow-md outline-none",
              className,
            )}
            {...props}
          >
            {children}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    );
  },
);
