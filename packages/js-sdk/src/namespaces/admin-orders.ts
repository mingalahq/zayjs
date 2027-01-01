import type {
  CreateDraftOrderInput,
  CreateOrderClaimInput,
  CreateOrderExchangeInput,
  CreateRefundReasonInput,
  CreateReturnReasonInput,
  DraftOrderDTO,
  FulfillmentDTO,
  OrderClaimDTO,
  OrderDTO,
  OrderEventDTO,
  OrderExchangeDTO,
  OrderReturnDTO,
  RefundReasonDTO,
  ReturnReasonDTO,
} from "@zay/types";
import type { ZayHttpClient } from "../client.js";
import type { ZayRequestOptions } from "../types.js";

export function createAdminOrdersNamespace(client: ZayHttpClient) {
  return {
    orders: {
      list(
        params: {
          q?: string;
          status?: string;
          payment_status?: string;
          fulfillment_status?: string;
          region_id?: string;
          sales_channel_id?: string;
          customer_id?: string;
          created_after?: string;
          created_before?: string;
          updated_after?: string;
          updated_before?: string;
          limit?: number;
          offset?: number;
          sort?: string;
          direction?: "asc" | "desc";
        } = {},
        options?: ZayRequestOptions,
      ) {
        return client.get<{ orders: OrderDTO[]; count: number }>("/admin/orders", {
          ...options,
          query: { ...params, ...options?.query },
        });
      },

      retrieve(id: string, options?: ZayRequestOptions) {
        return client.get<{ order: OrderDTO }>(`/admin/orders/${encodeURIComponent(id)}`, options);
      },

      listEvents(id: string, options?: ZayRequestOptions) {
        return client.get<{ events: OrderEventDTO[]; count: number }>(
          `/admin/orders/${encodeURIComponent(id)}/events`,
          options,
        );
      },

      listCustomerEvents(
        customerId: string,
        params: { limit?: number; offset?: number } = {},
        options?: ZayRequestOptions,
      ) {
        return client.get<{
          events: OrderEventDTO[];
          count: number;
          limit: number;
          offset: number;
        }>("/admin/orders/events", {
          ...options,
          query: {
            customer_id: customerId,
            ...params,
            ...options?.query,
          },
        });
      },

      addNote(id: string, payload: { message: string }, options?: ZayRequestOptions) {
        return client.post<{ event: OrderEventDTO }>(
          `/admin/orders/${encodeURIComponent(id)}/notes`,
          payload,
          options,
        );
      },

      capturePayment(id: string, options?: ZayRequestOptions) {
        return client.post<{ order: OrderDTO }>(
          `/admin/orders/${encodeURIComponent(id)}/capture`,
          undefined,
          options,
        );
      },

      refund(
        id: string,
        payload: { amount: number; reason?: string },
        options?: ZayRequestOptions,
      ) {
        return client.post<{ order: OrderDTO }>(
          `/admin/orders/${encodeURIComponent(id)}/refund`,
          payload,
          options,
        );
      },

      createFulfillment(
        id: string,
        payload: {
          providerId: string;
          locationId: string | null;
          items: Array<{ orderItemId: string; quantity: number }>;
        },
        options?: ZayRequestOptions,
      ) {
        return client.post<{ order: OrderDTO }>(
          `/admin/orders/${encodeURIComponent(id)}/fulfillments`,
          payload,
          options,
        );
      },

      shipFulfillment(
        orderId: string,
        fulfillmentId: string,
        payload: { trackingNumber?: string },
        options?: ZayRequestOptions,
      ) {
        return client.post<{ order: OrderDTO; fulfillment: FulfillmentDTO }>(
          `/admin/orders/${encodeURIComponent(orderId)}/fulfillments/${encodeURIComponent(fulfillmentId)}/ship`,
          payload,
          options,
        );
      },

      deliverFulfillment(orderId: string, fulfillmentId: string, options?: ZayRequestOptions) {
        return client.post<{ order: OrderDTO; fulfillment: FulfillmentDTO }>(
          `/admin/orders/${encodeURIComponent(orderId)}/fulfillments/${encodeURIComponent(fulfillmentId)}/deliver`,
          undefined,
          options,
        );
      },

      cancelFulfillment(orderId: string, fulfillmentId: string, options?: ZayRequestOptions) {
        return client.post<{ order: OrderDTO; fulfillment: FulfillmentDTO }>(
          `/admin/orders/${encodeURIComponent(orderId)}/fulfillments/${encodeURIComponent(fulfillmentId)}/cancel`,
          undefined,
          options,
        );
      },

      cancel(id: string, payload?: { reason?: string }, options?: ZayRequestOptions) {
        return client.post<{ order: OrderDTO }>(
          `/admin/orders/${encodeURIComponent(id)}/cancel`,
          payload,
          options,
        );
      },

      createReturn(
        orderId: string,
        payload: { items: Array<{ orderItemId: string; quantity: number }>; reason?: string },
        options?: ZayRequestOptions,
      ) {
        return client.post<{ return: OrderReturnDTO; order: OrderDTO | null }>(
          `/admin/orders/${encodeURIComponent(orderId)}/returns`,
          payload,
          options,
        );
      },

      receiveReturn(
        orderId: string,
        returnId: string,
        payload: {
          restock?: boolean;
          locationId?: string;
          items?: Array<{ orderItemId: string; quantity: number }>;
        } = {},
        options?: ZayRequestOptions,
      ) {
        return client.post<{
          return: OrderReturnDTO;
          restocked_items?: Array<{
            orderItemId: string;
            inventoryItemId: string;
            locationId: string;
            quantity: number;
          }>;
        }>(
          `/admin/orders/${encodeURIComponent(orderId)}/returns/${encodeURIComponent(returnId)}/receive`,
          payload,
          options,
        );
      },

      cancelReturn(orderId: string, returnId: string, options?: ZayRequestOptions) {
        return client.post<{ return: OrderReturnDTO }>(
          `/admin/orders/${encodeURIComponent(orderId)}/returns/${encodeURIComponent(returnId)}/cancel`,
          undefined,
          options,
        );
      },

      listExchanges(orderId: string, options?: ZayRequestOptions) {
        return client.get<{ exchanges: OrderExchangeDTO[]; count: number }>(
          `/admin/orders/${encodeURIComponent(orderId)}/exchanges`,
          options,
        );
      },

      createExchange(
        orderId: string,
        payload: CreateOrderExchangeInput,
        options?: ZayRequestOptions,
      ) {
        return client.post<{ exchange: OrderExchangeDTO }>(
          `/admin/orders/${encodeURIComponent(orderId)}/exchanges`,
          payload,
          options,
        );
      },

      cancelExchange(orderId: string, exchangeId: string, options?: ZayRequestOptions) {
        return client.post<{ exchange: OrderExchangeDTO }>(
          `/admin/orders/${encodeURIComponent(orderId)}/exchanges/${encodeURIComponent(exchangeId)}/cancel`,
          undefined,
          options,
        );
      },

      listClaims(orderId: string, options?: ZayRequestOptions) {
        return client.get<{ claims: OrderClaimDTO[]; count: number }>(
          `/admin/orders/${encodeURIComponent(orderId)}/claims`,
          options,
        );
      },

      createClaim(orderId: string, payload: CreateOrderClaimInput, options?: ZayRequestOptions) {
        return client.post<{ claim: OrderClaimDTO }>(
          `/admin/orders/${encodeURIComponent(orderId)}/claims`,
          payload,
          options,
        );
      },

      resolveClaim(
        orderId: string,
        claimId: string,
        payload: { note?: string | null } = {},
        options?: ZayRequestOptions,
      ) {
        return client.post<{ claim: OrderClaimDTO }>(
          `/admin/orders/${encodeURIComponent(orderId)}/claims/${encodeURIComponent(claimId)}/resolve`,
          payload,
          options,
        );
      },
    },

    draftOrders: {
      list(
        options?: ZayRequestOptions & {
          limit?: number;
          offset?: number;
          q?: string;
          status?: string;
          region_id?: string;
          created_after?: string;
          created_before?: string;
          updated_after?: string;
          updated_before?: string;
          sort?: string;
          direction?: "asc" | "desc";
        },
      ) {
        const {
          limit,
          offset,
          q,
          status,
          region_id,
          created_after,
          created_before,
          updated_after,
          updated_before,
          sort,
          direction,
          ...requestOptions
        } = options ?? {};
        const query: Record<string, string | number | boolean | undefined> = {};
        const filterEntries: Record<string, string | number | undefined> = {
          limit,
          offset,
          q,
          status,
          region_id,
          created_after,
          created_before,
          updated_after,
          updated_before,
          sort,
          direction,
        };

        for (const [key, value] of Object.entries(filterEntries)) {
          if (value !== undefined && value !== "") {
            query[key] = value;
          }
        }

        return client.get<{
          draft_orders: DraftOrderDTO[];
          count?: number;
          limit?: number;
          offset?: number;
        }>("/admin/draft-orders", {
          ...requestOptions,
          query: {
            ...query,
            ...requestOptions.query,
          },
        });
      },

      create(payload: CreateDraftOrderInput, options?: ZayRequestOptions) {
        return client.post<{ draft_order: DraftOrderDTO }>("/admin/draft-orders", payload, options);
      },

      /** @deprecated Use `convert(id, options)` instead. */
      complete(id: string, options?: ZayRequestOptions) {
        return client.post<{ draft_order: DraftOrderDTO; order: OrderDTO }>(
          `/admin/draft-orders/${encodeURIComponent(id)}/convert`,
          undefined,
          options,
        );
      },

      convert(id: string, options?: ZayRequestOptions) {
        return client.post<{ draft_order: DraftOrderDTO; order: OrderDTO }>(
          `/admin/draft-orders/${encodeURIComponent(id)}/convert`,
          undefined,
          options,
        );
      },

      cancel(id: string, options?: ZayRequestOptions) {
        return client.post<{ draft_order: DraftOrderDTO }>(
          `/admin/draft-orders/${encodeURIComponent(id)}/cancel`,
          undefined,
          options,
        );
      },

      delete(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/draft-orders/${encodeURIComponent(id)}`,
          options,
        );
      },
    },

    returnReasons: {
      list(options?: ZayRequestOptions) {
        return client.get<{ return_reasons: ReturnReasonDTO[] }>("/admin/return-reasons", options);
      },

      create(payload: CreateReturnReasonInput, options?: ZayRequestOptions) {
        return client.post<{ return_reason: ReturnReasonDTO }>(
          "/admin/return-reasons",
          payload,
          options,
        );
      },

      delete(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/return-reasons/${encodeURIComponent(id)}`,
          options,
        );
      },
    },

    refundReasons: {
      list(options?: ZayRequestOptions) {
        return client.get<{ refund_reasons: RefundReasonDTO[] }>("/admin/refund-reasons", options);
      },

      create(payload: CreateRefundReasonInput, options?: ZayRequestOptions) {
        return client.post<{ refund_reason: RefundReasonDTO }>(
          "/admin/refund-reasons",
          payload,
          options,
        );
      },

      delete(id: string, options?: ZayRequestOptions) {
        return client.delete<{ id: string; deleted: boolean }>(
          `/admin/refund-reasons/${encodeURIComponent(id)}`,
          options,
        );
      },
    },
  };
}
