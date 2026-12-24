import { forwardRef, type LabelHTMLAttributes } from "react";
import { cn } from "#utils";

export interface LabelProps extends LabelHTMLAttributes<HTMLLabelElement> {
  required?: boolean;
}

export const Label = forwardRef<HTMLLabelElement, LabelProps>(function Label(
  { className, htmlFor, required, children, ...props },
  ref,
) {
  return (
    <label
      ref={ref}
      htmlFor={htmlFor}
      className={cn(
        "block text-xs font-medium text-[var(--zay-fg,#334155)] peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
        className,
      )}
      {...props}
    >
      {children}
      {required && (
        <span aria-hidden="true" className="ml-0.5 text-[var(--zay-danger,#f43f5e)]">
          *
        </span>
      )}
    </label>
  );
});
