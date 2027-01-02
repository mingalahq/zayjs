import { Field as BaseField } from "@base-ui/react/field";
import type { ReactNode } from "react";
import { cn } from "#utils";

export interface FormFieldProps {
  required?: boolean;
  label: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  className?: string;
  children: ReactNode;
}

export function Field({
  required,
  label,
  htmlFor,
  hint,
  error,
  className,
  children,
}: FormFieldProps) {
  return (
    <BaseField.Root invalid={Boolean(error)} className={cn("space-y-1.5", className)}>
      <BaseField.Label htmlFor={htmlFor} className="block text-xs font-medium text-fg">
        {label}
        {required && (
          <span aria-hidden="true" className="ml-0.5 text-danger">
            *
          </span>
        )}
      </BaseField.Label>
      {children}
      {error ? (
        <BaseField.Error match className="block text-xs font-medium text-danger">
          {error}
        </BaseField.Error>
      ) : (
        hint && (
          <BaseField.Description className="block text-xs text-fg-subtle">
            {hint}
          </BaseField.Description>
        )
      )}
    </BaseField.Root>
  );
}

export { BaseField };
