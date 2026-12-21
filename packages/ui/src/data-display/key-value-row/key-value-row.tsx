import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "#utils";

export interface KeyValueRowProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  label: ReactNode;
  value: ReactNode;
  mono?: boolean;
  stackOnMobile?: boolean;
}

export const KeyValueRow = forwardRef<HTMLDivElement, KeyValueRowProps>(function KeyValueRow(
  { label, value, mono = false, stackOnMobile = false, className, ...props },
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
      <span className="min-w-0 text-[var(--zay-fg-muted,#475569)]">{label}</span>
      <span
        className={cn(
          "shrink-0 font-medium text-[var(--zay-fg,#0f172a)] tabular-nums",
          mono ? "font-mono text-xs break-all" : "whitespace-nowrap",
        )}
      >
        {value}
      </span>
    </div>
  );
});
