import {
  IconAlertCircle as AlertCircle,
  IconCircleCheck as CheckCircle2,
  IconInfoCircle as Info,
  IconAlertTriangle as TriangleAlert,
} from "@tabler/icons-react";
import { forwardRef, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "#utils";

export type AlertVariant = "info" | "success" | "warning" | "danger";

export interface AlertProps extends HTMLAttributes<HTMLDivElement> {
  variant?: AlertVariant;
  title?: string;
  icon?: ReactNode;
}

const VARIANT_CLASSES: Record<AlertVariant, string> = {
  info: "bg-indigo-50/80 text-indigo-900 ring-indigo-200",
  success: "bg-emerald-50/80 text-emerald-900 ring-emerald-200",
  warning: "bg-amber-50/80 text-amber-900 ring-amber-200",
  danger: "bg-rose-50/80 text-rose-900 ring-rose-200",
};

const DEFAULT_ICONS: Record<AlertVariant, ReactNode> = {
  info: <Info className="h-4 w-4 shrink-0 text-indigo-600" />,
  success: <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />,
  warning: <TriangleAlert className="h-4 w-4 shrink-0 text-amber-600" />,
  danger: <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />,
};

export const Alert = forwardRef<HTMLDivElement, AlertProps>(function Alert(
  { className, variant = "info", title, icon, children, ...props },
  ref,
) {
  return (
    <div
      ref={ref}
      role={variant === "danger" || variant === "warning" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-3 rounded-2xl p-4 text-sm ring-1",
        VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    >
      <span className="mt-0.5">{icon ?? DEFAULT_ICONS[variant]}</span>
      <div className="min-w-0 flex-1 space-y-0.5">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-xs opacity-90">{children}</div>}
      </div>
    </div>
  );
});
