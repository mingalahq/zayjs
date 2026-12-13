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
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const [{ id }, resolvedSearchParams, requestHeaders] = await Promise.all([
    params,
    searchParams,
    headers(),
  ]);
  const cookie = requestHeaders.get("cookie") ?? undefined;
  const rawToken = resolvedSearchParams.token;
  const token = typeof rawToken === "string" && rawToken.length > 0 ? rawToken : undefined;
  const order = await storeOrdersApi.fetchOrder(id, { cookie, token });

  if (!order) {
    notFound();
  }

  return <OrderConfirmationCard order={order} />;
}
