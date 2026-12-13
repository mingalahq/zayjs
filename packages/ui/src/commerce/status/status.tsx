import { Badge, type BadgeVariant } from "#data-display/badge/badge";
import { cn } from "#utils";

const DOT_CLASSES: Record<BadgeVariant, string> = {
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-rose-500",
  accent: "bg-indigo-500",
  neutral: "bg-slate-400",
  outline: "bg-slate-400",
};

export function resolveStatusVariant(status: string): BadgeVariant {
  const lower = status.toLowerCase();

  if (
    lower === "published" ||
    lower === "active" ||
    lower === "captured" ||
    lower === "fulfilled" ||
    lower === "delivered" ||
    lower === "completed" ||
    lower === "created" ||
    lower === "in_stock" ||
    lower === "paid"
  ) {
    return "success";
  }

  if (lower === "shipped") {
    return "accent";
  }

  if (
    lower === "authorized" ||
    lower === "partially_fulfilled" ||
    lower === "partially_shipped" ||
    lower === "partially_delivered" ||
    lower === "partially_captured" ||
    lower === "partially_refunded" ||
    lower === "pending" ||
    lower === "requested" ||
    lower === "low_stock"
  ) {
    return "warning";
  }

  if (
    lower === "canceled" ||
    lower === "rejected" ||
    lower === "refunded" ||
    lower === "out_of_stock" ||
    lower === "failed"
  ) {
    return "danger";
  }

  return "neutral";
}

export interface StatusBadgeProps {
  status: string;
  className?: string;
}

export function StatusBadge({ status, className }: StatusBadgeProps) {
  const variant = resolveStatusVariant(status);
  const label = status.replace(/_/g, " ");

  return (
    <Badge variant={variant} aria-label={`Status: ${label}`} className={className}>
      <span aria-hidden="true" className={cn("h-1.5 w-1.5 rounded-full", DOT_CLASSES[variant])} />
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

export interface StockIndicatorProps {
  quantity: number;
  lowStockThreshold?: number;
  allowBackorder?: boolean;
  className?: string;
}

type StockStatus = "in_stock" | "low_stock" | "backorder" | "out_of_stock";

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
  quantity,
  lowStockThreshold = 5,
  allowBackorder = false,
  className,
}: StockIndicatorProps) {
  const status = resolveStockStatus(quantity, lowStockThreshold, allowBackorder);
  const label = formatStockLabel(status, quantity);
  const variant = resolveStatusVariant(status);

  return (
    <Badge variant={variant} className={className}>
      <span aria-hidden="true" className={cn("h-1.5 w-1.5 rounded-full", DOT_CLASSES[variant])} />
      <span>{label}</span>
    </Badge>
  );
}
