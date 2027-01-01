"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { storeOrdersApi } from "@/features/orders/api/orders-api";
import type { TrackOrderFormValues } from "@/features/orders/schemas/orders-schema";
import { ROUTES } from "@/shared/constants/routes";

export function useLookupOrder() {
  const router = useRouter();

  return useMutation({
    mutationFn: (values: TrackOrderFormValues) => storeOrdersApi.lookupOrder(values),
    onSuccess: ({ orderId, orderToken }) => {
      router.push(ROUTES.orderDetail(orderId, orderToken));
    },
  });
}
