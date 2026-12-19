import type { CheckoutAddressDTO, FulfillmentDTO, FulfillmentItemSnapshot } from "@zay/types";
import { and, eq, inArray, ne } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { generateEntityId } from "../id.js";
import { fulfillments } from "../schemas/fulfillment.js";

export interface CreateFulfillmentRecordInput {
  providerId: string;
  locationId?: string | null;
  externalShipmentId?: string | null;
  trackingNumber?: string | null;
  items: FulfillmentItemSnapshot[];
  shippingAddress?: CheckoutAddressDTO | null;
  metadata?: Record<string, unknown> | null;
}

export interface FulfillmentRepository {
  create(input: CreateFulfillmentRecordInput): Promise<FulfillmentDTO>;
  findById(id: string): Promise<FulfillmentDTO | null>;
  findByIds(ids: string[]): Promise<FulfillmentDTO[]>;
  updateMetadata(id: string, patch: Record<string, unknown>): Promise<FulfillmentDTO | null>;
  markShipped(id: string, trackingNumber?: string): Promise<FulfillmentDTO | null>;
  markDelivered(id: string): Promise<FulfillmentDTO | null>;
  cancel(id: string): Promise<FulfillmentDTO | null>;
}

function toDTO(row: typeof fulfillments.$inferSelect): FulfillmentDTO {
  return {
    id: row.id,
    providerId: row.providerId,
    locationId: row.locationId ?? null,
    externalShipmentId: row.externalShipmentId ?? null,
    trackingNumber: row.trackingNumber ?? null,
    status: row.status as FulfillmentDTO["status"],
    items: row.items ?? [],
    shippingAddress: row.shippingAddress ?? null,
    shippedAt: row.shippedAt ? row.shippedAt.toISOString() : null,
    deliveredAt: row.deliveredAt ? row.deliveredAt.toISOString() : null,
    canceledAt: row.canceledAt ? row.canceledAt.toISOString() : null,
    metadata: row.metadata ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PostgresFulfillmentRepository implements FulfillmentRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  async create(input: CreateFulfillmentRecordInput): Promise<FulfillmentDTO> {
    const id = generateEntityId("ful");
    const [row] = await this.db
      .insert(fulfillments)
      .values({
        id,
        providerId: input.providerId,
        locationId: input.locationId ?? null,
        externalShipmentId: input.externalShipmentId ?? null,
        trackingNumber: input.trackingNumber ?? null,
        status: "created",
        items: input.items,
        shippingAddress: input.shippingAddress ?? null,
        metadata: input.metadata ?? null,
      })
      .returning();

    return toDTO(row!);
  }

  async updateMetadata(id: string, patch: Record<string, unknown>): Promise<FulfillmentDTO | null> {
    const existing = await this.findById(id);

    if (!existing) {
      return null;
    }

    const rows = await this.db
      .update(fulfillments)
      .set({
        metadata: { ...(existing.metadata ?? {}), ...patch },
        updatedAt: new Date(),
      })
      .where(eq(fulfillments.id, id))
      .returning();

    return rows[0] ? toDTO(rows[0]) : null;
  }

  async findById(id: string): Promise<FulfillmentDTO | null> {
    const rows = await this.db.select().from(fulfillments).where(eq(fulfillments.id, id)).limit(1);
    return rows[0] ? toDTO(rows[0]) : null;
  }

  async findByIds(ids: string[]): Promise<FulfillmentDTO[]> {
    if (ids.length === 0) {
      return [];
    }

    const rows = await this.db.select().from(fulfillments).where(inArray(fulfillments.id, ids));

    return rows.map(toDTO);
  }

  async markShipped(id: string, trackingNumber?: string): Promise<FulfillmentDTO | null> {
    const now = new Date();
    const values: Partial<typeof fulfillments.$inferInsert> = {
      status: "shipped",
      shippedAt: now,
      updatedAt: now,
    };

    if (trackingNumber) {
      values.trackingNumber = trackingNumber;
    }

    const rows = await this.db
      .update(fulfillments)
      .set(values)
      .where(and(eq(fulfillments.id, id), inArray(fulfillments.status, ["created", "shipped"])))
      .returning();

    return rows[0] ? toDTO(rows[0]) : null;
  }

  async markDelivered(id: string): Promise<FulfillmentDTO | null> {
    const now = new Date();
    const rows = await this.db
      .update(fulfillments)
      .set({
        status: "delivered",
        deliveredAt: now,
        updatedAt: now,
      })
      .where(and(eq(fulfillments.id, id), inArray(fulfillments.status, ["created", "shipped"])))
      .returning();

    return rows[0] ? toDTO(rows[0]) : null;
  }

  async cancel(id: string): Promise<FulfillmentDTO | null> {
    const now = new Date();
    const rows = await this.db
      .update(fulfillments)
      .set({ status: "canceled", canceledAt: now, updatedAt: now })
      .where(
        and(
          eq(fulfillments.id, id),
          ne(fulfillments.status, "delivered"),
          ne(fulfillments.status, "canceled"),
        ),
      )
      .returning();

    return rows[0] ? toDTO(rows[0]) : null;
  }
}
