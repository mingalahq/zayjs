import type { OrderDTO } from "@zay/types";
import { formatOrderNumber, formatPersonName } from "@zay/utils";

export function getInvoiceNumber(displayId: number): string {
  return `INV-${formatOrderNumber(displayId).replace(/^#/, "")}`;
}

export function getOrderAddressLines(order: OrderDTO): string[] {
  const addr = order.shippingAddress;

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

  const locality = [addr.city, addr.province, addr.postalCode].filter(Boolean).join(", ");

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
