import type { OrderLifecycleRepository } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import {
  createRefundReasonSchema,
  createReturnReasonSchema,
  type RbacServiceLike,
} from "@zay/types";
import { Hono } from "hono";
import { parseJsonBody, ZayHttpError } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";

export function createReturnReasonsAdminRouter(
  repo: OrderLifecycleRepository,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const return_reasons = await repo.listReturnReasons();

    return respond.ok(c, { return_reasons, count: return_reasons.length });
  });

  router.post("/", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody(c, createReturnReasonSchema);
    const return_reason = await repo.createReturnReason(body);

    return respond.created(c, { return_reason });
  });

  router.delete("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const deleted = await repo.deleteReturnReason(id);

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Return reason not found");
    }

    return respond.ok(c, { id, deleted: true });
  });

  return router;
}

export function createRefundReasonsAdminRouter(
  repo: OrderLifecycleRepository,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const refund_reasons = await repo.listRefundReasons();

    return respond.ok(c, { refund_reasons, count: refund_reasons.length });
  });

  router.post("/", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody(c, createRefundReasonSchema);
    const refund_reason = await repo.createRefundReason(body);

    return respond.created(c, { refund_reason });
  });

  router.delete("/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const deleted = await repo.deleteRefundReason(id);

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Refund reason not found");
    }

    return respond.ok(c, { id, deleted: true });
  });

  return router;
}
