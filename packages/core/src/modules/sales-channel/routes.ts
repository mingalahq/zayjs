import { type LinkRegistry, productSalesChannelLink } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import type { RbacServiceLike } from "@zay/types";
import { Hono } from "hono";
import { ZodError } from "zod";
import { applyListQuery, parseJsonBody, parsePagination } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import { batchProductsSchema } from "./schemas.js";
import type { SalesChannelService } from "./service.js";

export function createSalesChannelAdminRouter(
  salesChannelService: SalesChannelService,
  linkRegistry: LinkRegistry,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "products:read"), async (c) => {
    const params = parsePagination(c);
    const sales_channels = applyListQuery(await salesChannelService.list(), params, {
      searchText: (channel) =>
        `${channel.name} ${channel.description ?? ""} ${channel.isDefault ? "default" : ""} ${channel.isDisabled ? "disabled" : "active"}`,
      sortFields: {
        name: (channel) => channel.name,
        createdAt: (channel) => channel.createdAt,
        isDefault: (channel) => channel.isDefault,
        isDisabled: (channel) => channel.isDisabled,
      },
    });
    return respond.ok(c, { sales_channels, count: sales_channels.length });
  });

  router.get("/:id", requirePermission(rbac, "products:read"), async (c) => {
    const sales_channel = await salesChannelService.retrieve(c.req.param("id"));

    if (!sales_channel) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Sales channel not found",
      });
    }

    return respond.ok(c, { sales_channel });
  });

  router.post("/", requirePermission(rbac, "products:write"), async (c) => {
    try {
      const body = await parseJsonBody<Parameters<SalesChannelService["create"]>[0]>(c);
      const sales_channel = await salesChannelService.create(body);

      return respond.created(c, { sales_channel });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.patch("/:id", requirePermission(rbac, "products:write"), async (c) => {
    try {
      const body = await parseJsonBody<Parameters<SalesChannelService["update"]>[1]>(c);
      const sales_channel = await salesChannelService.update(c.req.param("id"), body);

      if (!sales_channel) {
        return respond.error(c, {
          status: 404,
          code: "NOT_FOUND",
          message: "Sales channel not found",
        });
      }

      return respond.ok(c, { sales_channel });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.post("/:id/products", requirePermission(rbac, "products:write"), async (c) => {
    try {
      const channelId = c.req.param("id");
      const channel = await salesChannelService.retrieve(channelId);

      if (!channel) {
        return respond.error(c, {
          status: 404,
          code: "NOT_FOUND",
          message: "Sales channel not found",
        });
      }

      const body = await parseJsonBody(c, batchProductsSchema);

      for (const productId of body.add) {
        await linkRegistry.createLink(productSalesChannelLink, productId, channelId);
      }

      for (const productId of body.remove) {
        await linkRegistry.dismissLink(productSalesChannelLink, productId, channelId);
      }

      return respond.ok(c, {
        sales_channel: channel,
        added: body.add.length,
        removed: body.remove.length,
      });
    } catch (err) {
      if (err instanceof ZodError) {
        return respond.error(c, err);
      }

      throw err;
    }
  });

  router.delete("/:id", requirePermission(rbac, "products:write"), async (c) => {
    const deleted = await salesChannelService.delete(c.req.param("id"));

    if (!deleted) {
      return respond.error(c, {
        status: 404,
        code: "NOT_FOUND",
        message: "Sales channel not found",
      });
    }

    return respond.ok(c, { id: c.req.param("id"), deleted: true });
  });

  return router;
}
