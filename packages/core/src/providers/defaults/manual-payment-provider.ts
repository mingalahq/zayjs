import { generateEntityId } from "@zay/db";
import type {
  PaymentAuthorizeInput,
  PaymentOperationResult,
  PaymentProvider,
  PaymentStatus,
} from "@zay/types";

interface StoredTransaction {
  transactionId: string;
  status: PaymentStatus;
  amount: number;
  currencyCode: string;
  refundedAmount: number;
}

/**
 * Built-in zero-plugin Manual / Cash-on-Delivery (COD) Payment Provider.
 */
export class ManualPaymentProvider implements PaymentProvider {
  readonly id = "manual";
  private readonly transactions = new Map<string, StoredTransaction>();

  async authorize(input: PaymentAuthorizeInput): Promise<PaymentOperationResult> {
    const transactionId = generateEntityId("pay");
    const tx: StoredTransaction = {
      transactionId,
      status: "authorized",
      amount: input.amount,
      currencyCode: input.currencyCode,
      refundedAmount: 0,
    };
    this.transactions.set(transactionId, tx);

    return {
      transactionId,
      status: tx.status,
      amount: tx.amount,
      currencyCode: tx.currencyCode,
      raw: { provider: this.id, referenceId: input.referenceId },
    };
  }

  async capture(transactionId: string, amount?: number): Promise<PaymentOperationResult> {
    if (!transactionId.trim()) {
      throw new Error("Manual payment transaction ID is required");
    }

    const tx = this.transactions.get(transactionId);

    if (!tx) {
      // Manual/COD payments are durably persisted in PostgreSQL by PaymentService.
      // After a server restart or across replicas the in-memory map will not contain
      // earlier transactions, so capture must remain stateless and restart-safe.
      const capturedAmount = amount ?? 0;
      this.transactions.set(transactionId, {
        transactionId,
        status: "captured",
        amount: capturedAmount,
        currencyCode: "",
        refundedAmount: 0,
      });

      return {
        transactionId,
        status: "captured",
        amount: capturedAmount,
        currencyCode: "",
      };
    }

    tx.status = "captured";
    const capturedAmount = amount ?? tx.amount;

    return {
      transactionId: tx.transactionId,
      status: tx.status,
      amount: capturedAmount,
      currencyCode: tx.currencyCode,
    };
  }

  async refund(
    transactionId: string,
    amount: number,
    reason?: string,
  ): Promise<PaymentOperationResult> {
    if (!transactionId.trim()) {
      throw new Error("Manual payment transaction ID is required");
    }

    const tx = this.transactions.get(transactionId);

    if (!tx) {
      this.transactions.set(transactionId, {
        transactionId,
        status: "refunded",
        amount,
        currencyCode: "",
        refundedAmount: amount,
      });

      return {
        transactionId,
        status: "refunded",
        amount,
        currencyCode: "",
        raw: { refundedTotal: amount, reason },
      };
    }

    tx.refundedAmount += amount;

    if (tx.refundedAmount >= tx.amount) {
      tx.status = "refunded";
    }

    return {
      transactionId: tx.transactionId,
      status: tx.status,
      amount,
      currencyCode: tx.currencyCode,
      raw: { refundedTotal: tx.refundedAmount, reason },
    };
  }

  async cancel(transactionId: string): Promise<PaymentOperationResult> {
    if (!transactionId.trim()) {
      throw new Error("Manual payment transaction ID is required");
    }

    const tx = this.transactions.get(transactionId);

    if (!tx) {
      this.transactions.set(transactionId, {
        transactionId,
        status: "canceled",
        amount: 0,
        currencyCode: "",
        refundedAmount: 0,
      });

      return {
        transactionId,
        status: "canceled",
        amount: 0,
        currencyCode: "",
      };
    }

    tx.status = "canceled";

    return {
      transactionId: tx.transactionId,
      status: tx.status,
      amount: tx.amount,
      currencyCode: tx.currencyCode,
    };
  }

  async getStatus(transactionId: string): Promise<PaymentStatus> {
    return this.transactions.get(transactionId)?.status ?? "error";
  }
}
