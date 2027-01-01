import type { Metadata } from "next";
import { TrackOrderForm } from "@/features/orders/components/TrackOrderForm";

export const metadata: Metadata = {
  title: "Track Order",
  description: "Look up your guest order status using your order number and email address.",
};

export default function TrackOrderPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-16">
      <TrackOrderForm />
    </div>
  );
}
