export type ProviderKind =
  | "payment"
  | "fulfillment"
  | "tax"
  | "storage"
  | "notification"
  | "search";

/**
 * Optional lifecycle and capability metadata shared across all provider contracts.
 */
export interface ZayProviderBase {
  readonly id: string;
  readonly capabilities?: string[];
  healthCheck?(): Promise<void> | void;
  shutdown?(): Promise<void> | void;
}

// --- Payment Provider ---

export type PaymentStatus =
  | "pending"
  | "authorized"
  | "captured"
  | "canceled"
  | "refunded"
  | "error";

export interface PaymentAuthorizeInput {
  amount: number;
  currencyCode: string;
  referenceId: string;
  metadata?: Record<string, unknown>;
}

export interface PaymentOperationResult {
  transactionId: string;
  status: PaymentStatus;
  amount: number;
  currencyCode: string;
  operationId?: string;
  raw?: Record<string, unknown>;
}

export interface PaymentSessionInput {
  cartId: string;
  amount: number;
  currencyCode: string;
  email?: string | null;
  metadata?: Record<string, unknown>;
}

export interface PaymentSessionResult {
  sessionId: string;
  providerId: string;
  status: PaymentStatus;
  /** Provider-specific client payload (e.g. `{ clientSecret }` for Stripe, `{ qrCode, redirectUrl }` for QR wallets). */
  data: Record<string, unknown>;
}

export type PaymentWebhookEvent = "authorized" | "captured" | "failed" | "canceled" | "refunded";

export interface PaymentWebhookResult {
  event: PaymentWebhookEvent;
  externalTransactionId: string;
  amount?: number;
  /** Optional provider operation ID (capture/refund ID) to prevent double-counting local operations. */
  operationId?: string;
  /** Optional cumulative captured amount reported by the provider. */
  totalCaptured?: number;
  /** Optional cumulative refunded amount reported by the provider. */
  totalRefunded?: number;
  raw?: Record<string, unknown>;
}

export interface PaymentProvider extends ZayProviderBase {
  readonly displayName?: string;
  initiateSession?(input: PaymentSessionInput): Promise<PaymentSessionResult>;
  authorize(input: PaymentAuthorizeInput): Promise<PaymentOperationResult>;
  capture(transactionId: string, amount?: number): Promise<PaymentOperationResult>;
  refund(
    transactionId: string,
    amount: number,
    reason?: string,
    idempotencyKey?: string,
  ): Promise<PaymentOperationResult>;
  cancel(transactionId: string): Promise<PaymentOperationResult>;
  getStatus(transactionId: string): Promise<PaymentStatus>;
  verifyWebhookSignature?(
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): boolean | Promise<boolean>;
  handleWebhook?(
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): Promise<PaymentWebhookResult | null>;
}

// --- Fulfillment Provider ---

export interface FulfillmentRateInput {
  destinationCountry: string;
  itemCount: number;
  subtotal: number;
  currencyCode: string;
  metadata?: Record<string, unknown>;
}

export interface FulfillmentRateResult {
  amount: number;
  currencyCode: string;
  estimatedDays?: number;
}

export interface CreateShipmentInput {
  orderId: string;
  items: Array<{ sku: string; quantity: number }>;
  destinationAddress: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export interface ShipmentResult {
  shipmentId: string;
  trackingNumber?: string;
  status: "created" | "in_transit" | "delivered" | "canceled";
  raw?: Record<string, unknown>;
}

export interface FulfillmentProvider extends ZayProviderBase {
  calculateRate(input: FulfillmentRateInput): Promise<FulfillmentRateResult>;
  createShipment(input: CreateShipmentInput): Promise<ShipmentResult>;
  cancelShipment(shipmentId: string): Promise<ShipmentResult>;
  getTracking(shipmentId: string): Promise<ShipmentResult>;
}

// --- Tax Provider ---

export interface TaxLineItemInput {
  id: string;
  amount: number;
  quantity: number;
  taxCode?: string;
  productId?: string;
  categoryIds?: string[];
  productTypeId?: string | null;
}

export interface TaxCalculationInput {
  currencyCode: string;
  countryCode: string;
  provinceCode?: string | null;
  regionId?: string;
  taxInclusive?: boolean;
  items: TaxLineItemInput[];
  shippingAmount?: number;
}

export interface TaxLineResult {
  itemId: string;
  rate: number;
  amount: number;
  name: string;
}

export interface TaxCalculationResult {
  lines: TaxLineResult[];
  shippingTaxAmount: number;
  totalTaxAmount: number;
}

export interface TaxProvider extends ZayProviderBase {
  calculateTaxLines(input: TaxCalculationInput): Promise<TaxCalculationResult>;
}

// --- Storage Provider ---

export interface StorageUploadInput {
  filename: string;
  mimeType: string;
  content: Uint8Array;
  folder?: string;
}

export interface StorageUploadResult {
  key: string;
  url: string;
  size: number;
  mimeType: string;
}

export interface StorageProvider extends ZayProviderBase {
  upload(input: StorageUploadInput): Promise<StorageUploadResult>;
  delete(key: string): Promise<void>;
  getUrl(key: string): Promise<string>;
}

// --- Notification Provider ---

export interface NotificationInput {
  channel: "email" | "sms" | "push" | "webhook" | string;
  to: string;
  template: string;
  subject?: string;
  data?: Record<string, unknown>;
}

export interface NotificationResult {
  messageId: string;
  channel: string;
  delivered: boolean;
}

export interface NotificationProvider extends ZayProviderBase {
  /** Optional channel list handled by this provider (e.g. `["email"]`, `["sms"]`, `["push"]`). */
  readonly channels?: string[];
  send(input: NotificationInput): Promise<NotificationResult>;
}

// --- Search Provider ---

export interface SearchDocument {
  id: string;
  [key: string]: unknown;
}

export interface SearchQuery {
  q?: string;
  filters?: Record<string, unknown>;
  limit?: number;
  offset?: number;
}

export interface SearchResult {
  hits: SearchDocument[];
  count: number;
  limit: number;
  offset: number;
}

export interface SearchProvider extends ZayProviderBase {
  indexDocuments(indexName: string, documents: SearchDocument[]): Promise<void>;
  deleteDocuments(indexName: string, ids: string[]): Promise<void>;
  search(indexName: string, query: SearchQuery): Promise<SearchResult>;
}

export interface ProviderMap {
  payment: PaymentProvider;
  fulfillment: FulfillmentProvider;
  tax: TaxProvider;
  storage: StorageProvider;
  notification: NotificationProvider;
  search: SearchProvider;
}
