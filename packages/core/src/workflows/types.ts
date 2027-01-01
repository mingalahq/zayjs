import type { LinkRegistry } from "@zay/db/internal";
import type {
  EventBusLike,
  OrderDTO,
  PaymentCollectionDTO,
  ProviderRegistryLike,
} from "@zay/types";
import type { CartService } from "#modules/cart/cart-service";
import type { CustomerService } from "#modules/customer/customer-service";
import type { FulfillmentService } from "#modules/fulfillment/fulfillment-service";
import type { InventoryService } from "#modules/inventory/inventory-service";
import type { OrderService } from "#modules/order/order-service";
import type { PaymentService } from "#modules/payment/payment-service";
import type { ProductService } from "#modules/product/product-service";
import type { PromotionService } from "#modules/promotion/promotion-service";
import type { RegionService } from "#modules/region/region-service";
import type { StockLocationService } from "#modules/stock-location/stock-location-service";

export interface FulfillmentWorkflowDeps {
  orderService: OrderService;
  fulfillmentService: FulfillmentService;
  linkRegistry: LinkRegistry;
  events: EventBusLike;
  inventoryService?: InventoryService;
  stockLocationService?: StockLocationService;
}

export interface CreateFulfillmentWorkflowInput {
  orderId: string;
  locationId?: string | null;
  providerId?: string;
  items?: Array<{ orderItemId: string; quantity: number }>;
}

export interface ShipFulfillmentWorkflowInput {
  orderId: string;
  fulfillmentId: string;
  trackingNumber?: string;
}

export interface RefundWorkflowDeps {
  orderService: OrderService;
  paymentService: PaymentService;
  linkRegistry: LinkRegistry;
  events: EventBusLike;
}

export interface RefundPaymentWorkflowInput {
  orderId: string;
  paymentId?: string;
  amount: number;
  reason?: string;
}

export interface CompleteCartWorkflowDeps {
  cartService: CartService;
  inventoryService: InventoryService;
  stockLocationService: StockLocationService;
  paymentService: PaymentService;
  orderService: OrderService;
  promotionService: PromotionService;
  customerService?: CustomerService;
  productService?: ProductService;
  regionService?: RegionService;
  linkRegistry: LinkRegistry;
  providers: ProviderRegistryLike;
  events: EventBusLike;
}

export interface CompleteCartInput {
  cartId: string;
  paymentProviderId?: string;
}

export interface CompleteCartResult {
  order: OrderDTO;
  paymentCollection: PaymentCollectionDTO;
  reservationIds: string[];
}
