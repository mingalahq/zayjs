import { type ReactNode, useId } from "react";
import { Badge } from "#data-display/badge/badge";
import { Skeleton } from "#data-display/skeleton/skeleton";
import { Combobox } from "#forms/combobox/combobox";
import { Card } from "#layout/card/card";
import { Select } from "#primitives/select/select";
import { cn } from "#utils";
import { PriceDisplay } from "../pricing/pricing.js";

export interface ProductCardProps {
  title: string;
  subtitle?: string;
  imageUrl?: string | null;
  imageAlt?: string;
  amount: number;
  originalAmount?: number | null;
  currencyCode: string;
  /** Overrides currency-derived precision; leave unset so MMK/JPY/KWD format correctly. */
  decimalDigits?: number;
  badge?: string;
  action?: ReactNode;
  loading?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
  className?: string;
}

export function ProductCard({
  title,
  subtitle,
  imageUrl,
  imageAlt,
  amount,
  originalAmount,
  currencyCode,
  decimalDigits,
  badge,
  action,
  loading = false,
  disabled = false,
  onSelect,
  className,
}: ProductCardProps) {
  if (loading) {
    return (
      <Card className={cn("overflow-hidden p-0 sm:p-0", className)}>
        <Skeleton className="aspect-[4/3] w-full rounded-none" />
        <div className="space-y-3 p-4">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="h-5 w-1/3" />
        </div>
      </Card>
    );
  }

  return (
    <Card className={cn("overflow-hidden p-0 sm:p-0", disabled && "opacity-60", className)}>
      <div className="relative aspect-[4/3] w-full bg-slate-100">
        {imageUrl ? (
          <img src={imageUrl} alt={imageAlt ?? title} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-[var(--zay-fg-subtle,#94a3b8)]">
            No image
          </div>
        )}
        {badge && (
          <Badge variant="accent" size="sm" className="absolute top-3 left-3">
            {badge}
          </Badge>
        )}
      </div>
      <div className="space-y-3 p-4">
        <div>
          {onSelect ? (
            <button
              type="button"
              disabled={disabled}
              onClick={onSelect}
              className="cursor-pointer text-left text-sm font-semibold text-[var(--zay-fg,#0f172a)] hover:underline disabled:cursor-not-allowed"
            >
              {title}
            </button>
          ) : (
            <h3 className="text-sm font-semibold text-[var(--zay-fg,#0f172a)]">{title}</h3>
          )}
          {subtitle && (
            <p className="mt-0.5 text-xs text-[var(--zay-fg-muted,#475569)]">{subtitle}</p>
          )}
        </div>
        <div className="flex items-center justify-between gap-2">
          <PriceDisplay
            amount={amount}
            originalAmount={originalAmount}
            currencyCode={currencyCode}
            decimalDigits={decimalDigits}
          />
          {action}
        </div>
      </div>
    </Card>
  );
}

export interface ProductSelectorItem {
  id: string;
  title: string;
}

export interface ProductSelectorProps {
  products: ProductSelectorItem[];
  value?: string | null;
  onValueChange?: (productId: string | null) => void;
  placeholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  className?: string;
}

export function ProductSelector({
  products,
  value,
  onValueChange,
  placeholder = "Select product...",
  emptyMessage = "No products found.",
  disabled,
  className,
}: ProductSelectorProps) {
  return (
    <Combobox
      aria-label="Product"
      options={products.map((p) => ({ value: p.id, label: p.title }))}
      value={value}
      onValueChange={onValueChange}
      placeholder={placeholder}
      emptyMessage={emptyMessage}
      disabled={disabled}
      className={className}
    />
  );
}

export interface VariantOption {
  id: string;
  label: string;
  disabled?: boolean;
}

export interface ProductVariantSelectorProps {
  options: VariantOption[];
  value?: string;
  onValueChange?: (variantId: string) => void;
  label?: string;
  name?: string;
  disabled?: boolean;
  className?: string;
}

export function ProductVariantSelector({
  options,
  value,
  onValueChange,
  label = "Variant",
  name,
  disabled = false,
  className,
}: ProductVariantSelectorProps) {
  const generatedName = useId();
  const radioName = name ?? generatedName;

  return (
    <fieldset aria-label={label} className={cn("m-0 flex flex-wrap gap-2 border-0 p-0", className)}>
      {options.map((opt) => {
        const selected = opt.id === value;
        const isDisabled = disabled || opt.disabled;

        return (
          <label
            key={opt.id}
            className={cn(
              "inline-flex cursor-pointer items-center rounded-xl px-3 py-1.5 text-xs font-medium ring-1 transition has-[:focus-visible]:outline-none has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-slate-900",
              isDisabled && "cursor-not-allowed opacity-40",
              selected
                ? "bg-slate-900 text-white ring-slate-900"
                : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50",
            )}
          >
            <input
              type="radio"
              name={radioName}
              value={opt.id}
              checked={selected}
              disabled={isDisabled}
              onChange={() => onValueChange?.(opt.id)}
              className="sr-only"
            />
            {opt.label}
          </label>
        );
      })}
    </fieldset>
  );
}

export interface WarehouseOption {
  id: string;
  name: string;
}

export interface WarehouseSelectorProps {
  warehouses: WarehouseOption[];
  value?: string;
  onValueChange?: (warehouseId: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export function WarehouseSelector({
  warehouses,
  value,
  onValueChange,
  placeholder = "Select warehouse...",
  disabled,
  className,
}: WarehouseSelectorProps) {
  return (
    <Select
      aria-label="Warehouse"
      options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
      value={value}
      onValueChange={onValueChange}
      placeholder={placeholder}
      disabled={disabled}
      className={className}
    />
  );
}
