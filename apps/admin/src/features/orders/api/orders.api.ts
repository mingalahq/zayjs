import { adminSdk } from "@/shared/api/client";

export interface OrdersListParams {
  q?: string;
  paymentStatus?: string;
  customerId?: string;
  limit?: number;
  offset?: number;
  sort?: string;
  direction?: "asc" | "desc";
}

export interface DraftOrdersListParams {
  q?: string;
  limit?: number;
  offset?: number;
  sort?: string;
  direction?: "asc" | "desc";
}

export const ordersApi = {
  list(params: OrdersListParams = {}) {
    return adminSdk.admin.orders.list({
      limit: params.limit ?? 15,
      offset: params.offset ?? 0,
      q: params.q,
      payment_status: params.paymentStatus,
      customer_id: params.customerId,
      sort: params.sort,
      direction: params.direction,
    });
  },

  listDrafts(params: DraftOrdersListParams = {}) {
    return adminSdk.admin.draftOrders.list({
      limit: params.limit,
      offset: params.offset,
      q: params.q,
      sort: params.sort,
      direction: params.direction,
    });
  },

  retrieve(id: string) {
    return adminSdk.admin.orders.retrieve(id);
  },

  listEvents(id: string) {
    return adminSdk.admin.orders.listEvents(id);
  },

  listCustomerEvents(customerId: string, params: { limit: number; offset: number }) {
    return adminSdk.admin.orders.listCustomerEvents(customerId, params);
  },

  addNote(id: string, message: string) {
    return adminSdk.admin.orders.addNote(id, { message });
  },

  capture(id: string) {
    return adminSdk.admin.orders.capturePayment(id);
  },

  refund(id: string, payload: { amount: number; reason: string }) {
    return adminSdk.admin.orders.refund(id, payload);
  },

  createFulfillment(
    id: string,
    payload: {
      providerId: string;
      locationId: string | null;
      items: Array<{ orderItemId: string; quantity: number }>;
    },
  ) {
    return adminSdk.admin.orders.createFulfillment(id, payload);
  },

  shipFulfillment(orderId: string, fulfillmentId: string, payload: { trackingNumber?: string }) {
    return adminSdk.admin.orders.shipFulfillment(orderId, fulfillmentId, payload);
  },

  deliverFulfillment(orderId: string, fulfillmentId: string) {
    return adminSdk.admin.orders.deliverFulfillment(orderId, fulfillmentId);
  },

  cancelFulfillment(orderId: string, fulfillmentId: string) {
    return adminSdk.admin.orders.cancelFulfillment(orderId, fulfillmentId);
  },

  cancel(id: string, reason = "Canceled by operator") {
    return adminSdk.admin.orders.cancel(id, { reason });
  },

  createReturn(
    orderId: string,
    payload: { items: Array<{ orderItemId: string; quantity: number }>; reason?: string },
  ) {
    return adminSdk.admin.orders.createReturn(orderId, payload);
  },

  receiveReturn(
    orderId: string,
    returnId: string,
    payload: {
      restock?: boolean;
      locationId?: string;
      items?: Array<{ orderItemId: string; quantity: number }>;
    },
  ) {
    return adminSdk.admin.orders.receiveReturn(orderId, returnId, payload);
  },

  cancelReturn(orderId: string, returnId: string) {
    return adminSdk.admin.orders.cancelReturn(orderId, returnId);
  },

  listReturnReasons() {
    return adminSdk.admin.returnReasons.list();
  },

  listRefundReasons() {
    return adminSdk.admin.refundReasons.list();
  },

  listStockLocations() {
    return adminSdk.admin.inventory.listLocations();
  },
};
