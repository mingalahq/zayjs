import type { PaymentRepository } from "@zay/db/internal";
import type {
  EventBusLike,
  PaymentCollectionDTO,
  PaymentRecordDTO,
  PaymentRefundDTO,
  PaymentWebhookEvent,
  ProviderRegistryLike,
} from "@zay/types";
import { logNonCriticalError } from "#kernel/logger";

export interface WebhookReconcileResult {
  handled: boolean;
  event?: PaymentWebhookEvent;
  paymentId?: string;
  paymentCollectionId?: string;
  collection?: PaymentCollectionDTO | null;
  reason?: string;
}

export class PaymentService {
  constructor(
    private readonly repo: PaymentRepository,
    private readonly providers: ProviderRegistryLike,
    private readonly events?: EventBusLike,
  ) {}

  findCollectionsByIds(ids: string[]): Promise<PaymentCollectionDTO[]> {
    return this.repo.findCollectionsByIds(ids);
  }

  findPaymentById(paymentId: string): Promise<PaymentRecordDTO | null> {
    return this.repo.findPaymentById(paymentId);
  }

  findByExternalTransactionId(externalTransactionId: string): Promise<PaymentRecordDTO | null> {
    return this.repo.findPaymentByExternalTransactionId(externalTransactionId);
  }

  async authorizeCollection(input: {
    amount: number;
    currencyCode: string;
    referenceId: string;
    providerId?: string;
  }): Promise<{ collection: PaymentCollectionDTO; payment: PaymentRecordDTO }> {
    const provider = this.providers.get("payment", input.providerId);
    const authRes = await provider.authorize({
      amount: input.amount,
      currencyCode: input.currencyCode,
      referenceId: input.referenceId,
    });

    const collection = await this.repo.createCollection({
      currencyCode: input.currencyCode,
      amount: input.amount,
    });

    const payment = await this.repo.addAuthorizedPayment({
      paymentCollectionId: collection.id,
      providerId: provider.id,
      externalTransactionId: authRes.transactionId,
      currencyCode: input.currencyCode,
      amount: input.amount,
    });

    if (authRes.status === "captured") {
      const captured = await this.repo.recordCapture(payment.id, input.amount);

      if (captured) {
        const refreshed = captured.payments.find((p) => p.id === payment.id) ?? payment;
        return { collection: captured, payment: refreshed };
      }
    }

    const [hydrated] = await this.repo.findCollectionsByIds([collection.id]);

    return { collection: hydrated ?? collection, payment };
  }

  async cancelCollection(
    collectionId: string,
    providerId: string,
    externalTransactionId: string,
  ): Promise<void> {
    const provider = this.providers.get("payment", providerId);
    await provider
      .cancel(externalTransactionId)
      .catch((err) => logNonCriticalError("payment", err));
    await this.repo.markCollectionCanceled(collectionId);
  }

  async capturePayment(paymentId: string, amount?: number): Promise<PaymentCollectionDTO> {
    const payment = await this.repo.findPaymentById(paymentId);

    if (!payment) {
      throw new Error(`Payment "${paymentId}" not found`);
    }

    const captureAmount = amount ?? payment.amount - payment.capturedAmount;

    if (captureAmount <= 0) {
      throw new Error(`Payment "${paymentId}" has no remaining capturable amount`);
    }

    // Reserve capture balance under PostgreSQL FOR UPDATE before calling the external PSP
    // so concurrent requests cannot double-capture real funds.
    const collection = await this.repo.recordCapture(paymentId, captureAmount);

    if (!collection) {
      throw new Error(`Payment collection not found for "${paymentId}"`);
    }

    const provider = this.providers.get("payment", payment.providerId);

    try {
      await provider.capture(payment.externalTransactionId, captureAmount);
    } catch (err) {
      await this.repo
        .revertCapture(paymentId, captureAmount)
        .catch((revertErr) => logNonCriticalError("payment:revert-capture", revertErr));
      throw err;
    }

    await this.events?.emit("payment.captured", {
      paymentId,
      amount: captureAmount,
    });

    return collection;
  }

  async refundPayment(
    paymentId: string,
    amount: number,
    reason?: string,
  ): Promise<{ collection: PaymentCollectionDTO; refund: PaymentRefundDTO }> {
    const payment = await this.repo.findPaymentById(paymentId);

    if (!payment) {
      throw new Error(`Payment "${paymentId}" not found`);
    }

    // Reserve refundable balance under PostgreSQL FOR UPDATE before calling the external PSP
    // so concurrent requests cannot double-refund real funds.
    const result = await this.repo.recordRefund(paymentId, amount, reason);

    if (!result) {
      throw new Error(`Failed to record refund for payment "${paymentId}"`);
    }

    const provider = this.providers.get("payment", payment.providerId);

    try {
      await provider.refund(payment.externalTransactionId, amount, reason);
    } catch (err) {
      await this.repo
        .revertRefund(paymentId, result.refund.id, amount)
        .catch((revertErr) => logNonCriticalError("payment:revert-refund", revertErr));
      throw err;
    }

    return result;
  }

  /**
   * Idempotently reconciles an incoming payment provider webhook against stored payment records.
   */
  async reconcileWebhookEvent(
    providerId: string,
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): Promise<WebhookReconcileResult> {
    const provider = this.providers.get("payment", providerId);

    if (!provider.handleWebhook) {
      return { handled: false, reason: `Provider "${providerId}" has no handleWebhook handler` };
    }

    const event = await provider.handleWebhook(rawBody, headers);

    if (!event) {
      return { handled: false, reason: "Webhook event ignored by provider" };
    }

    const payment = await this.repo.findPaymentByExternalTransactionId(event.externalTransactionId);

    if (!payment) {
      return {
        handled: false,
        event: event.event,
        reason: `No payment matched externalTransactionId "${event.externalTransactionId}"`,
      };
    }

    let collection: PaymentCollectionDTO | null = null;

    if (event.event === "captured") {
      const remaining = Math.max(0, payment.amount - payment.capturedAmount);
      const amount = Math.min(remaining, event.amount ?? remaining);

      if (amount > 0) {
        collection = await this.repo.recordCapture(payment.id, amount);
        await this.events?.emit("payment.captured", { paymentId: payment.id, amount });
      } else {
        const [existing] = await this.repo.findCollectionsByIds([payment.paymentCollectionId]);
        collection = existing ?? null;
      }
    } else if (event.event === "authorized") {
      if (payment.status !== "captured" && payment.status !== "authorized") {
        collection = await this.repo.markPaymentStatus(payment.id, "authorized");
      } else {
        const [existing] = await this.repo.findCollectionsByIds([payment.paymentCollectionId]);
        collection = existing ?? null;
      }
    } else if (event.event === "failed" || event.event === "canceled") {
      if (payment.status !== "captured" && payment.status !== "canceled") {
        collection = await this.repo.markPaymentStatus(
          payment.id,
          event.event === "failed" ? "error" : "canceled",
        );
      } else {
        const [existing] = await this.repo.findCollectionsByIds([payment.paymentCollectionId]);
        collection = existing ?? null;
      }
    } else if (event.event === "refunded") {
      const refundable = Math.max(0, payment.capturedAmount - payment.refundedAmount);
      const amount = Math.min(refundable, event.amount ?? refundable);

      if (amount > 0) {
        const refunded = await this.repo.recordRefund(
          payment.id,
          amount,
          "Provider webhook refund",
        );
        collection = refunded?.collection ?? null;
      } else {
        const [existing] = await this.repo.findCollectionsByIds([payment.paymentCollectionId]);
        collection = existing ?? null;
      }
    }

    return {
      handled: true,
      event: event.event,
      paymentId: payment.id,
      paymentCollectionId: payment.paymentCollectionId,
      collection,
    };
  }
}
