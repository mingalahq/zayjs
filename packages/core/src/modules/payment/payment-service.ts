import { createHash } from "node:crypto";
import type { IdempotencyRepository, PaymentRepository } from "@zay/db/internal";
import type {
  EventBusLike,
  PaymentCollectionDTO,
  PaymentRecordDTO,
  PaymentRefundDTO,
  PaymentWebhookEvent,
  PaymentWebhookResult,
  ProviderRegistryLike,
} from "@zay/types";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  ZayHttpError,
} from "#http/utils";
import { nonCriticalError, zayLogger } from "#kernel/logger";

export interface WebhookReconcileResult {
  handled: boolean;
  applied?: boolean;
  duplicate?: boolean;
  event?: PaymentWebhookEvent;
  paymentId?: string;
  paymentCollectionId?: string;
  collection?: PaymentCollectionDTO | null;
  reason?: string;
}

const TERMINAL_PAYMENT_STATUSES = new Set(["canceled", "error", "refunded", "partially_refunded"]);
const MAX_LOCAL_OPERATION_CACHE = 2_000;

function isDefinitiveProviderRejection(err: unknown): boolean {
  if (err instanceof ZayHttpError) {
    return err.status >= 400 && err.status < 500 && err.status !== 429;
  }

  if (typeof err === "object" && err !== null) {
    const record = err as { status?: unknown; statusCode?: unknown; retryable?: unknown };
    if (record.retryable === false) {
      return true;
    }

    const code = typeof record.status === "number" ? record.status : record.statusCode;
    if (typeof code === "number" && code >= 400 && code < 500 && code !== 408 && code !== 429) {
      return true;
    }
  }

  if (err instanceof Error) {
    if (err.name === "AbortError" || err.name === "TimeoutError") {
      return false;
    }

    if (
      /timeout|timed out|econnreset|etimedout|econnrefused|network|fetch failed/i.test(err.message)
    ) {
      return false;
    }

    // Explicit business/validation rejections from custom providers (e.g. declined/invalid amount)
    if (/declined|invalid|rejected|insufficient|not found|already refunded/i.test(err.message)) {
      return true;
    }
  }

  return false;
}

export class PaymentService {
  private readonly localOperationIds = new Set<string>();

  constructor(
    private readonly repo: PaymentRepository,
    private readonly providers: ProviderRegistryLike,
    private readonly events?: EventBusLike,
    private readonly idempotencyRepo?: IdempotencyRepository,
  ) {}

  private rememberLocalOperation(
    paymentId: string,
    kind: "captured" | "refunded",
    operationId?: string,
  ): void {
    if (!operationId) {
      return;
    }

    const key = `${paymentId}:${kind}:${operationId}`;
    if (this.localOperationIds.size >= MAX_LOCAL_OPERATION_CACHE) {
      const oldest = this.localOperationIds.values().next().value;
      if (oldest) {
        this.localOperationIds.delete(oldest);
      }
    }
    this.localOperationIds.add(key);
  }

  private hasLocalOperation(
    paymentId: string,
    kind: "captured" | "refunded",
    operationId?: string,
  ): boolean {
    if (!operationId) {
      return false;
    }

    return this.localOperationIds.has(`${paymentId}:${kind}:${operationId}`);
  }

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

    if (authRes.status !== "authorized" && authRes.status !== "captured") {
      throw new BadRequestError(`Payment authorization failed with status "${authRes.status}".`, {
        code: "PAYMENT_AUTHORIZATION_FAILED",
      });
    }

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
    await provider.cancel(externalTransactionId).catch((err) => nonCriticalError("payment", err));
    await this.repo.markCollectionCanceled(collectionId);
  }

  /**
   * Voids an authorized payment collection or refunds captured funds during checkout rollback.
   * Propagates provider failures so workflow compensation records `comp_failed` for retry.
   */
  async voidOrRefundCollection(
    collectionId: string,
    providerId: string,
    externalTransactionId: string,
  ): Promise<"refunded" | "canceled"> {
    const collection = await this.loadCollectionById(collectionId);
    const payment =
      collection?.payments.find((p) => p.externalTransactionId === externalTransactionId) ??
      collection?.payments[0];

    if (payment && payment.capturedAmount > payment.refundedAmount) {
      const refundable = payment.capturedAmount - payment.refundedAmount;
      await this.refundPayment(payment.id, refundable, "Checkout rollback");
      return "refunded";
    }

    const provider = this.providers.get("payment", providerId);
    await provider.cancel(externalTransactionId);
    await this.repo.markCollectionCanceled(collectionId);
    return "canceled";
  }

  async capturePayment(paymentId: string, amount?: number): Promise<PaymentCollectionDTO> {
    const payment = await this.repo.findPaymentById(paymentId);

    if (!payment) {
      throw new NotFoundError(`Payment "${paymentId}" not found.`);
    }

    const captureAmount = amount ?? payment.amount - payment.capturedAmount;

    if (captureAmount <= 0) {
      throw new ConflictError(`Payment "${paymentId}" has no remaining capturable amount.`);
    }

    // Reserve capture balance under PostgreSQL FOR UPDATE before calling the external PSP
    // so concurrent requests cannot double-capture real funds.
    const collection = await this.repo.recordCapture(paymentId, captureAmount);

    if (!collection) {
      throw new NotFoundError(`Payment collection not found for "${paymentId}".`);
    }

    const provider = this.providers.get("payment", payment.providerId);

    try {
      const captureRes = await provider.capture(payment.externalTransactionId, captureAmount);
      this.rememberLocalOperation(paymentId, "captured", captureRes.operationId);
    } catch (err) {
      await this.repo
        .revertCapture(paymentId, captureAmount)
        .catch((revertErr) => nonCriticalError("payment:revert-capture", revertErr));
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
      throw new NotFoundError(`Payment "${paymentId}" not found.`);
    }

    // Reserve refundable balance under PostgreSQL FOR UPDATE before calling the external PSP
    // so concurrent requests cannot double-refund real funds.
    const result = await this.repo.recordRefund(paymentId, amount, reason);

    if (!result) {
      throw new ConflictError(`Failed to record refund for payment "${paymentId}".`);
    }

    const provider = this.providers.get("payment", payment.providerId);

    try {
      const refundRes = await provider.refund(
        payment.externalTransactionId,
        amount,
        reason,
        result.refund.id,
      );
      this.rememberLocalOperation(paymentId, "refunded", refundRes.operationId);
    } catch (err) {
      if (isDefinitiveProviderRejection(err)) {
        await this.repo
          .revertRefund(paymentId, result.refund.id, amount)
          .catch((revertErr) => nonCriticalError("payment:revert-refund", revertErr));
      } else {
        zayLogger.warn(
          "[Payment] Refund outcome ambiguous; keeping balance reserved for reconciliation",
          {
            paymentId,
            refundId: result.refund.id,
            amount,
            error: err,
          },
        );
      }
      throw err;
    }

    return result;
  }

  private async loadCollectionById(collectionId: string): Promise<PaymentCollectionDTO | null> {
    const [existing] = await this.repo.findCollectionsByIds([collectionId]);
    return existing ?? null;
  }

  private async applyCapturedWebhook(
    payment: PaymentRecordDTO,
    event: Pick<PaymentWebhookResult, "amount" | "operationId" | "totalCaptured">,
  ): Promise<{ collection: PaymentCollectionDTO | null; applied: boolean }> {
    if (
      TERMINAL_PAYMENT_STATUSES.has(payment.status) ||
      this.hasLocalOperation(payment.id, "captured", event.operationId)
    ) {
      return {
        collection: await this.loadCollectionById(payment.paymentCollectionId),
        applied: false,
      };
    }

    const remaining = Math.max(0, payment.amount - payment.capturedAmount);
    const requestedDelta =
      event.totalCaptured !== undefined
        ? Math.max(0, event.totalCaptured - payment.capturedAmount)
        : (event.amount ?? remaining);
    const amount = Math.min(remaining, requestedDelta);

    if (amount <= 0) {
      return {
        collection: await this.loadCollectionById(payment.paymentCollectionId),
        applied: false,
      };
    }

    const collection = await this.repo.recordCapture(payment.id, amount);
    await this.events?.emit("payment.captured", { paymentId: payment.id, amount });

    return { collection, applied: true };
  }

  private async applyRefundedWebhook(
    payment: PaymentRecordDTO,
    event: Pick<PaymentWebhookResult, "amount" | "operationId" | "totalRefunded">,
  ): Promise<{ collection: PaymentCollectionDTO | null; applied: boolean }> {
    if (this.hasLocalOperation(payment.id, "refunded", event.operationId)) {
      return {
        collection: await this.loadCollectionById(payment.paymentCollectionId),
        applied: false,
      };
    }

    const refundable = Math.max(0, payment.capturedAmount - payment.refundedAmount);
    const requestedDelta =
      event.totalRefunded !== undefined
        ? Math.max(0, event.totalRefunded - payment.refundedAmount)
        : (event.amount ?? refundable);
    const amount = Math.min(refundable, requestedDelta);

    if (amount <= 0) {
      return {
        collection: await this.loadCollectionById(payment.paymentCollectionId),
        applied: false,
      };
    }

    const refunded = await this.repo.recordRefund(payment.id, amount, "Provider webhook refund");
    return { collection: refunded?.collection ?? null, applied: Boolean(refunded) };
  }

  private async applyWebhookTransition(
    payment: PaymentRecordDTO,
    event: PaymentWebhookResult,
  ): Promise<{ collection: PaymentCollectionDTO | null; applied: boolean }> {
    if (event.event === "captured") {
      return this.applyCapturedWebhook(payment, event);
    }

    if (event.event === "refunded") {
      return this.applyRefundedWebhook(payment, event);
    }

    if (event.event === "authorized") {
      const canAuthorize =
        !TERMINAL_PAYMENT_STATUSES.has(payment.status) &&
        payment.status !== "captured" &&
        payment.status !== "authorized";

      if (canAuthorize) {
        return {
          collection: await this.repo.markPaymentStatus(payment.id, "authorized"),
          applied: true,
        };
      }

      return {
        collection: await this.loadCollectionById(payment.paymentCollectionId),
        applied: false,
      };
    }

    if (event.event === "failed" || event.event === "canceled") {
      const settledOrCanceled = new Set([
        "captured",
        "partially_captured",
        "refunded",
        "partially_refunded",
        "canceled",
      ]);

      if (!settledOrCanceled.has(payment.status)) {
        return {
          collection: await this.repo.markPaymentStatus(
            payment.id,
            event.event === "failed" ? "error" : "canceled",
          ),
          applied: true,
        };
      }

      return {
        collection: await this.loadCollectionById(payment.paymentCollectionId),
        applied: false,
      };
    }

    return { collection: null, applied: false };
  }

  private async acquireWebhookIdempotencyKey(
    providerId: string,
    event: { externalTransactionId: string; event: string; amount?: number },
    rawBody: string,
  ): Promise<{ key: string | null; duplicate: boolean }> {
    if (!this.idempotencyRepo) {
      return { key: null, duplicate: false };
    }

    const payloadDigest = createHash("sha256")
      .update(
        `${providerId}:${event.externalTransactionId}:${event.event}:${event.amount ?? ""}:${rawBody}`,
      )
      .digest("hex");
    const key = `webhook-payment:${providerId}:${payloadDigest}`;
    const acquired = await this.idempotencyRepo.acquire({
      key,
      method: "POST",
      path: `/store/webhooks/payments/${providerId}`,
      requestHash: payloadDigest,
    });

    return {
      key,
      duplicate: acquired.state === "replay" || acquired.state === "in_progress",
    };
  }

  /**
   * Idempotently reconciles an incoming payment provider webhook against stored payment records.
   */
  async reconcileWebhookEvent(
    providerId: string,
    rawBody: string,
    headers: Record<string, string | undefined>,
    onApplied?: (result: WebhookReconcileResult) => Promise<void>,
  ): Promise<WebhookReconcileResult> {
    const provider = this.providers.get("payment", providerId);

    if (!provider.handleWebhook) {
      return { handled: false, reason: `Provider "${providerId}" has no handleWebhook handler` };
    }

    if (provider.verifyWebhookSignature) {
      const valid = await provider.verifyWebhookSignature(rawBody, headers);

      if (!valid) {
        throw new UnauthorizedError("Invalid payment webhook signature.");
      }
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

    if (payment.providerId !== providerId) {
      return {
        handled: false,
        event: event.event,
        reason: `Payment "${payment.id}" belongs to provider "${payment.providerId}", not "${providerId}"`,
      };
    }

    const { key: webhookIdemKey, duplicate } = await this.acquireWebhookIdempotencyKey(
      providerId,
      event,
      rawBody,
    );

    if (duplicate) {
      return {
        handled: true,
        applied: false,
        duplicate: true,
        event: event.event,
        paymentId: payment.id,
        paymentCollectionId: payment.paymentCollectionId,
        collection: await this.loadCollectionById(payment.paymentCollectionId),
        reason: "Duplicate webhook event ignored",
      };
    }

    try {
      const { collection, applied } = await this.applyWebhookTransition(payment, event);
      const result: WebhookReconcileResult = {
        handled: true,
        applied,
        duplicate: false,
        event: event.event,
        paymentId: payment.id,
        paymentCollectionId: payment.paymentCollectionId,
        collection,
      };

      if (onApplied) {
        await onApplied(result);
      }

      if (this.idempotencyRepo && webhookIdemKey) {
        await this.idempotencyRepo.complete(webhookIdemKey, 200, {
          handled: true,
          event: event.event,
        });
      }

      return result;
    } catch (err) {
      if (this.idempotencyRepo && webhookIdemKey) {
        await this.idempotencyRepo.release(webhookIdemKey).catch((error) => {
          zayLogger.error("[Payment] Failed to release webhook idempotency lock", {
            key: webhookIdemKey,
            error,
          });
        });
      }

      throw err;
    }
  }
}
