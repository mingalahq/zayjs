import { respond } from "@zay/module-sdk";
import {
  type AuditResourceType,
  type PermissionString,
  type RbacServiceLike,
  ZAY_ERROR_CODES,
} from "@zay/types";
import { Hono } from "hono";
import type { ZayHonoEnv } from "#rbac/middleware";
import type { AuditLogService } from "./audit-log-service.js";
import { listAuditLogsQuerySchema } from "./platform-schemas.js";

function requiredPermissionForResource(resourceType?: AuditResourceType): PermissionString {
  switch (resourceType) {
    case "price_list":
    case "product":
    case "promotion":
      return "products:read";
    case "order":
    case "draft_order":
      return "orders:read";
    case "inventory":
      return "inventory:read";
    default:
      return "settings:read";
  }
}

export function createAuditLogsAdminRouter(
  auditLogService: AuditLogService,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", async (c) => {
    const principal = c.get("principal");

    if (!principal) {
      return respond.error(c, {
        status: 401,
        code: ZAY_ERROR_CODES.UNAUTHORIZED,
        message: "Authentication required for admin endpoint.",
      });
    }

    const parsed = listAuditLogsQuerySchema.safeParse({
      resource_type: c.req.query("resource_type") || undefined,
      resource_id: c.req.query("resource_id") || undefined,
      actor_id: c.req.query("actor_id") || undefined,
      action: c.req.query("action") || undefined,
      q: c.req.query("q") || undefined,
      created_after: c.req.query("created_after") || undefined,
      created_before: c.req.query("created_before") || undefined,
      limit: c.req.query("limit") || undefined,
      offset: c.req.query("offset") || undefined,
    });

    if (!parsed.success) {
      return respond.error(c, {
        status: 400,
        code: ZAY_ERROR_CODES.VALIDATION_ERROR,
        message: "Invalid audit log query parameters.",
        details: { issues: parsed.error.issues },
      });
    }

    const resourcePerm = requiredPermissionForResource(parsed.data.resource_type);
    const hasAccess =
      rbac.hasPermission(principal, "settings:read") || rbac.hasPermission(principal, resourcePerm);

    if (!hasAccess) {
      return respond.error(c, {
        status: 403,
        code: ZAY_ERROR_CODES.FORBIDDEN,
        message: `Missing required permission "${resourcePerm}" or "settings:read".`,
        details: { requiredPermission: resourcePerm },
      });
    }

    const page = await auditLogService.listPaginated({
      resourceType: parsed.data.resource_type,
      resourceId: parsed.data.resource_id,
      actorId: parsed.data.actor_id,
      action: parsed.data.action,
      q: parsed.data.q,
      createdAfter: parsed.data.created_after,
      createdBefore: parsed.data.created_before,
      limit: parsed.data.limit,
      offset: parsed.data.offset,
    });

    return respond.ok(c, {
      audit_logs: page.items,
      count: page.count,
      limit: page.limit,
      offset: page.offset,
    });
  });

  return router;
}
