"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { storeQueryKeys } from "@/shared/api/query-keys";
import { ORDERS_PAGE_SIZE } from "@/shared/constants/pagination";
import { accountApi } from "../api/account.api";

export function useCustomerSession() {
  return useQuery({
    queryKey: storeQueryKeys.account.session(),
    queryFn: accountApi.getSession,
  });
}

export function useCustomerOrders(userId: string | undefined) {
  return useInfiniteQuery({
    queryKey: storeQueryKeys.account.orders(userId),
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      accountApi.listMyOrders({ limit: ORDERS_PAGE_SIZE, offset: pageParam }),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, page) => sum + page.orders.length, 0);
      return loaded < lastPage.count ? loaded : undefined;
    },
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
