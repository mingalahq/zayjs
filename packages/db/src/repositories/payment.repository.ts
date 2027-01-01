import type {
  PaymentCollectionDTO,
  PaymentCollectionStatus,
  PaymentRecordDTO,
  PaymentRefundDTO,
} from "@zay/types";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { generateEntityId } from "../id.js";
import { paymentCollections, paymentRefunds, payments } from "../schemas/payment.js";

export interface PaymentRepository {
  createCollection(input: { currencyCode: string; amount: number }): Promise<PaymentCollectionDTO>;
  findCollectionsByIds(ids: string[]): Promise<PaymentCollectionDTO[]>;
  addAuthorizedPayment(input: {
    paymentCollectionId: string;
    providerId: string;
    externalTransactionId: string;
    currencyCode: string;
    amount: number;
  }): Promise<PaymentRecordDTO>;
  findPaymentById(paymentId: string): Promise<PaymentRecordDTO | null>;
  findPaymentByExternalTransactionId(
    externalTransactionId: string,
  ): Promise<PaymentRecordDTO | null>;
  recordCapture(paymentId: string, amount: number): Promise<PaymentCollectionDTO | null>;
  revertCapture(paymentId: string, amount: number): Promise<void>;
  recordRefund(
    paymentId: string,
    amount: number,
    reason?: string,
  ): Promise<{ collection: PaymentCollectionDTO; refund: PaymentRefundDTO } | null>;
  revertRefund(paymentId: string, refundId: string, amount: number): Promise<void>;
  markPaymentStatus(
    paymentId: string,
    status: "authorized" | "captured" | "canceled" | "error",
  ): Promise<PaymentCollectionDTO | null>;
  markCollectionCanceled(collectionId: string): Promise<void>;
}

function computeCollectionStatus(col: {
  amount: number;
  authorizedAmount: number;
  capturedAmount: number;
  refundedAmount: number;
}): PaymentCollectionStatus {
  if (
    col.refundedAmount > 0 &&
    col.refundedAmount >= col.capturedAmount &&
    col.capturedAmount > 0
  ) {
    return "refunded";
  }

  if (col.refundedAmount > 0) {
    return "partially_refunded";
  }

  if (col.capturedAmount >= col.amount && col.amount > 0) {
    return "captured";
  }

  if (col.capturedAmount > 0) {
    return "partially_captured";
  }

  if (col.authorizedAmount > 0) {
    return "authorized";
  }

  return "not_paid";
}

export class PostgresPaymentRepository implements PaymentRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  async createCollection(input: {
    currencyCode: string;
    amount: number;
  }): Promise<PaymentCollectionDTO> {
    const id = generateEntityId("paycol");
    const [row] = await this.db
      .insert(paymentCollections)
      .values({
        id,
        currencyCode: input.currencyCode.toLowerCase(),
        amount: input.amount,
        status: "not_paid",
      })
      .returning();

    return {
      id: row!.id,
      currencyCode: row!.currencyCode,
      amount: row!.amount,
      authorizedAmount: row!.authorizedAmount,
      capturedAmount: row!.capturedAmount,
      refundedAmount: row!.refundedAmount,
      status: row!.status as PaymentCollectionStatus,
      payments: [],
      createdAt: row!.createdAt.toISOString(),
      updatedAt: row!.updatedAt.toISOString(),
    };
  }

  async findCollectionsByIds(ids: string[]): Promise<PaymentCollectionDTO[]> {
    if (ids.length === 0) {
      return [];
    }

    const colRows = await this.db
      .select()
      .from(paymentCollections)
      .where(and(inArray(paymentCollections.id, ids), isNull(paymentCollections.deletedAt)));

    if (colRows.length === 0) {
      return [];
    }

    const payRows = await this.db
      .select()
      .from(payments)
      .where(inArray(payments.paymentCollectionId, ids));

    const payIds = payRows.map((p) => p.id);
    const refRows =
      payIds.length > 0
        ? await this.db
            .select()
            .from(paymentRefunds)
            .where(inArray(paymentRefunds.paymentId, payIds))
        : [];

    const refsByPay = new Map<string, PaymentRefundDTO[]>();

    for (const r of refRows) {
      const list = refsByPay.get(r.paymentId) ?? [];
      list.push({
        id: r.id,
        paymentId: r.paymentId,
        amount: r.amount,
        reason: r.reason ?? null,
        createdAt: r.createdAt.toISOString(),
      });
      refsByPay.set(r.paymentId, list);
    }

    const paysByCol = new Map<string, PaymentRecordDTO[]>();

    for (const p of payRows) {
      const list = paysByCol.get(p.paymentCollectionId) ?? [];
      list.push({
        id: p.id,
        paymentCollectionId: p.paymentCollectionId,
        providerId: p.providerId,
        externalTransactionId: p.externalTransactionId,
        currencyCode: p.currencyCode,
        amount: p.amount,
        capturedAmount: p.capturedAmount,
        refundedAmount: p.refundedAmount,
        status: p.status,
        refunds: refsByPay.get(p.id) ?? [],
        createdAt: p.createdAt.toISOString(),
      });
      paysByCol.set(p.paymentCollectionId, list);
    }

    return colRows.map((c) => ({
      id: c.id,
      currencyCode: c.currencyCode,
      amount: c.amount,
      authorizedAmount: c.authorizedAmount,
      capturedAmount: c.capturedAmount,
      refundedAmount: c.refundedAmount,
      status: c.status as PaymentCollectionStatus,
      payments: paysByCol.get(c.id) ?? [],
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    }));
  }

  async addAuthorizedPayment(input: {
    paymentCollectionId: string;
    providerId: string;
    externalTransactionId: string;
    currencyCode: string;
    amount: number;
  }): Promise<PaymentRecordDTO> {
    const id = generateEntityId("pay");

    return this.db.transaction(async (tx) => {
      const [col] = await tx
        .select()
        .from(paymentCollections)
        .where(eq(paymentCollections.id, input.paymentCollectionId))
        .for("update")
        .limit(1);

      const [row] = await tx
        .insert(payments)
        .values({
          id,
          paymentCollectionId: input.paymentCollectionId,
          providerId: input.providerId,
          externalTransactionId: input.externalTransactionId,
          currencyCode: input.currencyCode.toLowerCase(),
          amount: input.amount,
          status: "authorized",
        })
        .returning();

      if (col) {
        const nextAuth = col.authorizedAmount + input.amount;
        const status = computeCollectionStatus({
          amount: col.amount,
          authorizedAmount: nextAuth,
          capturedAmount: col.capturedAmount,
          refundedAmount: col.refundedAmount,
        });
        await tx
          .update(paymentCollections)
          .set({ authorizedAmount: nextAuth, status, updatedAt: new Date() })
          .where(eq(paymentCollections.id, col.id));
      }

      return {
        id: row!.id,
        paymentCollectionId: row!.paymentCollectionId,
        providerId: row!.providerId,
        externalTransactionId: row!.externalTransactionId,
        currencyCode: row!.currencyCode,
        amount: row!.amount,
        capturedAmount: row!.capturedAmount,
        refundedAmount: row!.refundedAmount,
        status: row!.status,
        refunds: [],
        createdAt: row!.createdAt.toISOString(),
      };
    });
  }

  async findPaymentById(paymentId: string): Promise<PaymentRecordDTO | null> {
    const [row] = await this.db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);

    if (!row) {
      return null;
    }

    const refs = await this.db
      .select()
      .from(paymentRefunds)
      .where(eq(paymentRefunds.paymentId, paymentId));

    return {
      id: row.id,
      paymentCollectionId: row.paymentCollectionId,
      providerId: row.providerId,
      externalTransactionId: row.externalTransactionId,
      currencyCode: row.currencyCode,
      amount: row.amount,
      capturedAmount: row.capturedAmount,
      refundedAmount: row.refundedAmount,
      status: row.status,
      refunds: refs.map((r) => ({
        id: r.id,
        paymentId: r.paymentId,
        amount: r.amount,
        reason: r.reason ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async findPaymentByExternalTransactionId(
    externalTransactionId: string,
  ): Promise<PaymentRecordDTO | null> {
    const [row] = await this.db
      .select()
      .from(payments)
      .where(eq(payments.externalTransactionId, externalTransactionId))
      .limit(1);

    if (!row) {
      return null;
    }

    const refs = await this.db
      .select()
      .from(paymentRefunds)
      .where(eq(paymentRefunds.paymentId, row.id));

    return {
      id: row.id,
      paymentCollectionId: row.paymentCollectionId,
      providerId: row.providerId,
      externalTransactionId: row.externalTransactionId,
      currencyCode: row.currencyCode,
      amount: row.amount,
      capturedAmount: row.capturedAmount,
      refundedAmount: row.refundedAmount,
      status: row.status,
      refunds: refs.map((r) => ({
        id: r.id,
        paymentId: r.paymentId,
        amount: r.amount,
        reason: r.reason ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async recordCapture(paymentId: string, amount: number): Promise<PaymentCollectionDTO | null> {
    const collectionId = await this.db.transaction(async (tx) => {
      const [p] = await tx
        .select()
        .from(payments)
        .where(eq(payments.id, paymentId))
        .for("update")
        .limit(1);

      if (!p) {
        return null;
      }

      const [col] = await tx
        .select()
        .from(paymentCollections)
        .where(eq(paymentCollections.id, p.paymentCollectionId))
        .for("update")
        .limit(1);

      if (!col) {
        return null;
      }

      if (p.status === "canceled" || p.status === "error" || p.status === "refunded") {
        throw new Error(`Cannot capture payment "${paymentId}" with status "${p.status}"`);
      }

      const nextCap = p.capturedAmount + amount;

      if (amount <= 0 || nextCap > p.amount) {
        throw new Error(
          `Capture amount (${amount}) exceeds remaining authorized amount (${p.amount - p.capturedAmount})`,
        );
      }

      await tx
        .update(payments)
        .set({
          capturedAmount: nextCap,
          status: nextCap >= p.amount ? "captured" : "partially_captured",
          updatedAt: new Date(),
        })
        .where(eq(payments.id, p.id));

      const colCap = col.capturedAmount + amount;
      const status = computeCollectionStatus({
        amount: col.amount,
        authorizedAmount: col.authorizedAmount,
        capturedAmount: colCap,
        refundedAmount: col.refundedAmount,
      });
      await tx
        .update(paymentCollections)
        .set({ capturedAmount: colCap, status, updatedAt: new Date() })
        .where(eq(paymentCollections.id, col.id));

      return col.id;
    });

    if (!collectionId) {
      return null;
    }

    const [hydrated] = await this.findCollectionsByIds([collectionId]);

    return hydrated ?? null;
  }

  async revertCapture(paymentId: string, amount: number): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [p] = await tx
        .select()
        .from(payments)
        .where(eq(payments.id, paymentId))
        .for("update")
        .limit(1);

      if (!p) {
        return;
      }

      const [col] = await tx
        .select()
        .from(paymentCollections)
        .where(eq(paymentCollections.id, p.paymentCollectionId))
        .for("update")
        .limit(1);

      if (!col) {
        return;
      }

      const nextCap = Math.max(0, p.capturedAmount - amount);
      let nextStatus: string;

      if (nextCap === 0) {
        nextStatus = "authorized";
      } else if (nextCap >= p.amount) {
        nextStatus = "captured";
      } else {
        nextStatus = "partially_captured";
      }

      await tx
        .update(payments)
        .set({ capturedAmount: nextCap, status: nextStatus, updatedAt: new Date() })
        .where(eq(payments.id, p.id));

      const colCap = Math.max(0, col.capturedAmount - amount);
      const status = computeCollectionStatus({
        amount: col.amount,
        authorizedAmount: col.authorizedAmount,
        capturedAmount: colCap,
        refundedAmount: col.refundedAmount,
      });
      await tx
        .update(paymentCollections)
        .set({ capturedAmount: colCap, status, updatedAt: new Date() })
        .where(eq(paymentCollections.id, col.id));
    });
  }

  async recordRefund(
    paymentId: string,
    amount: number,
    reason?: string,
  ): Promise<{ collection: PaymentCollectionDTO; refund: PaymentRefundDTO } | null> {
    const result = await this.db.transaction(async (tx) => {
      const [p] = await tx
        .select()
        .from(payments)
        .where(eq(payments.id, paymentId))
        .for("update")
        .limit(1);

      if (!p) {
        return null;
      }

      const [col] = await tx
        .select()
        .from(paymentCollections)
        .where(eq(paymentCollections.id, p.paymentCollectionId))
        .for("update")
        .limit(1);

      if (!col) {
        return null;
      }

      const nextRef = p.refundedAmount + amount;

      if (amount <= 0 || nextRef > p.capturedAmount) {
        throw new Error(
          `Refund amount (${amount}) exceeds remaining refundable amount (${p.capturedAmount - p.refundedAmount})`,
        );
      }

      await tx
        .update(payments)
        .set({
          refundedAmount: nextRef,
          status: nextRef >= p.capturedAmount ? "refunded" : "partially_refunded",
          updatedAt: new Date(),
        })
        .where(eq(payments.id, p.id));

      const [refRow] = await tx
        .insert(paymentRefunds)
        .values({
          id: generateEntityId("ref"),
          paymentId,
          amount,
          reason: reason ?? null,
        })
        .returning();

      const colRef = col.refundedAmount + amount;
      const status = computeCollectionStatus({
        amount: col.amount,
        authorizedAmount: col.authorizedAmount,
        capturedAmount: col.capturedAmount,
        refundedAmount: colRef,
      });
      await tx
        .update(paymentCollections)
        .set({ refundedAmount: colRef, status, updatedAt: new Date() })
        .where(eq(paymentCollections.id, col.id));

      return { collectionId: col.id, refRow: refRow! };
    });

    if (!result) {
      return null;
    }

    const [hydrated] = await this.findCollectionsByIds([result.collectionId]);

    if (!hydrated) {
      return null;
    }

    return {
      collection: hydrated,
      refund: {
        id: result.refRow.id,
        paymentId: result.refRow.paymentId,
        amount: result.refRow.amount,
        reason: result.refRow.reason ?? null,
        createdAt: result.refRow.createdAt.toISOString(),
      },
    };
  }

  async revertRefund(paymentId: string, refundId: string, amount: number): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [p] = await tx
        .select()
        .from(payments)
        .where(eq(payments.id, paymentId))
        .for("update")
        .limit(1);

      if (!p) {
        return;
      }

      const [col] = await tx
        .select()
        .from(paymentCollections)
        .where(eq(paymentCollections.id, p.paymentCollectionId))
        .for("update")
        .limit(1);

      if (!col) {
        return;
      }

      await tx
        .delete(paymentRefunds)
        .where(and(eq(paymentRefunds.id, refundId), eq(paymentRefunds.paymentId, paymentId)));

      const nextRef = Math.max(0, p.refundedAmount - amount);
      let nextStatus: string;

      if (nextRef === 0) {
        nextStatus = p.capturedAmount >= p.amount ? "captured" : "partially_captured";
      } else if (nextRef >= p.capturedAmount) {
        nextStatus = "refunded";
      } else {
        nextStatus = "partially_refunded";
      }

      await tx
        .update(payments)
        .set({ refundedAmount: nextRef, status: nextStatus, updatedAt: new Date() })
        .where(eq(payments.id, p.id));

      const colRef = Math.max(0, col.refundedAmount - amount);
      const status = computeCollectionStatus({
        amount: col.amount,
        authorizedAmount: col.authorizedAmount,
        capturedAmount: col.capturedAmount,
        refundedAmount: colRef,
      });
      await tx
        .update(paymentCollections)
        .set({ refundedAmount: colRef, status, updatedAt: new Date() })
        .where(eq(paymentCollections.id, col.id));
    });
  }

  private shouldIgnoreStatusTransition(
    currentStatus: string,
    nextStatus: "authorized" | "captured" | "canceled" | "error",
  ): boolean {
    const isSettled =
      currentStatus === "captured" ||
      currentStatus === "partially_captured" ||
      currentStatus === "refunded" ||
      currentStatus === "partially_refunded";
    const isTerminal = currentStatus === "canceled" || currentStatus === "error";

    if (nextStatus === "authorized") {
      return isTerminal || isSettled;
    }

    if (nextStatus === "canceled" || nextStatus === "error") {
      return isSettled;
    }

    return false;
  }

  async markPaymentStatus(
    paymentId: string,
    status: "authorized" | "captured" | "canceled" | "error",
  ): Promise<PaymentCollectionDTO | null> {
    const collectionId = await this.db.transaction(async (tx) => {
      const [p] = await tx
        .select()
        .from(payments)
        .where(eq(payments.id, paymentId))
        .for("update")
        .limit(1);

      if (!p) {
        return null;
      }

      const [col] = await tx
        .select()
        .from(paymentCollections)
        .where(eq(paymentCollections.id, p.paymentCollectionId))
        .for("update")
        .limit(1);

      if (!col) {
        return null;
      }

      if (this.shouldIgnoreStatusTransition(p.status, status)) {
        return col.id;
      }

      const alreadyTerminal = p.status === "canceled" || p.status === "error";

      await tx
        .update(payments)
        .set({ status, updatedAt: new Date() })
        .where(eq(payments.id, paymentId));

      if ((status === "canceled" || status === "error") && !alreadyTerminal) {
        const nextAuth = Math.max(0, col.authorizedAmount - p.amount);
        const nextStatus =
          col.capturedAmount > 0
            ? computeCollectionStatus({
                amount: col.amount,
                authorizedAmount: nextAuth,
                capturedAmount: col.capturedAmount,
                refundedAmount: col.refundedAmount,
              })
            : "canceled";
        await tx
          .update(paymentCollections)
          .set({ authorizedAmount: nextAuth, status: nextStatus, updatedAt: new Date() })
          .where(eq(paymentCollections.id, col.id));
      }

      return col.id;
    });

    if (!collectionId) {
      return null;
    }

    const [hydrated] = await this.findCollectionsByIds([collectionId]);

    return hydrated ?? null;
  }

  async markCollectionCanceled(collectionId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const now = new Date();
      await tx
        .update(payments)
        .set({ status: "canceled", updatedAt: now })
        .where(and(eq(payments.paymentCollectionId, collectionId), eq(payments.capturedAmount, 0)));

      await tx
        .update(paymentCollections)
        .set({ status: "canceled", updatedAt: now })
        .where(eq(paymentCollections.id, collectionId));
    });
  }
}
