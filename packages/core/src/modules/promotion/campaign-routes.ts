import type { CampaignRepository } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import { createCampaignSchema, createPromotionRuleSchema, type RbacServiceLike } from "@zay/types";
import { Hono } from "hono";
import { parseJsonBody, ZayHttpError } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";

export function createCampaignsAdminRouter(
  repo: CampaignRepository,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "products:read"), async (c) => {
    const campaigns = await repo.listCampaigns();
    return respond.ok(c, { campaigns, count: campaigns.length });
  });

  router.post("/", requirePermission(rbac, "products:write"), async (c) => {
    const body = await parseJsonBody(c, createCampaignSchema);
    const campaign = await repo.createCampaign(body);

    return respond.created(c, { campaign });
  });

  router.delete("/:id", requirePermission(rbac, "products:write"), async (c) => {
    const id = c.req.param("id");
    const deleted = await repo.deleteCampaign(id);

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Campaign not found");
    }

    return respond.ok(c, { id, deleted: true });
  });

  return router;
}

export function createPromotionRulesAdminRouter(
  repo: CampaignRepository,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/:id/rules", requirePermission(rbac, "products:read"), async (c) => {
    const rules = await repo.listRules(c.req.param("id"));
    return respond.ok(c, { rules, count: rules.length });
  });

  router.post("/:id/rules", requirePermission(rbac, "products:write"), async (c) => {
    const body = await parseJsonBody(c, createPromotionRuleSchema);
    const rule = await repo.addRule(c.req.param("id"), body);

    return respond.created(c, { rule });
  });

  router.delete("/:id/rules/:ruleId", requirePermission(rbac, "products:write"), async (c) => {
    const ruleId = c.req.param("ruleId");
    const deleted = await repo.deleteRule(ruleId);

    if (!deleted) {
      throw new ZayHttpError(404, "NOT_FOUND", "Rule not found");
    }

    return respond.ok(c, { id: ruleId, deleted: true });
  });

  return router;
}
