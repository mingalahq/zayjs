import { ScrollArea as BaseScrollArea } from "@base-ui/react/scroll-area";
import { forwardRef, type HTMLAttributes } from "react";
import { cn } from "#utils";

export const ScrollArea = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  function ScrollArea({ className, children, ...props }, ref) {
    return (
      <BaseScrollArea.Root
        ref={ref}
        className={cn("relative overflow-hidden", className)}
        {...props}
      >
        <BaseScrollArea.Viewport className="h-full w-full overscroll-contain">
          <BaseScrollArea.Content>{children}</BaseScrollArea.Content>
        </BaseScrollArea.Viewport>
        <BaseScrollArea.Scrollbar
          orientation="vertical"
          className="flex w-2 touch-none p-0.5 select-none"
        >
          <BaseScrollArea.Thumb className="w-full rounded-full bg-[var(--zay-fg-subtle,#cbd5e1)]" />
        </BaseScrollArea.Scrollbar>
      </BaseScrollArea.Root>
    );
  },
);
