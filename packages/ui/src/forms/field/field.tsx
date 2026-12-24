import { Field as BaseField } from "@base-ui/react/field";
import type { ReactNode } from "react";
import { cn } from "#utils";

export interface FormFieldProps {
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  className,
  children,
}: FormFieldProps) {
  return (
    <BaseField.Root invalid={Boolean(error)} className={cn("space-y-1.5", className)}>
      <BaseField.Label
        htmlFor={htmlFor}
        className="block text-xs font-medium text-[var(--zay-fg,#334155)]"
      >
        {label}
        {required && (
          <span aria-hidden="true" className="ml-0.5 text-[var(--zay-danger,#f43f5e)]">
            *
          </span>
        )}
      </BaseField.Label>
      {children}
      {error ? (
        <BaseField.Error
          match
          className="block text-xs font-medium text-[var(--zay-danger,#e11d48)]"
        >
          {error}
        </BaseField.Error>
      ) : (
        hint && (
          <BaseField.Description className="block text-xs text-[var(--zay-fg-subtle,#94a3b8)]">
            {hint}
          </BaseField.Description>
        )
      )}
    </BaseField.Root>
  );
}

export { BaseField };
