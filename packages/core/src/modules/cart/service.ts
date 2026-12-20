import type { CartRepository, LinkRegistry, RawCartRecord } from "@zay/db/internal";
import {
  addCartLineItemSchema,
  addCartShippingMethodSchema,
  applyCartPromoSchema,
  type CartDTO,
  type CreateCartInput,
  createCartSchema,
  type EventBusLike,
  type ProviderRegistryLike,
  type UpdateCartInput,
  updateCartLineItemSchema,
  updateCartSchema,
} from "@zay/types";
import type { ShippingService } from "../fulfillment/shipping-service.js";
import type { PricingService } from "../pricing/service.js";
import type { ProductService } from "../product/service.js";
import type { PromotionService } from "../promotion/service.js";
import type { RegionService } from "../region/service.js";

export interface CartServiceDeps {
  repo: CartRepository;
  regionService: RegionService;
  productService: ProductService;
  pricingService: PricingService;
  promotionService: PromotionService;
  shippingService?: ShippingService;
  linkRegistry: LinkRegistry;
  providers: ProviderRegistryLike;
  events?: EventBusLike;
}

export class CartService {
  constructor(private readonly deps: CartServiceDeps) {}

  private async calculateCart(raw: RawCartRecord): Promise<CartDTO> {
    const region = await this.deps.regionService.retrieve(raw.regionId);
    const subtotal = raw.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    const shippingTotal = raw.shippingMethods.reduce((sum, m) => sum + m.amount, 0);

    const { discountTotal } = await this.deps.promotionService.calculateDiscount(
      raw.promoCodes,
      subtotal,
      raw.currencyCode,
    );

    const discountedSubtotal = Math.max(0, subtotal - discountTotal);
    const taxProvider = this.deps.providers.get("tax");
    const taxResult = await taxProvider.calculateTaxLines({
      currencyCode: raw.currencyCode,
      countryCode: raw.shippingAddress?.countryCode ?? region?.countries[0]?.iso2 ?? "us",
      regionId: raw.regionId,
      taxInclusive: region?.taxInclusive ?? false,
      items:
        discountedSubtotal > 0
          ? [{ id: "cart_subtotal", amount: discountedSubtotal, quantity: 1 }]
          : [],
      shippingAmount: shippingTotal,
    });

    const taxTotal = taxResult.totalTaxAmount;
    const total = region?.taxInclusive
      ? discountedSubtotal + shippingTotal
      : discountedSubtotal + shippingTotal + taxTotal;

    return {
      ...raw,
      subtotal,
      discountTotal,
      shippingTotal,
      taxTotal,
      total,
    };
  }

  async create(rawInput: CreateCartInput): Promise<CartDTO> {
    const parsed = createCartSchema.parse(rawInput);
    const region = await this.deps.regionService.retrieve(parsed.regionId);

    if (!region) {
      throw new Error(`Region "${parsed.regionId}" not found`);
    }

    const raw = await this.deps.repo.create({
      regionId: region.id,
      currencyCode: region.currencyCode,
      salesChannelId: parsed.salesChannelId ?? null,
      customerId: parsed.customerId ?? null,
      email: parsed.email ?? null,
      metadata: parsed.metadata,
    });

    return this.calculateCart(raw);
  }

  async retrieve(id: string): Promise<CartDTO | null> {
    const raw = await this.deps.repo.findById(id);
    return raw ? this.calculateCart(raw) : null;
  }

  async claimForCompletion(id: string): Promise<CartDTO | null> {
    const raw = await this.deps.repo.claimForCompletion(id);
    return raw ? this.calculateCart(raw) : null;
  }

  async update(id: string, rawInput: UpdateCartInput): Promise<CartDTO | null> {
    const parsed = updateCartSchema.parse(rawInput);
    const raw = await this.deps.repo.update(id, parsed);

    if (!raw) {
      return null;
    }

    await this.deps.events?.emit("cart.updated", { cartId: id });

    return this.calculateCart(raw);
  }

  async addLineItem(
    cartId: string,
    rawInput: { variantId: string; quantity?: number },
  ): Promise<CartDTO> {
    const parsed = addCartLineItemSchema.parse(rawInput);
    const cart = await this.deps.repo.findById(cartId);

    if (!cart) {
      throw new Error(`Cart "${cartId}" not found`);
    }

    if (cart.completedAt) {
      throw new Error(`Cart "${cartId}" is already completed`);
    }

    const variants = await this.deps.productService.findVariantsByIds([parsed.variantId]);
    const variant = variants[0];

    if (!variant) {
      throw new Error(`Variant "${parsed.variantId}" not found`);
    }

    const product = await this.deps.productService.retrieve(variant.productId);

    if (!product) {
      throw new Error(`Product "${variant.productId}" not found`);
    }

    const { map } = await this.deps.linkRegistry.findLinkedIds("product_variant", "price_set", [
      variant.id,
    ]);
    const priceSetId = map.get(variant.id)?.[0];
    let unitPrice = 0;

    if (priceSetId) {
      const calc = await this.deps.pricingService.calculatePrices([priceSetId], {
        currencyCode: cart.currencyCode,
        quantity: parsed.quantity,
      });
      unitPrice = calc.get(priceSetId)?.calculatedAmount ?? 0;
    }

    await this.deps.repo.addLineItem(cartId, {
      productId: product.id,
      variantId: variant.id,
      title: product.title,
      variantTitle: variant.title,
      sku: variant.sku,
      unitPrice,
      quantity: parsed.quantity,
    });

    await this.deps.events?.emit("cart.updated", { cartId });

    return (await this.retrieve(cartId))!;
  }

  async updateLineItem(
    cartId: string,
    lineId: string,
    rawInput: { quantity: number },
  ): Promise<CartDTO | null> {
    const { quantity } = updateCartLineItemSchema.parse(rawInput);
    const updated = await this.deps.repo.updateLineItem(cartId, lineId, quantity);

    if (!updated) {
      return null;
    }

    await this.deps.events?.emit("cart.updated", { cartId });

    return this.retrieve(cartId);
  }

  async deleteLineItem(cartId: string, lineId: string): Promise<CartDTO | null> {
    const deleted = await this.deps.repo.deleteLineItem(cartId, lineId);

    if (!deleted) {
      return null;
    }

    await this.deps.events?.emit("cart.updated", { cartId });

    return this.retrieve(cartId);
  }

  async addShippingMethod(
    cartId: string,
    rawInput: { shippingOptionId?: string; providerId?: string; name?: string },
  ): Promise<CartDTO> {
    const parsed = addCartShippingMethodSchema.parse(rawInput);
    const cart = await this.retrieve(cartId);

    if (!cart) {
      throw new Error(`Cart "${cartId}" not found`);
    }

    if (parsed.shippingOptionId && this.deps.shippingService) {
      const configured = await this.deps.shippingService.listShippingOptions({
        currencyCode: cart.currencyCode,
        countryCode: cart.shippingAddress?.countryCode,
        subtotal: cart.subtotal,
        isReturn: false,
      });
      const matched = configured.find((opt) => opt.id === parsed.shippingOptionId);

      if (matched) {
        await this.deps.repo.setShippingMethod(cartId, {
          providerId: matched.providerId,
          name: matched.name,
          amount: matched.amount,
        });
        await this.deps.events?.emit("cart.updated", { cartId });

        return (await this.retrieve(cartId))!;
      }
    }

    const fulfillmentProvider = this.deps.providers.get("fulfillment", parsed.providerId);
    const rate = await fulfillmentProvider.calculateRate({
      destinationCountry: cart.shippingAddress?.countryCode ?? "us",
      itemCount: cart.items.reduce((sum, i) => sum + i.quantity, 0),
      subtotal: cart.subtotal,
      currencyCode: cart.currencyCode,
    });

    await this.deps.repo.setShippingMethod(cartId, {
      providerId: fulfillmentProvider.id,
      name: parsed.name,
      amount: rate.amount,
    });

    await this.deps.events?.emit("cart.updated", { cartId });

    return (await this.retrieve(cartId))!;
  }

  async applyPromoCode(cartId: string, rawInput: { code: string }): Promise<CartDTO> {
    const { code } = applyCartPromoSchema.parse(rawInput);
    const cart = await this.deps.repo.findById(cartId);

    if (!cart) {
      throw new Error(`Cart "${cartId}" not found`);
    }

    const promo = await this.deps.promotionService.findByCode(code);

    if (!promo || !this.deps.promotionService.isEligible(promo, cart.currencyCode)) {
      throw new Error(`Promotion code "${code}" is invalid or not eligible`);
    }

    await this.deps.repo.setPromoCodes(cartId, [...cart.promoCodes, code]);
    await this.deps.events?.emit("cart.updated", { cartId });

    return (await this.retrieve(cartId))!;
  }

  async removePromoCode(cartId: string, code: string): Promise<CartDTO | null> {
    const cart = await this.deps.repo.findById(cartId);

    if (!cart) {
      return null;
    }

    const upper = code.trim().toUpperCase();
    await this.deps.repo.setPromoCodes(
      cartId,
      cart.promoCodes.filter((c) => c !== upper),
    );

    return this.retrieve(cartId);
  }

  markCompleted(cartId: string, completedAt: Date | null): Promise<RawCartRecord | null> {
    return this.deps.repo.markCompleted(cartId, completedAt);
  }
}
