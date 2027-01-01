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
import type { CustomerService } from "../customer/customer-service.js";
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
  customerService?: CustomerService;
  shippingService?: ShippingService;
  linkRegistry: LinkRegistry;
  providers: ProviderRegistryLike;
  events?: EventBusLike;
}

export class CartService {
  constructor(private readonly deps: CartServiceDeps) {}

  private async resolveCustomerGroupIds(customerId: string | null): Promise<string[]> {
    if (!customerId || !this.deps.customerService) {
      return [];
    }

    const customer = await this.deps.customerService.retrieve(customerId);
    return (customer?.groups ?? []).map((g) => g.id);
  }

  private async loadProductCategoryMap(productIds: string[]): Promise<Map<string, string[]>> {
    const uniqueIds = Array.from(new Set(productIds));

    if (uniqueIds.length === 0 || !this.deps.productService.findCategoryIdsByProductIds) {
      return new Map();
    }

    return this.deps.productService.findCategoryIdsByProductIds(uniqueIds);
  }

  private buildTaxableLineItems(
    raw: RawCartRecord,
    subtotal: number,
    discountedSubtotal: number,
    categoryMap: Map<string, string[]>,
  ) {
    if (discountedSubtotal <= 0 || raw.items.length === 0 || subtotal <= 0) {
      return [];
    }

    let remainingNet = discountedSubtotal;

    return raw.items.map((item, idx) => {
      const lineGross = item.unitPrice * item.quantity;
      const isLast = idx === raw.items.length - 1;
      const lineNet = isLast
        ? Math.max(0, remainingNet)
        : Math.max(0, Math.round((lineGross * discountedSubtotal) / subtotal));
      remainingNet -= lineNet;

      return {
        id: item.id,
        productId: item.productId,
        categoryIds: categoryMap.get(item.productId) ?? [],
        amount: lineNet,
        quantity: 1,
      };
    });
  }

  private async calculateCart(raw: RawCartRecord): Promise<CartDTO> {
    const [region, customerGroupIds, categoryMap] = await Promise.all([
      this.deps.regionService.retrieve(raw.regionId),
      this.resolveCustomerGroupIds(raw.customerId),
      this.loadProductCategoryMap(raw.items.map((item) => item.productId)),
    ]);

    const subtotal = raw.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    const shippingTotal = raw.shippingMethods.reduce((sum, m) => sum + m.amount, 0);
    const allCategoryIds = Array.from(
      new Set(raw.items.flatMap((item) => categoryMap.get(item.productId) ?? [])),
    );

    const { discountTotal } = await this.deps.promotionService.calculateDiscount(
      raw.promoCodes,
      subtotal,
      raw.currencyCode,
      new Date(),
      {
        regionId: raw.regionId,
        salesChannelId: raw.salesChannelId,
        customerId: raw.customerId,
        customerGroupIds,
        productIds: raw.items.map((item) => item.productId),
        categoryIds: allCategoryIds,
        items: raw.items.map((item) => ({
          productId: item.productId,
          categoryIds: categoryMap.get(item.productId) ?? [],
          lineTotal: item.unitPrice * item.quantity,
        })),
      },
    );

    const discountedSubtotal = Math.max(0, subtotal - discountTotal);
    const taxProvider = this.deps.providers.get("tax");
    const taxResult = await taxProvider.calculateTaxLines({
      currencyCode: raw.currencyCode,
      countryCode: raw.shippingAddress?.countryCode ?? region?.countries[0]?.iso2 ?? "us",
      provinceCode: raw.shippingAddress?.province ?? null,
      regionId: raw.regionId,
      taxInclusive: region?.taxInclusive ?? false,
      items: this.buildTaxableLineItems(raw, subtotal, discountedSubtotal, categoryMap),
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
    cart: Pick<RawCartRecord, "currencyCode" | "regionId" | "salesChannelId" | "customerId">,
    quantity: number,
  ): Promise<number> {
    const [{ map }, customerGroupIds] = await Promise.all([
      this.deps.linkRegistry.findLinkedIds("product_variant", "price_set", [variantId]),
      this.resolveCustomerGroupIds(cart.customerId),
    ]);
    const priceSetId = map.get(variantId)?.[0];

    if (!priceSetId) {
      throw new ValidationError(
        `Variant "${variantId}" has no price configured for "${cart.currencyCode}".`,
      );
    }

    const calc = await this.deps.pricingService.calculatePrices([priceSetId], {
      currencyCode: cart.currencyCode,
      quantity,
      regionId: cart.regionId,
      salesChannelId: cart.salesChannelId,
      customerId: cart.customerId,
      customerGroupIds,
    });
    const calculatedAmount = calc.get(priceSetId)?.calculatedAmount;

    if (calculatedAmount === null || calculatedAmount === undefined) {
      throw new ValidationError(
        `Variant "${variantId}" has no price configured for "${cart.currencyCode}".`,
      );
    }

    return calculatedAmount;
  }

  async claimForCompletion(id: string): Promise<CartDTO | null> {
    const raw = await this.deps.repo.claimForCompletion(id);
    return raw ? this.calculateCart(raw) : null;
  }

  private assertProviderAllowedForRegion(
    providerId: string,
    allowedFulfillmentProviders: string[],
  ): void {
    if (
      allowedFulfillmentProviders.length > 0 &&
      !allowedFulfillmentProviders.includes(providerId)
    ) {
      throw new ValidationError(
        `Fulfillment provider "${providerId}" is not enabled for this region.`,
      );
    }
  }

  private async resolveShippingOptionQuote(
    cart: CartDTO,
    shippingOptionId: string,
    allowedFulfillmentProviders: string[],
    itemCount: number,
  ): Promise<{ providerId: string; name: string; amount: number; shippingOptionId: string }> {
    const configured = this.deps.shippingService
      ? await this.deps.shippingService.listShippingOptions({
          currencyCode: cart.currencyCode,
          countryCode: cart.shippingAddress?.countryCode,
          subtotal: cart.subtotal,
          isReturn: false,
        })
      : [];
    const matched = configured.find((opt) => opt.id === shippingOptionId);

    if (matched) {
      this.assertProviderAllowedForRegion(matched.providerId, allowedFulfillmentProviders);

      return {
        providerId: matched.providerId,
        name: matched.name,
        amount: matched.amount,
        shippingOptionId: matched.id,
      };
    }

    if (configured.length === 0 && shippingOptionId.startsWith("so_")) {
      const providerId = shippingOptionId.slice(3);

      if (!this.deps.providers.list().fulfillment.includes(providerId)) {
        throw new ValidationError(
          `Shipping option "${shippingOptionId}" is not eligible for this cart.`,
        );
      }

      this.assertProviderAllowedForRegion(providerId, allowedFulfillmentProviders);
      const provider = this.deps.providers.get("fulfillment", providerId);
      const rate = await provider.calculateRate({
        destinationCountry: cart.shippingAddress?.countryCode ?? "us",
        itemCount: Math.max(1, itemCount),
        subtotal: cart.subtotal,
        currencyCode: cart.currencyCode,
      });

      return {
        providerId: provider.id,
        name:
          provider.id === "flat-rate" ? "Standard Flat-Rate Shipping" : `${provider.id} Shipping`,
        amount: rate.amount,
        shippingOptionId,
      };
    }

    throw new ValidationError(
      `Shipping option "${shippingOptionId}" is not eligible for this cart.`,
    );
  }

  private async resolveShippingQuote(
    cart: CartDTO,
    input: { shippingOptionId?: string; providerId?: string; name?: string },
  ): Promise<{ providerId: string; name: string; amount: number; shippingOptionId?: string }> {
    const region = await this.deps.regionService.retrieve(cart.regionId);
    const allowedFulfillmentProviders = region?.fulfillmentProviderIds ?? [];
    const itemCount = cart.items.reduce((sum, item) => sum + item.quantity, 0);

    if (input.shippingOptionId) {
      return this.resolveShippingOptionQuote(
        cart,
        input.shippingOptionId,
        allowedFulfillmentProviders,
        itemCount,
      );
    }

    const fulfillmentProvider = this.deps.providers.get("fulfillment", input.providerId);
    this.assertProviderAllowedForRegion(fulfillmentProvider.id, allowedFulfillmentProviders);

    const rate = await fulfillmentProvider.calculateRate({
      destinationCountry: cart.shippingAddress?.countryCode ?? "us",
      itemCount: Math.max(1, itemCount),
      subtotal: cart.subtotal,
      currencyCode: cart.currencyCode,
    });

    return {
      providerId: fulfillmentProvider.id,
      name: input.name ?? `${fulfillmentProvider.id} Shipping`,
      amount: rate.amount,
    };
  }

  /**
   * Re-validates product availability, refreshes every line item's unit price,
   * and re-validates / re-quotes shipping methods prior to checkout payment authorization.
   */
  async refreshPricesForCheckout(cartId: string): Promise<CartDTO> {
    const raw = await this.deps.repo.findById(cartId);

    if (!raw) {
      throw new NotFoundError(`Cart "${cartId}" not found.`);
    }

    for (const item of raw.items) {
      await this.assertProductPurchasable(item.productId, raw.salesChannelId);
      const currentPrice = await this.resolveVariantUnitPrice(item.variantId, raw, item.quantity);

      if (currentPrice !== item.unitPrice) {
        await this.deps.repo.updateLineItem(cartId, item.id, item.quantity, currentPrice);
      }
    }

    const repricedCart = (await this.retrieve(cartId))!;

    if (repricedCart.shippingMethods.length === 0) {
      if (repricedCart.shippingAddress) {
        throw new ValidationError("A shipping method must be selected before checkout.");
      }

      return repricedCart;
    }

    const selected = repricedCart.shippingMethods[0]!;
    const storedOptionId =
      typeof repricedCart.metadata?.shippingOptionId === "string"
        ? repricedCart.metadata.shippingOptionId
        : undefined;

    const refreshedShipping = await this.resolveShippingQuote(repricedCart, {
      shippingOptionId: storedOptionId,
      providerId: storedOptionId ? undefined : selected.providerId,
      name: selected.name,
    });

    if (
      refreshedShipping.amount !== selected.amount ||
      refreshedShipping.providerId !== selected.providerId ||
      refreshedShipping.name !== selected.name
    ) {
      await this.deps.repo.setShippingMethod(cartId, {
        providerId: refreshedShipping.providerId,
        name: refreshedShipping.name,
        amount: refreshedShipping.amount,
      });

      return (await this.retrieve(cartId))!;
    }

    return repricedCart;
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
    const unitPrice = await this.resolveVariantUnitPrice(variant.id, cart, cumulativeQty);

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

    const unitPrice = await this.resolveVariantUnitPrice(existingLine.variantId, cart, quantity);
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

    const quote = await this.resolveShippingQuote(cart, parsed);

    await this.deps.repo.setShippingMethod(cartId, {
      providerId: quote.providerId,
      name: quote.name,
      amount: quote.amount,
    });

    const nextMetadata = { ...(cart.metadata ?? {}) };
    if (quote.shippingOptionId) {
      nextMetadata.shippingOptionId = quote.shippingOptionId;
    } else {
      delete nextMetadata.shippingOptionId;
    }
    await this.deps.repo.update(cartId, { metadata: nextMetadata });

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
