import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { storeOrdersApi } from "@/features/orders/api/orders.api";
import { OrderConfirmationCard } from "@/features/orders/components/OrderConfirmationCard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Order Confirmation",
  robots: { index: false, follow: false },
};

export default async function OrderConfirmationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [{ id }, requestHeaders] = await Promise.all([params, headers()]);
  const cookie = requestHeaders.get("cookie") ?? undefined;
  const order = await storeOrdersApi.fetchOrder(id, { cookie });
  if (!order) {
    notFound();
  }

  return <OrderConfirmationCard order={order} />;
}
