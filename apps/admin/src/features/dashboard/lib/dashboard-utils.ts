import type { OrderDTO } from "@zay/types";
import { formatMinorAmount } from "@/shared/lib/format";

export function formatOrderTotalsByCurrency(orders: OrderDTO[], defaultCurrency: string): string {
  if (orders.length === 0) {
    return formatMinorAmount(0, defaultCurrency);
  }

  const totalsByCurrency = new Map<string, number>();

  for (const order of orders) {
    const code = order.currencyCode.toLowerCase();
    totalsByCurrency.set(code, (totalsByCurrency.get(code) ?? 0) + order.total);
  }

  const normalizedDefault = defaultCurrency.toLowerCase();
  const orderedCodes = Array.from(totalsByCurrency.keys()).sort((a, b) => {
    if (a === normalizedDefault) {
      return -1;
    }

    if (b === normalizedDefault) {
      return 1;
    }

    return a.localeCompare(b);
  });

  return orderedCodes
    .map((code) => formatMinorAmount(totalsByCurrency.get(code) ?? 0, code))
    .join(" · ");
}
