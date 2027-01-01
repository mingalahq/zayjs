import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/shared/api/query-keys";
import { useAppMutation } from "@/shared/hooks/useAppMutation";
import { type DraftOrdersListParams, type OrdersListParams, ordersApi } from "../api/orders-api";

export function useOrdersList(params: OrdersListParams, enabled = true) {
  return useQuery({
    queryKey: queryKeys.orders.list(params as Record<string, unknown>),
    queryFn: () => ordersApi.list(params),
    enabled,
  });
}

export function useDraftOrdersList(params: DraftOrdersListParams) {
  return useQuery({
    queryKey: [...queryKeys.settings.draftOrders(), params],
    queryFn: () => ordersApi.listDrafts(params),
  });
}

export function useOrderDetail(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.orders.detail(id ?? ""),
    queryFn: () => {
      if (!id) {
        throw new Error("Order ID is required.");
      }

      return ordersApi.retrieve(id);
    },
    enabled: Boolean(id),
  });
}

export function useOrderEvents(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.orders.events(id ?? ""),
    queryFn: () => {
      if (!id) {
        throw new Error("Order ID is required.");
      }

      return ordersApi.listEvents(id);
    },
    enabled: Boolean(id),
  });
}

export function useCustomerOrderActivity(
  customerId: string | undefined,
  pagination: { limit: number; offset: number },
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.orders.customerEvents(customerId ?? "", pagination),
    queryFn: () => {
      if (!customerId) {
        throw new Error("A customer ID is required to load order activity.");
      }

      return ordersApi.listCustomerEvents(customerId, pagination);
    },
    enabled: enabled && Boolean(customerId),
  });
}

export function useOrderStockLocations(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.settings.stockLocations(),
    queryFn: ordersApi.listStockLocations,
    enabled,
  });
}

export function useReturnReasons(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.settings.returnReasons(),
    queryFn: ordersApi.listReturnReasons,
    enabled,
  });
}

export function useRefundReasons(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.settings.refundReasons(),
    queryFn: ordersApi.listRefundReasons,
    enabled,
  });
}

export function useOrderActions(id: string) {
  const queryClient = useQueryClient();
  const orderKeys = [
    queryKeys.orders.detail(id),
    queryKeys.orders.events(id),
    queryKeys.orders.all(),
  ];
  const orderAndInventoryKeys = [...orderKeys, queryKeys.inventory.all()];

  const captureMutation = useAppMutation({
    mutationFn: () => ordersApi.capture(id),
    invalidateKeys: orderKeys,
    successMessage: "Payment captured successfully.",
    errorMessage: "Unable to capture payment.",
  });

  const refundMutation = useAppMutation({
    mutationFn: (payload: { amount: number; reason: string }) => ordersApi.refund(id, payload),
    invalidateKeys: [...orderKeys, queryKeys.auditLogs.all()],
    successMessage: "Refund issued successfully.",
    errorMessage: "Unable to issue refund.",
  });

  const fulfillMutation = useAppMutation({
    mutationFn: (payload: {
      locationId: string | null;
      items: Array<{ orderItemId: string; quantity: number }>;
    }) =>
      ordersApi.createFulfillment(id, {
        providerId: "flat-rate",
        locationId: payload.locationId,
        items: payload.items,
      }),
    invalidateKeys: orderAndInventoryKeys,
    onError: () => {
      for (const queryKey of orderKeys) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
    successMessage: "Shipment created successfully.",
    errorMessage: "Unable to create shipment.",
  });

  const shipFulfillmentMutation = useAppMutation({
    mutationFn: (vars: { fulfillmentId: string; trackingNumber?: string }) =>
      ordersApi.shipFulfillment(id, vars.fulfillmentId, {
        trackingNumber: vars.trackingNumber || undefined,
      }),
    invalidateKeys: orderKeys,
    successMessage: "Shipment marked as shipped.",
    errorMessage: "Unable to mark shipment as shipped.",
  });

  const deliverFulfillmentMutation = useAppMutation({
    mutationFn: (fulfillmentId: string) => ordersApi.deliverFulfillment(id, fulfillmentId),
    invalidateKeys: orderKeys,
    successMessage: "Shipment marked as delivered.",
    errorMessage: "Unable to mark shipment as delivered.",
  });

  const cancelFulfillmentMutation = useAppMutation({
    mutationFn: (fulfillmentId: string) => ordersApi.cancelFulfillment(id, fulfillmentId),
    invalidateKeys: orderAndInventoryKeys,
    successMessage: "Shipment canceled.",
    errorMessage: "Unable to cancel shipment.",
  });

  const addNoteMutation = useAppMutation({
    mutationFn: (message: string) => ordersApi.addNote(id, message),
    invalidateKeys: [queryKeys.orders.events(id)],
    successMessage: "Order note added successfully.",
    errorMessage: "Unable to add order note.",
  });

  const cancelMutation = useAppMutation({
    mutationFn: () => ordersApi.cancel(id),
    invalidateKeys: orderAndInventoryKeys,
    successMessage: "Order canceled.",
    errorMessage: "Unable to cancel order.",
  });

  const createReturnMutation = useAppMutation({
    mutationFn: (payload: {
      items: Array<{ orderItemId: string; quantity: number }>;
      reason?: string;
    }) => ordersApi.createReturn(id, payload),
    invalidateKeys: orderKeys,
    successMessage: "Return requested.",
    errorMessage: "Unable to create return.",
  });

  const receiveReturnMutation = useAppMutation({
    mutationFn: (vars: { returnId: string; restock: boolean; locationId?: string }) =>
      ordersApi.receiveReturn(id, vars.returnId, {
        restock: vars.restock,
        locationId: vars.restock ? vars.locationId : undefined,
      }),
    invalidateKeys: (_res, vars) => (vars.restock ? orderAndInventoryKeys : orderKeys),
    successMessage: (_res, vars) =>
      vars.restock ? "Return received and restocked into inventory." : "Return marked as received.",
    errorMessage: "Unable to receive return.",
  });

  const cancelReturnMutation = useAppMutation({
    mutationFn: (returnId: string) => ordersApi.cancelReturn(id, returnId),
    invalidateKeys: orderKeys,
    successMessage: "Return canceled.",
    errorMessage: "Unable to cancel return.",
  });

  return {
    captureMutation,
    refundMutation,
    fulfillMutation,
    shipFulfillmentMutation,
    deliverFulfillmentMutation,
    cancelFulfillmentMutation,
    addNoteMutation,
    cancelMutation,
    createReturnMutation,
    receiveReturnMutation,
    cancelReturnMutation,
  };
}
