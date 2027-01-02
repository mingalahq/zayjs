import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "#utils";

export interface KeyValueRowProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  mono?: boolean;
  stackOnMobile?: boolean;
  label: ReactNode;
  value: ReactNode;
}

export const KeyValueRow = forwardRef<HTMLDivElement, KeyValueRowProps>(function KeyValueRow(
  { mono = false, stackOnMobile = false, className, label, value, ...props },
  ref,
) {
  return (
    <div
      ref={ref}
      className={cn(
        "flex gap-3 text-sm",
        stackOnMobile
          ? "flex-col sm:flex-row sm:items-center sm:justify-between"
          : "items-center justify-between",
        className,
      )}
      {...props}
    >
      <span className="min-w-0 text-fg-muted">{label}</span>
      <span
        className={cn(
          "shrink-0 font-medium text-fg tabular-nums",
          mono ? "font-mono text-xs break-all" : "whitespace-nowrap",
        )}
      >
        {value}
      </span>
    </div>
  );
});
