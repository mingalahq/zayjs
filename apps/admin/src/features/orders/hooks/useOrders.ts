import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@zay/ui";
import { queryKeys } from "@/shared/api/query-keys";
import { getErrorMessage } from "@/shared/lib/format";
import { type DraftOrdersListParams, type OrdersListParams, ordersApi } from "../api/orders.api";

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
    queryFn: () => ordersApi.retrieve(id!),
    enabled: Boolean(id),
  });
}

export function useOrderEvents(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.orders.events(id ?? ""),
    queryFn: () => ordersApi.listEvents(id!),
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
    queryKey: ["admin", "return-reasons"],
    queryFn: ordersApi.listReturnReasons,
    enabled,
  });
}

export function useRefundReasons(enabled: boolean) {
  return useQuery({
    queryKey: ["admin", "refund-reasons"],
    queryFn: ordersApi.listRefundReasons,
    enabled,
  });
}

export function useOrderActions(id: string) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.orders.detail(id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.orders.events(id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.orders.all() });
  };

  const captureMutation = useMutation({
    mutationFn: () => ordersApi.capture(id),
    onSuccess: () => {
      invalidate();
      toast.success("Payment captured successfully.");
    },
    onError: (err) =>
      toast.error("Unable to capture payment.", { description: getErrorMessage(err) }),
  });

  const refundMutation = useMutation({
    mutationFn: (payload: { amount: number; reason: string }) => ordersApi.refund(id, payload),
    onSuccess: () => {
      invalidate();
      toast.success("Refund issued successfully.");
    },
    onError: (err) => toast.error("Unable to issue refund.", { description: getErrorMessage(err) }),
  });

  const fulfillMutation = useMutation({
    mutationFn: (payload: {
      locationId: string | null;
      items: Array<{ orderItemId: string; quantity: number }>;
    }) =>
      ordersApi.createFulfillment(id, {
        providerId: "flat-rate",
        locationId: payload.locationId,
        items: payload.items,
      }),
    onSuccess: () => {
      invalidate();
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventory.all() });
      toast.success("Shipment created successfully.");
    },
    onError: (err) =>
      toast.error("Unable to create shipment.", { description: getErrorMessage(err) }),
  });

  const shipFulfillmentMutation = useMutation({
    mutationFn: (vars: { fulfillmentId: string; trackingNumber?: string }) =>
      ordersApi.shipFulfillment(id, vars.fulfillmentId, {
        trackingNumber: vars.trackingNumber || undefined,
      }),
    onSuccess: () => {
      invalidate();
      toast.success("Shipment marked as shipped.");
    },
    onError: (err) =>
      toast.error("Unable to mark shipment as shipped.", {
        description: getErrorMessage(err),
      }),
  });

  const deliverFulfillmentMutation = useMutation({
    mutationFn: (fulfillmentId: string) => ordersApi.deliverFulfillment(id, fulfillmentId),
    onSuccess: () => {
      invalidate();
      toast.success("Shipment marked as delivered.");
    },
    onError: (err) =>
      toast.error("Unable to mark shipment as delivered.", {
        description: getErrorMessage(err),
      }),
  });

  const cancelFulfillmentMutation = useMutation({
    mutationFn: (fulfillmentId: string) => ordersApi.cancelFulfillment(id, fulfillmentId),
    onSuccess: () => {
      invalidate();
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventory.all() });
      toast.info("Shipment canceled.");
    },
    onError: (err) =>
      toast.error("Unable to cancel shipment.", { description: getErrorMessage(err) }),
  });

  const addNoteMutation = useMutation({
    mutationFn: (message: string) => ordersApi.addNote(id, message),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.orders.events(id) });
      toast.success("Order note added successfully.");
    },
    onError: (err) =>
      toast.error("Unable to add order note.", { description: getErrorMessage(err) }),
  });

  const cancelMutation = useMutation({
    mutationFn: () => ordersApi.cancel(id),
    onSuccess: () => {
      invalidate();
      void queryClient.invalidateQueries({ queryKey: queryKeys.inventory.all() });
      toast.info("Order canceled.");
    },
    onError: (err) => toast.error("Unable to cancel order.", { description: getErrorMessage(err) }),
  });

  const createReturnMutation = useMutation({
    mutationFn: (payload: {
      items: Array<{ orderItemId: string; quantity: number }>;
      reason?: string;
    }) => ordersApi.createReturn(id, payload),
    onSuccess: () => {
      invalidate();
      toast.success("Return requested.");
    },
    onError: (err) =>
      toast.error("Unable to create return.", { description: getErrorMessage(err) }),
  });

  const receiveReturnMutation = useMutation({
    mutationFn: (vars: { returnId: string; restock: boolean; locationId?: string }) =>
      ordersApi.receiveReturn(id, vars.returnId, {
        restock: vars.restock,
        locationId: vars.restock ? vars.locationId : undefined,
      }),
    onSuccess: (_res, vars) => {
      invalidate();

      if (vars.restock) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.inventory.all() });
        toast.success("Return received and restocked into inventory.");
      } else {
        toast.success("Return marked as received.");
      }
    },
    onError: (err) =>
      toast.error("Unable to receive return.", { description: getErrorMessage(err) }),
  });

  const cancelReturnMutation = useMutation({
    mutationFn: (returnId: string) => ordersApi.cancelReturn(id, returnId),
    onSuccess: () => {
      invalidate();
      toast.info("Return canceled.");
    },
    onError: (err) =>
      toast.error("Unable to cancel return.", { description: getErrorMessage(err) }),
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
