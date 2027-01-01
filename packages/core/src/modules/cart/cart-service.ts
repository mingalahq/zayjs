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
import { ConflictError, NotFoundError, ValidationError } from "#http/utils";
import type { ShippingService } from "../fulfillment/shipping-service.js";
import type { PricingService } from "../pricing/pricing-service.js";
import type { ProductService } from "../product/product-service.js";
import type { PromotionService } from "../promotion/promotion-service.js";
import type { RegionService } from "../region/region-service.js";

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
      new Date(),
      {
        regionId: raw.regionId,
        salesChannelId: raw.salesChannelId,
        customerId: raw.customerId,
        productIds: raw.items.map((item) => item.productId),
      },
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
      throw new NotFoundError(`Region "${parsed.regionId}" not found.`);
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

  private async assertProductPurchasable(
    productId: string,
    salesChannelId: string | null,
  ): Promise<NonNullable<Awaited<ReturnType<ProductService["retrieve"]>>>> {
    const product = await this.deps.productService.retrieve(productId);

    if (!product) {
      throw new NotFoundError(`Product "${productId}" not found.`);
    }

    if (product.status !== "published") {
      throw new ValidationError(`Product "${product.title}" is not available for purchase.`);
    }

    if (salesChannelId) {
      const { map: channelMap } = await this.deps.linkRegistry.findLinkedIds(
        "product",
        "sales_channel",
        [product.id],
      );
      const linkedChannels = channelMap.get(product.id) ?? [];

      if (linkedChannels.length > 0 && !linkedChannels.includes(salesChannelId)) {
        throw new ValidationError(
          `Product "${product.title}" is not available in this sales channel.`,
        );
      }
    }

    return product;
  }

  private async resolveVariantUnitPrice(
    variantId: string,
    currencyCode: string,
    quantity: number,
  ): Promise<number> {
    const { map } = await this.deps.linkRegistry.findLinkedIds("product_variant", "price_set", [
      variantId,
    ]);
    const priceSetId = map.get(variantId)?.[0];

    if (!priceSetId) {
      throw new ValidationError(
        `Variant "${variantId}" has no price configured for "${currencyCode}".`,
      );
    }

    const calc = await this.deps.pricingService.calculatePrices([priceSetId], {
      currencyCode,
      quantity,
    });
    const calculatedAmount = calc.get(priceSetId)?.calculatedAmount;

    if (calculatedAmount === null || calculatedAmount === undefined) {
      throw new ValidationError(
        `Variant "${variantId}" has no price configured for "${currencyCode}".`,
      );
    }

    return calculatedAmount;
  }

  async claimForCompletion(id: string): Promise<CartDTO | null> {
    const raw = await this.deps.repo.claimForCompletion(id);
    return raw ? this.calculateCart(raw) : null;
  }

  /**
   * Re-validates product availability and refreshes every line item's unit price
   * from current DB pricing rules prior to checkout payment authorization.
   */
  async refreshPricesForCheckout(cartId: string): Promise<CartDTO> {
    const raw = await this.deps.repo.findById(cartId);

    if (!raw) {
      throw new NotFoundError(`Cart "${cartId}" not found.`);
    }

    for (const item of raw.items) {
      await this.assertProductPurchasable(item.productId, raw.salesChannelId);
      const currentPrice = await this.resolveVariantUnitPrice(
        item.variantId,
        raw.currencyCode,
        item.quantity,
      );

      if (currentPrice !== item.unitPrice) {
        await this.deps.repo.updateLineItem(cartId, item.id, item.quantity, currentPrice);
      }
    }

    return (await this.retrieve(cartId))!;
  }

  async update(id: string, rawInput: UpdateCartInput): Promise<CartDTO | null> {
    const parsed = updateCartSchema.parse(rawInput);
    const existing = await this.deps.repo.findById(id);

    if (!existing) {
      return null;
    }

    if (existing.completedAt) {
      throw new ConflictError(`Cart "${id}" is already completed.`);
    }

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
      throw new NotFoundError(`Cart "${cartId}" not found.`);
    }

    if (cart.completedAt) {
      throw new ConflictError(`Cart "${cartId}" is already completed.`);
    }

    const variants = await this.deps.productService.findVariantsByIds([parsed.variantId]);
    const variant = variants[0];

    if (!variant) {
      throw new NotFoundError(`Variant "${parsed.variantId}" not found.`);
    }

    const product = await this.assertProductPurchasable(variant.productId, cart.salesChannelId);
    const existingLine = cart.items.find((i) => i.variantId === variant.id);
    const cumulativeQty = (existingLine?.quantity ?? 0) + parsed.quantity;
    const unitPrice = await this.resolveVariantUnitPrice(
      variant.id,
      cart.currencyCode,
      cumulativeQty,
    );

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
    const cart = await this.deps.repo.findById(cartId);

    if (!cart) {
      return null;
    }

    if (cart.completedAt) {
      throw new ConflictError(`Cart "${cartId}" is already completed.`);
    }

    const existingLine = cart.items.find((i) => i.id === lineId);

    if (!existingLine) {
      return null;
    }

    const unitPrice = await this.resolveVariantUnitPrice(
      existingLine.variantId,
      cart.currencyCode,
      quantity,
    );
    const updated = await this.deps.repo.updateLineItem(cartId, lineId, quantity, unitPrice);

    if (!updated) {
      return null;
    }

    await this.deps.events?.emit("cart.updated", { cartId });

    return this.retrieve(cartId);
  }

  async deleteLineItem(cartId: string, lineId: string): Promise<CartDTO | null> {
    const cart = await this.deps.repo.findById(cartId);

    if (!cart) {
      return null;
    }

    if (cart.completedAt) {
      throw new ConflictError(`Cart "${cartId}" is already completed.`);
    }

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
      throw new NotFoundError(`Cart "${cartId}" not found.`);
    }

    if (cart.completedAt) {
      throw new ConflictError(`Cart "${cartId}" is already completed.`);
    }

    const region = await this.deps.regionService.retrieve(cart.regionId);
    const allowedFulfillmentProviders = region?.fulfillmentProviderIds ?? [];

    if (parsed.shippingOptionId) {
      if (!this.deps.shippingService) {
        throw new ValidationError("Shipping options service is not configured.");
      }

      const configured = await this.deps.shippingService.listShippingOptions({
        currencyCode: cart.currencyCode,
        countryCode: cart.shippingAddress?.countryCode,
        subtotal: cart.subtotal,
        isReturn: false,
      });
      const matched = configured.find((opt) => opt.id === parsed.shippingOptionId);

      if (!matched) {
        throw new ValidationError(
          `Shipping option "${parsed.shippingOptionId}" is not eligible for this cart.`,
        );
      }

      if (
        allowedFulfillmentProviders.length > 0 &&
        !allowedFulfillmentProviders.includes(matched.providerId)
      ) {
        throw new ValidationError(
          `Fulfillment provider "${matched.providerId}" is not enabled for this region.`,
        );
      }

      await this.deps.repo.setShippingMethod(cartId, {
        providerId: matched.providerId,
        name: matched.name,
        amount: matched.amount,
      });
      await this.deps.events?.emit("cart.updated", { cartId });

      return (await this.retrieve(cartId))!;
    }

    const fulfillmentProvider = this.deps.providers.get("fulfillment", parsed.providerId);

    if (
      allowedFulfillmentProviders.length > 0 &&
      !allowedFulfillmentProviders.includes(fulfillmentProvider.id)
    ) {
      throw new ValidationError(
        `Fulfillment provider "${fulfillmentProvider.id}" is not enabled for this region.`,
      );
    }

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
      throw new NotFoundError(`Cart "${cartId}" not found.`);
    }

    if (cart.completedAt) {
      throw new ConflictError(`Cart "${cartId}" is already completed.`);
    }

    const normalized = code.trim().toUpperCase();
    const alreadyApplied = cart.promoCodes.includes(normalized);

    if (alreadyApplied) {
      return (await this.retrieve(cartId))!;
    }

    if (cart.promoCodes.length >= 3) {
      throw new ValidationError("Maximum number of promotion codes (3) reached for this cart.");
    }

    const promo = await this.deps.promotionService.findByCode(normalized);

    if (!promo || !this.deps.promotionService.isEligible(promo, cart.currencyCode)) {
      throw new ValidationError(`Promotion code "${code}" is invalid or not eligible.`);
    }

    await this.deps.repo.setPromoCodes(cartId, [...cart.promoCodes, normalized]);
    await this.deps.events?.emit("cart.updated", { cartId });

    return (await this.retrieve(cartId))!;
  }

  async removePromoCode(cartId: string, code: string): Promise<CartDTO | null> {
    const cart = await this.deps.repo.findById(cartId);

    if (!cart) {
      return null;
    }

    if (cart.completedAt) {
      throw new ConflictError(`Cart "${cartId}" is already completed.`);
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
