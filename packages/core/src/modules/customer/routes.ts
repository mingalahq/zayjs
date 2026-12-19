import { respond } from "@zay/module-sdk";
import { type RbacServiceLike, updateSelfCustomerSchema } from "@zay/types";
import { Hono } from "hono";
import { ZodError } from "zod";
import { applyListQuery, parseDateRangeQuery, parseJsonBody, parsePagination } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import { assignGroupCustomersSchema } from "./schemas.js";
import type { CustomerService } from "./service.js";

export function createCustomerAdminRouter(
  customerService: CustomerService,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "customers:read"), async (c) => {
    const pagination = parsePagination(c);
    const rawHasAccount = c.req.query("has_account")?.trim();
    let hasAccount: boolean | undefined;

    if (rawHasAccount === "true") {
      hasAccount = true;
    } else if (rawHasAccount === "false") {
      hasAccount = false;
    }

    const createdRange = parseDateRangeQuery(c, "created");
    const updatedRange = parseDateRangeQuery(c, "updated");
    const page = await customerService.listPaginated({
      q: pagination.q,
      hasAccount,
      createdAfter: createdRange.after,
      createdBefore: createdRange.before,
      updatedAfter: updatedRange.after,
      updatedBefore: updatedRange.before,
      limit: pagination.limit,
      offset: pagination.offset,
      sort: pagination.sort,
      direction: pagination.direction,
    });

    return respond.ok(c, {
      customers: page.items,
      count: page.count,
      limit: pagination.limit,
      offset: pagination.offset,
    });
  });

  router.get("/groups", requirePermission(rbac, "customers:read"), async (c) => {
    const params = parsePagination(c);
    const groups = await customerService.listGroups();
    const customer_groups = applyListQuery(groups, params, {
      searchText: (group) => group.name,
      sortFields: {
        name: (group) => group.name,
        createdAt: (group) => group.createdAt,
      },
    });

    return respond.ok(c, { customer_groups, count: customer_groups.length });
  });

  router.post("/groups", requirePermission(rbac, "customers:write"), async (c) => {
    try {
      const body = await parseJsonBody<Parameters<CustomerService["createGroup"]>[0]>(c);
      const customer_group = await customerService.createGroup(body);

      return respond.created(c, { customer_group });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.post(
    "/groups/:groupId/customers",
    requirePermission(rbac, "customers:write"),
    async (c) => {
      const groupId = c.req.param("groupId");
      const { add } = await parseJsonBody(c, assignGroupCustomersSchema);

      for (const cusId of add) {
        await customerService.addCustomerToGroup(cusId, groupId);
      }

      return respond.ok(c, { groupId, added: add.length });
    },
  );

  router.get("/:id", requirePermission(rbac, "customers:read"), async (c) => {
    const customer = await customerService.retrieve(c.req.param("id"));

    if (!customer) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Customer not found",
      });
    }

    return respond.ok(c, { customer });
  });

  router.post("/", requirePermission(rbac, "customers:write"), async (c) => {
    try {
      const body = await parseJsonBody<Parameters<CustomerService["create"]>[0]>(c);
      const customer = await customerService.create(body);

      return respond.created(c, { customer });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.patch("/:id", requirePermission(rbac, "customers:write"), async (c) => {
    try {
      const body = await parseJsonBody<Parameters<CustomerService["update"]>[1]>(c);
      const customer = await customerService.update(c.req.param("id"), body);

      if (!customer) {
        return respond.error(c, {
          status: 404,
          code: "NOT_FOUND",
          message: "Customer not found",
        });
      }

      return respond.ok(c, { customer });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.post("/:id/addresses", requirePermission(rbac, "customers:write"), async (c) => {
    try {
      const body = await parseJsonBody<Parameters<CustomerService["addAddress"]>[1]>(c);
      const address = await customerService.addAddress(c.req.param("id"), body);

      return respond.created(c, { address });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.delete("/:id", requirePermission(rbac, "customers:write"), async (c) => {
    const deleted = await customerService.delete(c.req.param("id"));

    if (!deleted) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Customer not found",
      });
    }

    return respond.ok(c, { id: c.req.param("id"), deleted: true });
  });

  return router;
}

export function createCustomerStoreRouter(customerService: CustomerService): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/me", async (c) => {
    const authUser = c.get("authUser");

    if (!authUser) {
      return respond.error(c, {
        status: 401,
        code: "UNAUTHORIZED",
        message: "Sign in required",
      });
    }

    const customer = await customerService.ensureCustomerForAuthUser(authUser);

    return respond.ok(c, { customer });
  });

  router.patch("/me", async (c) => {
    const authUser = c.get("authUser");

    if (!authUser) {
      return respond.error(c, {
        status: 401,
        code: "UNAUTHORIZED",
        message: "Sign in required",
      });
    }

    try {
      const customer = await customerService.ensureCustomerForAuthUser(authUser);
      const body = await parseJsonBody(c, updateSelfCustomerSchema);
      const updated = await customerService.update(customer.id, body);

      return respond.ok(c, { customer: updated });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.post("/me/addresses", async (c) => {
    const authUser = c.get("authUser");

    if (!authUser) {
      return respond.error(c, {
        status: 401,
        code: "UNAUTHORIZED",
        message: "Sign in required",
      });
    }

    try {
      const customer = await customerService.ensureCustomerForAuthUser(authUser);
      const body = await parseJsonBody<Parameters<CustomerService["addAddress"]>[1]>(c);
      const address = await customerService.addAddress(customer.id, body);

      return respond.created(c, { address });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.patch("/me/addresses/:addressId", async (c) => {
    const authUser = c.get("authUser");

    if (!authUser) {
      return respond.error(c, {
        status: 401,
        code: "UNAUTHORIZED",
        message: "Sign in required",
      });
    }

    try {
      const customer = await customerService.ensureCustomerForAuthUser(authUser);
      const body = await parseJsonBody<Parameters<CustomerService["updateAddress"]>[2]>(c);
      const address = await customerService.updateAddress(
        customer.id,
        c.req.param("addressId"),
        body,
      );

      if (!address) {
        return respond.error(c, {
          status: 404,
          code: "NOT_FOUND",
          message: "Address not found",
        });
      }

      return respond.ok(c, { address });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.delete("/me/addresses/:addressId", async (c) => {
    const authUser = c.get("authUser");

    if (!authUser) {
      return respond.error(c, {
        status: 401,
        code: "UNAUTHORIZED",
        message: "Sign in required",
      });
    }

    const customer = await customerService.ensureCustomerForAuthUser(authUser);
    const deleted = await customerService.deleteAddress(customer.id, c.req.param("addressId"));

    if (!deleted) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Address not found",
      });
    }

    return respond.ok(c, { id: c.req.param("addressId"), deleted: true });
  });

  return router;
}
