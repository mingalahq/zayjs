import { Input as BaseInput } from "@base-ui/react/input";
import { forwardRef, type InputHTMLAttributes } from "react";
import { Badge } from "#data-display/badge/badge";
import { CONTROL_BASE_CLASSES, getInvalidProps, getLabelProps } from "#primitives/input/input";
import { cn } from "#utils";
import { formatMinorUnits } from "./money.js";

export interface PriceDisplayProps {
  /** Minor-unit amount (e.g. `1999` for `$19.99`, `1500` for `¥1,500`). */
  amount: number;
  currencyCode: string;
  originalAmount?: number | null;
  /**
   * Overrides the precision derived from `currencyCode`.
   * Leave unset so zero-decimal (MMK, JPY) and three-decimal (KWD) currencies format correctly.
   */
  decimalDigits?: number;
  locale?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const PRICE_SIZE_CLASSES = {
  sm: "text-xs",
  md: "text-sm",
  lg: "text-lg",
} as const;

export function PriceDisplay({
  amount,
  currencyCode,
  originalAmount,
  decimalDigits,
  locale = "en-US",
  size = "md",
  className,
}: PriceDisplayProps) {
  const hasDiscount = typeof originalAmount === "number" && originalAmount > amount;
  const sizeClass = PRICE_SIZE_CLASSES[size];
  const formatOptions = { decimalDigits, locale };

  return (
    <span className={cn("inline-flex items-baseline gap-2 tabular-nums", sizeClass, className)}>
      <span className="font-semibold text-[var(--zay-fg,#0f172a)]">
        {formatMinorUnits(amount, currencyCode, formatOptions)}
      </span>
      {hasDiscount && (
        <span className="text-xs text-[var(--zay-fg-subtle,#94a3b8)] line-through">
          {formatMinorUnits(originalAmount, currencyCode, formatOptions)}
        </span>
      )}
    </span>
  );
}

export interface DiscountBadgeProps {
  /** Rounded to a whole percent. Zero, negative, and non-finite values render nothing. */
  percentage?: number;
  label?: string;
  className?: string;
}

export function DiscountBadge({ percentage, label, className }: DiscountBadgeProps) {
  let text = label ?? "Sale";

  if (label === undefined && percentage !== undefined) {
    const rounded = Math.round(percentage);

    if (!Number.isFinite(rounded) || rounded <= 0) {
      return null;
    }

    text = `-${rounded}%`;
  }

  return (
    <Badge variant="danger" size="sm" className={className}>
      {text}
    </Badge>
  );
}

export interface CurrencyInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> {
  /** Defaults to `$` only when `currencyCode` is unset or `USD`. */
  currencySymbol?: string;
  currencyCode?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  invalid?: boolean;
}

export const CurrencyInput = forwardRef<HTMLInputElement, CurrencyInputProps>(
  function CurrencyInput(
    {
      currencySymbol,
      currencyCode,
      value,
      onValueChange,
      invalid,
      className,
      "aria-invalid": ariaInvalid,
      ...props
    },
    ref,
  ) {
    const isInvalid = Boolean(invalid || ariaInvalid === true || ariaInvalid === "true");

    const isDollar = !currencyCode || currencyCode.trim().toUpperCase() === "USD";
    const symbol = currencySymbol ?? (isDollar ? "$" : null);

    return (
      <div className={cn("relative flex w-full items-center", className)}>
        {symbol && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 text-xs font-medium text-[var(--zay-fg-muted,#475569)]"
          >
            {symbol}
          </span>
        )}
        <BaseInput
          ref={ref}
          type="text"
          inputMode="decimal"
          value={value}
          onChange={(e) => onValueChange?.(e.target.value)}
          {...getInvalidProps(isInvalid)}
          className={cn(
            CONTROL_BASE_CLASSES,
            "py-2 pr-14 text-sm tabular-nums",
            symbol ? "pl-8" : "pl-3.5",
          )}
          {...getLabelProps(props)}
          {...props}
        />
        {currencyCode && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-3 text-[11px] font-semibold text-[var(--zay-fg-subtle,#94a3b8)] uppercase"
          >
            {currencyCode}
          </span>
        )}
      </div>
    );
  },
);
