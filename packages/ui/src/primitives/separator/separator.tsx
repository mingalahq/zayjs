import { Separator as BaseSeparator } from "@base-ui/react/separator";
import { type ComponentPropsWithoutRef, forwardRef } from "react";
import { cn } from "#utils";

export interface SeparatorProps extends ComponentPropsWithoutRef<typeof BaseSeparator> {
  orientation?: "horizontal" | "vertical";
}

export const Separator = forwardRef<HTMLDivElement, SeparatorProps>(function Separator(
  { className, orientation = "horizontal", ...props },
  ref,
) {
  return (
    <BaseSeparator
      ref={ref}
      orientation={orientation}
      className={cn(
        "shrink-0 bg-[var(--zay-border,#e2e8f0)]",
        orientation === "horizontal" ? "h-px w-full" : "h-full w-px",
        className,
      )}
      {...props}
    />
  );
});
