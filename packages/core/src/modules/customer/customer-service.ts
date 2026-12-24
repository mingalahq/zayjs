import type { CustomerRepository } from "@zay/db/internal";
import {
  type CreateCustomerAddressInput,
  type CreateCustomerGroupInput,
  type CreateCustomerInput,
  type CustomerAddressDTO,
  type CustomerDTO,
  type CustomerGroupDTO,
  createCustomerAddressSchema,
  createCustomerGroupSchema,
  createCustomerSchema,
  type EventBusLike,
  type RemoteQueryFindAllOptions,
  type UpdateCustomerAddressInput,
  type UpdateCustomerInput,
  updateCustomerAddressSchema,
  updateCustomerSchema,
  ZAY_ERROR_CODES,
} from "@zay/types";
import { ZayHttpError } from "#http/utils";

export class CustomerService {
  constructor(
    private readonly repo: CustomerRepository,
    private readonly events?: EventBusLike,
  ) {}

  list(options?: RemoteQueryFindAllOptions): Promise<CustomerDTO[]> {
    return this.repo.list(options);
  }

  listPaginated(params: Parameters<CustomerRepository["listPaginated"]>[0]): Promise<{
    items: CustomerDTO[];
    count: number;
  }> {
    return this.repo.listPaginated(params);
  }

  retrieve(id: string): Promise<CustomerDTO | null> {
    return this.repo.findById(id);
  }

  findByIds(ids: string[]): Promise<CustomerDTO[]> {
    return this.repo.findByIds(ids);
  }

  findByAuthUserId(authUserId: string): Promise<CustomerDTO | null> {
    return this.repo.findByAuthUserId(authUserId);
  }

  findByEmail(email: string): Promise<CustomerDTO | null> {
    return this.repo.findByEmail(email);
  }

  async ensureCustomerForAuthUser(authUser: {
    id: string;
    email: string;
    name?: string;
    emailVerified?: boolean;
  }): Promise<CustomerDTO> {
    const existingByAuth = await this.repo.findByAuthUserId(authUser.id);

    if (existingByAuth) {
      return existingByAuth;
    }

    const existingByEmail = await this.repo.findByEmail(authUser.email);

    if (existingByEmail) {
      // Only link an unowned guest customer record when the email is verified
      if (authUser.emailVerified !== false && !existingByEmail.authUserId) {
        return (
          (await this.repo.update(existingByEmail.id, {
            authUserId: authUser.id,
            hasAccount: true,
          })) ?? existingByEmail
        );
      }

      throw new ZayHttpError(
        409,
        ZAY_ERROR_CODES.CONFLICT,
        "A customer profile with this email already exists. Verify your email or sign in with the linked account.",
      );
    }

    const parts = (authUser.name ?? "").trim().split(/\s+/);

    return this.create({
      email: authUser.email,
      firstName: parts[0] || null,
      lastName: parts.slice(1).join(" ") || null,
      hasAccount: true,
      authUserId: authUser.id,
    });
  }

  async create(rawInput: CreateCustomerInput): Promise<CustomerDTO> {
    const parsed = createCustomerSchema.parse(rawInput);
    const customer = await this.repo.create(parsed);
    await this.events?.emit("customer.created", {
      customerId: customer.id,
      email: customer.email,
    });

    return customer;
  }

  async update(id: string, rawInput: UpdateCustomerInput): Promise<CustomerDTO | null> {
    const parsed = updateCustomerSchema.parse(rawInput);
    return this.repo.update(id, parsed);
  }

  delete(id: string): Promise<boolean> {
    return this.repo.softDelete(id);
  }

  addAddress(
    customerId: string,
    rawInput: CreateCustomerAddressInput,
  ): Promise<CustomerAddressDTO> {
    const parsed = createCustomerAddressSchema.parse(rawInput);
    return this.repo.addAddress(customerId, parsed);
  }

  updateAddress(
    customerId: string,
    addressId: string,
    rawInput: UpdateCustomerAddressInput,
  ): Promise<CustomerAddressDTO | null> {
    const parsed = updateCustomerAddressSchema.parse(rawInput);
    return this.repo.updateAddress(customerId, addressId, parsed);
  }

  deleteAddress(customerId: string, addressId: string): Promise<boolean> {
    return this.repo.deleteAddress(customerId, addressId);
  }

  listGroups(): Promise<CustomerGroupDTO[]> {
    return this.repo.listGroups();
  }

  createGroup(rawInput: CreateCustomerGroupInput): Promise<CustomerGroupDTO> {
    const parsed = createCustomerGroupSchema.parse(rawInput);
    return this.repo.createGroup(parsed);
  }

  addCustomerToGroup(customerId: string, groupId: string): Promise<void> {
    return this.repo.addCustomerToGroup(customerId, groupId);
  }
}
