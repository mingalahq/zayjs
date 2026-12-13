"use client";

import { useQuery } from "@tanstack/react-query";
import { storeQueryKeys } from "@/shared/api/query-keys";
import { accountApi } from "../api/account.api";

export function useCustomerSession() {
  return useQuery({
    queryKey: storeQueryKeys.account.session(),
    queryFn: accountApi.getSession,
  });
}

export function useCustomerOrders(userId: string | undefined) {
  return useQuery({
    queryKey: storeQueryKeys.account.orders(userId),
    queryFn: accountApi.listMyOrders,
    enabled: Boolean(userId),
  });
}

export function useCustomerProfile(userId: string | undefined) {
  return useQuery({
    queryKey: storeQueryKeys.account.customer(userId),
    queryFn: accountApi.getCustomerProfile,
    enabled: Boolean(userId),
  });
}
