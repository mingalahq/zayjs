import { STOREFRONT_DEFAULTS } from "@zay/config/client";
import { formatCurrencyAmount, formatPersonName } from "@zay/utils";

export { getErrorMessage } from "@zay/utils";
export { formatPersonName };

export interface FormattableAddress {
  firstName?: string | null;
  lastName?: string | null;
  address1?: string | null;
  address2?: string | null;
  city?: string | null;
  province?: string | null;
  postalCode?: string | null;
  countryCode?: string | null;
  phone?: string | null;
}

export function formatAddressLines(
  addr: FormattableAddress | null | undefined,
): string[] {
  if (!addr) {
    return [];
  }

  const lines: string[] = [];
  const fullName = formatPersonName(addr.firstName, addr.lastName);

  if (fullName) {
    lines.push(fullName);
  }

  if (addr.address1) {
    lines.push(addr.address1);
  }

  if (addr.address2) {
    lines.push(addr.address2);
  }

  const locality = [addr.city, addr.province, addr.postalCode]
    .filter(Boolean)
    .join(", ");

  if (locality) {
    lines.push(locality);
  }

  if (addr.countryCode) {
    lines.push(addr.countryCode.toUpperCase());
  }

  if (addr.phone) {
    lines.push(addr.phone);
  }

  return lines;
}

export function formatStorePrice(
  amount: number | null | undefined,
  currencyCode: string = STOREFRONT_DEFAULTS.currencyCode,
): string {
  return formatCurrencyAmount(amount, currencyCode);
}

export function getInitials(title: string): string {
  const words = title.trim().split(/\s+/);

  if (words.length >= 2) {
    return `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? ""}`.toUpperCase();
  }

  return title.slice(0, 2).toUpperCase();
}
