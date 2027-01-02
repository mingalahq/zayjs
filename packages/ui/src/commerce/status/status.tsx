import { Badge, type BadgeVariant } from "#data-display/badge/badge";
import { cn } from "#utils";

export interface StatusBadgeProps {
  status: string;
  className?: string;
}

export interface StockIndicatorProps {
  allowBackorder?: boolean;
  className?: string;
  quantity: number;
  lowStockThreshold?: number;
}

type StockStatus = "in_stock" | "low_stock" | "backorder" | "out_of_stock";

const DOT_CLASSES: Record<BadgeVariant, string> = {
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-rose-500",
  info: "bg-sky-500",
  accent: "bg-violet-500",
  neutral: "bg-neutral-400 dark:bg-neutral-500",
  outline: "bg-neutral-400 dark:bg-neutral-500",
};

const STATUS_VARIANT_MAP: Readonly<Record<string, BadgeVariant>> = {
  enabled: "success",
  published: "success",
  active: "success",
  captured: "success",
  delivered: "success",
  completed: "success",
  in_stock: "success",
  paid: "success",
  disabled: "neutral",
  created: "info",
  fulfilled: "info",
  in_transit: "info",
  shipped: "accent",
  authorized: "warning",
  partially_fulfilled: "warning",
  partially_shipped: "warning",
  partially_delivered: "warning",
  partially_captured: "warning",
  partially_refunded: "warning",
  pending: "warning",
  requested: "warning",
  awaiting_return: "warning",
  low_stock: "warning",
  canceled: "danger",
  rejected: "danger",
  refunded: "danger",
  out_of_stock: "danger",
  failed: "danger",
  error: "danger",
};

export function resolveStatusVariant(status: string): BadgeVariant {
  return STATUS_VARIANT_MAP[status.toLowerCase()] ?? "neutral";
}

export function StatusBadge({ status, className }: StatusBadgeProps) {
  const variant = resolveStatusVariant(status);
  const label = status.replace(/_/g, " ");

  return (
    <Badge
      variant="outline"
      aria-label={`Status: ${label}`}
      className={cn("bg-surface-subtle text-fg-muted", className)}
    >
      <span
        aria-hidden="true"
        className={cn("h-2 w-2 shrink-0 rounded-[2.5px]", DOT_CLASSES[variant])}
      />
      <span>{label}</span>
    </Badge>
  );
}

export function OrderStatus({ status, className }: StatusBadgeProps) {
  return <StatusBadge status={status} className={className} />;
}

export function PaymentStatus({ status, className }: StatusBadgeProps) {
  return <StatusBadge status={status} className={className} />;
}

export function InventoryStatus({ status, className }: StatusBadgeProps) {
  return <StatusBadge status={status} className={className} />;
}

function resolveStockStatus(
  quantity: number,
  lowStockThreshold: number,
  allowBackorder: boolean,
): StockStatus {
  if (quantity <= 0) {
    return allowBackorder ? "backorder" : "out_of_stock";
  }

  if (quantity <= lowStockThreshold) {
    return "low_stock";
  }

  return "in_stock";
}

function formatStockLabel(status: StockStatus, quantity: number): string {
  if (status === "in_stock") {
    return `${quantity} in stock`;
  }

  if (status === "low_stock") {
    return `Low stock (${quantity})`;
  }

  if (status === "backorder") {
    return "Available on backorder";
  }

  return "Out of stock";
}

export function StockIndicator({
  allowBackorder = false,
  className,
  quantity,
  lowStockThreshold = 5,
}: StockIndicatorProps) {
  const status = resolveStockStatus(quantity, lowStockThreshold, allowBackorder);
  const label = formatStockLabel(status, quantity);
  const variant = resolveStatusVariant(status);

  return (
    <Badge variant="outline" className={cn("bg-surface-subtle text-fg-muted", className)}>
      <span
        aria-hidden="true"
        className={cn("h-2 w-2 shrink-0 rounded-[2.5px]", DOT_CLASSES[variant])}
      />
      <span>{label}</span>
    </Badge>
  );
}
