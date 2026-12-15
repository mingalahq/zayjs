import type { ReactNode } from "react";

export interface ProductCardProps {
  title: string;
  subtitle?: string;
  imageUrl?: string | null;
  imageAlt?: string;
  amount: number;
  originalAmount?: number | null;
  currencyCode: string;
  decimalDigits?: number;
  badge?: string;
  action?: ReactNode;
  loading?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
  className?: string;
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
