import type {
  CreateCustomerAddressInput,
  CreateCustomerGroupInput,
  CreateCustomerInput,
  CustomerAddressDTO,
  CustomerDTO,
  CustomerGroupDTO,
  RemoteQueryFindAllOptions,
  UpdateCustomerAddressInput,
  UpdateCustomerInput,
} from "@zay/types";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  type SQL,
} from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { withPersistenceErrors } from "../errors.js";
import { generateEntityId } from "../id.js";
import { escapeLikePattern } from "../query-utils.js";
import {
  customerAddresses,
  customerGroupCustomers,
  customerGroups,
  customers,
} from "../schemas/customer.js";

/**
 * Customer persistence contract.
 * - `findBy*`, `update`, and `updateAddress` return `null` when the target record does not exist.
 * - `softDelete` and `deleteAddress` return `true` when a record was removed, or `false` if not found.
 */
export interface CustomerRepository {
  list(options?: RemoteQueryFindAllOptions): Promise<CustomerDTO[]>;
  listPaginated(params: {
    q?: string;
    hasAccount?: boolean;
    createdAfter?: Date;
    createdBefore?: Date;
    updatedAfter?: Date;
    updatedBefore?: Date;
    limit: number;
    offset: number;
    sort?: string;
    direction?: "asc" | "desc";
  }): Promise<{ items: CustomerDTO[]; count: number }>;
  findById(id: string): Promise<CustomerDTO | null>;
  findByIds(ids: string[]): Promise<CustomerDTO[]>;
  findByAuthUserId(authUserId: string): Promise<CustomerDTO | null>;
  findByEmail(email: string): Promise<CustomerDTO | null>;
  create(input: CreateCustomerInput): Promise<CustomerDTO>;
  update(id: string, input: UpdateCustomerInput): Promise<CustomerDTO | null>;
  softDelete(id: string): Promise<boolean>;
  addAddress(customerId: string, input: CreateCustomerAddressInput): Promise<CustomerAddressDTO>;
  updateAddress(
    customerId: string,
    addressId: string,
    input: UpdateCustomerAddressInput,
  ): Promise<CustomerAddressDTO | null>;
  deleteAddress(customerId: string, addressId: string): Promise<boolean>;
  listGroups(): Promise<CustomerGroupDTO[]>;
  createGroup(input: CreateCustomerGroupInput): Promise<CustomerGroupDTO>;
  addCustomerToGroup(customerId: string, groupId: string): Promise<void>;
}

export class PostgresCustomerRepository implements CustomerRepository {
  constructor(private readonly db: NodePgDatabase<Record<string, unknown>>) {}

  private toAddressDTO(row: typeof customerAddresses.$inferSelect): CustomerAddressDTO {
    return {
      id: row.id,
      customerId: row.customerId,
      addressName: row.addressName ?? null,
      isDefaultShipping: row.isDefaultShipping,
      isDefaultBilling: row.isDefaultBilling,
      firstName: row.firstName ?? null,
      lastName: row.lastName ?? null,
      company: row.company ?? null,
      address1: row.address1,
      address2: row.address2 ?? null,
      city: row.city,
      countryCode: row.countryCode,
      province: row.province ?? null,
      postalCode: row.postalCode ?? null,
      phone: row.phone ?? null,
      metadata: row.metadata ?? null,
    };
  }

  private toGroupDTO(row: typeof customerGroups.$inferSelect): CustomerGroupDTO {
    return {
      id: row.id,
      name: row.name,
      metadata: row.metadata ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async hydrate(rows: Array<typeof customers.$inferSelect>): Promise<CustomerDTO[]> {
    if (rows.length === 0) {
      return [];
    }

    const ids = rows.map((r) => r.id);

    const [addrRows, linkRows] = await Promise.all([
      this.db
        .select()
        .from(customerAddresses)
        .where(
          and(inArray(customerAddresses.customerId, ids), isNull(customerAddresses.deletedAt)),
        ),
      this.db
        .select()
        .from(customerGroupCustomers)
        .where(inArray(customerGroupCustomers.customerId, ids)),
    ]);

    const groupIds = Array.from(new Set(linkRows.map((l) => l.customerGroupId)));
    const groupRows =
      groupIds.length > 0
        ? await this.db
            .select()
            .from(customerGroups)
            .where(and(inArray(customerGroups.id, groupIds), isNull(customerGroups.deletedAt)))
        : [];
    const groupById = new Map(groupRows.map((g) => [g.id, this.toGroupDTO(g)]));

    const addrByCus = new Map<string, CustomerAddressDTO[]>();

    for (const a of addrRows) {
      const list = addrByCus.get(a.customerId) ?? [];
      list.push(this.toAddressDTO(a));
      addrByCus.set(a.customerId, list);
    }

    const groupsByCus = new Map<string, CustomerGroupDTO[]>();

    for (const l of linkRows) {
      const grp = groupById.get(l.customerGroupId);

      if (!grp) {
        continue;
      }

      const list = groupsByCus.get(l.customerId) ?? [];
      list.push(grp);
      groupsByCus.set(l.customerId, list);
    }

    return rows.map((c) => ({
      id: c.id,
      email: c.email,
      firstName: c.firstName ?? null,
      lastName: c.lastName ?? null,
      phone: c.phone ?? null,
      companyName: c.companyName ?? null,
      hasAccount: c.hasAccount,
      authUserId: c.authUserId ?? null,
      addresses: addrByCus.get(c.id) ?? [],
      groups: groupsByCus.get(c.id) ?? [],
      metadata: c.metadata ?? null,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    }));
  }

  async list(options: RemoteQueryFindAllOptions = {}): Promise<CustomerDTO[]> {
    const query = this.db.select().from(customers).where(isNull(customers.deletedAt)).$dynamic();
    const rows = await (options.limit === undefined ? query : query.limit(options.limit));
    return this.hydrate(rows);
  }

  async listPaginated(params: {
    q?: string;
    hasAccount?: boolean;
    createdAfter?: Date;
    createdBefore?: Date;
    updatedAfter?: Date;
    updatedBefore?: Date;
    limit: number;
    offset: number;
    sort?: string;
    direction?: "asc" | "desc";
  }): Promise<{ items: CustomerDTO[]; count: number }> {
    const conditions: SQL[] = [isNull(customers.deletedAt)];

    if (params.hasAccount === true) {
      conditions.push(isNotNull(customers.authUserId));
    } else if (params.hasAccount === false) {
      conditions.push(isNull(customers.authUserId));
    }

    if (params.createdAfter) {
      conditions.push(gte(customers.createdAt, params.createdAfter));
    }

    if (params.createdBefore) {
      conditions.push(lte(customers.createdAt, params.createdBefore));
    }

    if (params.updatedAfter) {
      conditions.push(gte(customers.updatedAt, params.updatedAfter));
    }

    if (params.updatedBefore) {
      conditions.push(lte(customers.updatedAt, params.updatedBefore));
    }

    const trimmedQuery = params.q?.trim();

    if (trimmedQuery) {
      const pattern = `%${escapeLikePattern(trimmedQuery)}%`;
      const searchCond = or(
        ilike(customers.email, pattern),
        ilike(customers.firstName, pattern),
        ilike(customers.lastName, pattern),
      );

      if (searchCond) {
        conditions.push(searchCond);
      }
    }

    const whereClause = and(...conditions);

    const [totalRows, pageRows] = await Promise.all([
      this.db.select({ value: count() }).from(customers).where(whereClause),
      this.db
        .select()
        .from(customers)
        .where(whereClause)
        .orderBy(
          ...(() => {
            const direction = params.direction === "asc" ? asc : desc;
            if (params.sort === "email") {
              return [direction(customers.email), asc(customers.id)];
            }
            if (params.sort === "account") {
              return [direction(customers.authUserId), asc(customers.id)];
            }
            if (params.sort === "created") {
              return [direction(customers.createdAt), asc(customers.id)];
            }
            return [desc(customers.createdAt), asc(customers.id)];
          })(),
        )
        .limit(params.limit)
        .offset(params.offset),
    ]);

    return {
      items: await this.hydrate(pageRows),
      count: Number(totalRows[0]?.value ?? 0),
    };
  }

  async findById(id: string): Promise<CustomerDTO | null> {
    const rows = await this.db
      .select()
      .from(customers)
      .where(and(eq(customers.id, id), isNull(customers.deletedAt)))
      .limit(1);
    const hydrated = await this.hydrate(rows);

    return hydrated[0] ?? null;
  }

  async findByIds(ids: string[]): Promise<CustomerDTO[]> {
    if (ids.length === 0) {
      return [];
    }

    const rows = await this.db
      .select()
      .from(customers)
      .where(and(inArray(customers.id, ids), isNull(customers.deletedAt)));

    return this.hydrate(rows);
  }

  async findByAuthUserId(authUserId: string): Promise<CustomerDTO | null> {
    const rows = await this.db
      .select()
      .from(customers)
      .where(and(eq(customers.authUserId, authUserId), isNull(customers.deletedAt)))
      .limit(1);
    const hydrated = await this.hydrate(rows);

    return hydrated[0] ?? null;
  }

  async findByEmail(email: string): Promise<CustomerDTO | null> {
    const rows = await this.db
      .select()
      .from(customers)
      .where(and(eq(customers.email, email.toLowerCase()), isNull(customers.deletedAt)))
      .limit(1);
    const hydrated = await this.hydrate(rows);

    return hydrated[0] ?? null;
  }

  async create(input: CreateCustomerInput): Promise<CustomerDTO> {
    const id = generateEntityId("cus");
    const [inserted] = await this.db
      .insert(customers)
      .values({
        id,
        email: input.email.toLowerCase(),
        firstName: input.firstName ?? null,
        lastName: input.lastName ?? null,
        phone: input.phone ?? null,
        companyName: input.companyName ?? null,
        hasAccount: input.hasAccount ?? false,
        authUserId: input.authUserId ?? null,
        metadata: input.metadata ?? null,
      })
      .returning();
    const hydrated = await this.hydrate(inserted ? [inserted] : []);

    return hydrated[0]!;
  }

  async update(id: string, input: UpdateCustomerInput): Promise<CustomerDTO | null> {
    const values: Partial<typeof customers.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (input.email !== undefined) {
      values.email = input.email.toLowerCase();
    }

    if (input.firstName !== undefined) {
      values.firstName = input.firstName;
    }

    if (input.lastName !== undefined) {
      values.lastName = input.lastName;
    }

    if (input.phone !== undefined) {
      values.phone = input.phone;
    }

    if (input.companyName !== undefined) {
      values.companyName = input.companyName;
    }

    if (input.hasAccount !== undefined) {
      values.hasAccount = input.hasAccount;
    }

    if (input.authUserId !== undefined) {
      values.authUserId = input.authUserId;
    }

    if (input.metadata !== undefined) {
      values.metadata = input.metadata;
    }

    const rows = await this.db
      .update(customers)
      .set(values)
      .where(and(eq(customers.id, id), isNull(customers.deletedAt)))
      .returning();
    const hydrated = await this.hydrate(rows);

    return hydrated[0] ?? null;
  }

  async softDelete(id: string): Promise<boolean> {
    const rows = await this.db
      .update(customers)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(customers.id, id), isNull(customers.deletedAt)))
      .returning({ id: customers.id });

    return rows.length > 0;
  }

  async addAddress(
    customerId: string,
    input: CreateCustomerAddressInput,
  ): Promise<CustomerAddressDTO> {
    return this.db.transaction(async (tx) => {
      if (input.isDefaultShipping) {
        await tx
          .update(customerAddresses)
          .set({ isDefaultShipping: false })
          .where(eq(customerAddresses.customerId, customerId));
      }

      if (input.isDefaultBilling) {
        await tx
          .update(customerAddresses)
          .set({ isDefaultBilling: false })
          .where(eq(customerAddresses.customerId, customerId));
      }

      const [inserted] = await tx
        .insert(customerAddresses)
        .values({
          id: generateEntityId("cuaddr"),
          customerId,
          addressName: input.addressName ?? null,
          isDefaultShipping: input.isDefaultShipping ?? false,
          isDefaultBilling: input.isDefaultBilling ?? false,
          firstName: input.firstName ?? null,
          lastName: input.lastName ?? null,
          company: input.company ?? null,
          address1: input.address1,
          address2: input.address2 ?? null,
          city: input.city,
          countryCode: input.countryCode.toLowerCase(),
          province: input.province ?? null,
          postalCode: input.postalCode ?? null,
          phone: input.phone ?? null,
          metadata: input.metadata ?? null,
        })
        .returning();

      return this.toAddressDTO(inserted!);
    });
  }

  async updateAddress(
    customerId: string,
    addressId: string,
    input: UpdateCustomerAddressInput,
  ): Promise<CustomerAddressDTO | null> {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: customerAddresses.id })
        .from(customerAddresses)
        .where(
          and(
            eq(customerAddresses.id, addressId),
            eq(customerAddresses.customerId, customerId),
            isNull(customerAddresses.deletedAt),
          ),
        )
        .for("update")
        .limit(1);

      if (!existing) {
        return null;
      }

      if (input.isDefaultShipping) {
        await tx
          .update(customerAddresses)
          .set({ isDefaultShipping: false })
          .where(eq(customerAddresses.customerId, customerId));
      }

      if (input.isDefaultBilling) {
        await tx
          .update(customerAddresses)
          .set({ isDefaultBilling: false })
          .where(eq(customerAddresses.customerId, customerId));
      }

      const values: Record<string, unknown> = { updatedAt: new Date() };

      if (input.addressName !== undefined) {
        values.addressName = input.addressName;
      }

      if (input.isDefaultShipping !== undefined) {
        values.isDefaultShipping = input.isDefaultShipping;
      }

      if (input.isDefaultBilling !== undefined) {
        values.isDefaultBilling = input.isDefaultBilling;
      }

      if (input.firstName !== undefined) {
        values.firstName = input.firstName;
      }

      if (input.lastName !== undefined) {
        values.lastName = input.lastName;
      }

      if (input.company !== undefined) {
        values.company = input.company;
      }

      if (input.address1 !== undefined) {
        values.address1 = input.address1;
      }

      if (input.address2 !== undefined) {
        values.address2 = input.address2;
      }

      if (input.city !== undefined) {
        values.city = input.city;
      }

      if (input.countryCode !== undefined) {
        values.countryCode = input.countryCode.toLowerCase();
      }

      if (input.province !== undefined) {
        values.province = input.province;
      }

      if (input.postalCode !== undefined) {
        values.postalCode = input.postalCode;
      }

      if (input.phone !== undefined) {
        values.phone = input.phone;
      }

      if (input.metadata !== undefined) {
        values.metadata = input.metadata;
      }

      const [updated] = await tx
        .update(customerAddresses)
        .set(values)
        .where(
          and(
            eq(customerAddresses.id, addressId),
            eq(customerAddresses.customerId, customerId),
            isNull(customerAddresses.deletedAt),
          ),
        )
        .returning();

      return updated ? this.toAddressDTO(updated) : null;
    });
  }

  async deleteAddress(customerId: string, addressId: string): Promise<boolean> {
    const rows = await this.db
      .update(customerAddresses)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(customerAddresses.id, addressId),
          eq(customerAddresses.customerId, customerId),
          isNull(customerAddresses.deletedAt),
        ),
      )
      .returning({ id: customerAddresses.id });

    return rows.length > 0;
  }

  async listGroups(): Promise<CustomerGroupDTO[]> {
    const rows = await this.db
      .select()
      .from(customerGroups)
      .where(isNull(customerGroups.deletedAt));

    return rows.map((g) => this.toGroupDTO(g));
  }

  async createGroup(input: CreateCustomerGroupInput): Promise<CustomerGroupDTO> {
    const [inserted] = await withPersistenceErrors(() =>
      this.db
        .insert(customerGroups)
        .values({
          id: generateEntityId("cusgroup"),
          name: input.name,
          metadata: input.metadata ?? null,
        })
        .returning(),
    );

    return this.toGroupDTO(inserted!);
  }

  async addCustomerToGroup(customerId: string, groupId: string): Promise<void> {
    await this.db
      .insert(customerGroupCustomers)
      .values({ customerId, customerGroupId: groupId })
      .onConflictDoNothing();
  }
}
