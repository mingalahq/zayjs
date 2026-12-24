import { useId, useState } from "react";
import { Badge } from "#data-display/badge/badge";
import { Skeleton } from "#data-display/skeleton/skeleton";
import { Combobox } from "#forms/combobox/combobox";
import { Card } from "#layout/card/card";
import { Select } from "#primitives/select/select";
import { cn } from "#utils";
import { PriceDisplay } from "../pricing/pricing.js";
import type {
  ProductCardProps,
  ProductSelectorProps,
  ProductVariantSelectorProps,
  WarehouseSelectorProps,
} from "./types.js";

const IMAGE_PLACEHOLDER_CLASSES =
  "flex h-full w-full items-center justify-center text-xs text-[var(--zay-fg-subtle,#94a3b8)]";

function ProductCardImage({ src, alt }: { src?: string | null; alt: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src) {
    return <div className={IMAGE_PLACEHOLDER_CLASSES}>No image</div>;
  }

  if (failedSrc === src) {
    return (
      <div role="img" aria-label={alt} className={IMAGE_PLACEHOLDER_CLASSES}>
        No image
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailedSrc(src)}
      className="h-full w-full object-cover"
    />
  );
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
      <div className="relative aspect-[4/3] w-full bg-[var(--zay-bg-muted,#f1f5f9)]">
        <ProductCardImage src={imageUrl} alt={imageAlt ?? title} />
        {badge && (
          <Badge variant="accent" size="sm" className="absolute top-3 left-3">
            {badge}
          </Badge>
        )}
      </div>
      <div className="space-y-3 p-4">
        <div>
          <h3 className="text-sm font-semibold text-[var(--zay-fg,#0f172a)]">
            {onSelect ? (
              <button
                type="button"
                disabled={disabled}
                onClick={onSelect}
                className="cursor-pointer text-left hover:underline disabled:cursor-not-allowed"
              >
                {title}
              </button>
            ) : (
              title
            )}
          </h3>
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
              "inline-flex cursor-pointer items-center rounded-xl px-3 py-1.5 text-xs font-medium ring-1 transition has-[:focus-visible]:outline-none has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--zay-ring,#0f172a)]",
              isDisabled && "cursor-not-allowed opacity-40",
              selected
                ? "bg-[var(--zay-primary,#0f172a)] text-[var(--zay-primary-fg,#ffffff)] ring-[var(--zay-ring,#0f172a)]"
                : "bg-[var(--zay-bg,#ffffff)] text-[var(--zay-fg,#334155)] ring-[var(--zay-border,#e2e8f0)] hover:bg-[var(--zay-bg-subtle,#f8fafc)]",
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
