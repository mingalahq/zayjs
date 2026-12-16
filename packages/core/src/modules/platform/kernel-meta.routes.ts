import type { LinkRegistry, WorkflowExecutionRepository } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import type {
  CronSchedulerLike,
  LoadedModuleSummary,
  ModuleAdminMetadata,
  ModuleMigrationPlan,
  ProviderRegistryLike,
  RbacServiceLike,
} from "@zay/types";
import { Hono } from "hono";
import { ZayHttpError } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { RbacService } from "#rbac/rbac-service";
import type { WorkflowEngine } from "#workflow/engine";

export interface KernelMetaRouterDeps {
  version: string;
  getQueueMode: () => string;
  workerMode: string;
  getPlugins: () => unknown[];
  getCustomModules: () => LoadedModuleSummary[];
  getMigrationPlans: () => ModuleMigrationPlan[];
  adminExtensions: ModuleAdminMetadata[];
  providers: ProviderRegistryLike;
  rbac: RbacService;
  linkRegistry: LinkRegistry;
  cron: CronSchedulerLike;
}

export function createKernelMetaAdminRouter(deps: KernelMetaRouterDeps): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/meta", requirePermission(deps.rbac, "settings:read"), (c) =>
    respond.ok(c, {
      framework: "zay",
      version: deps.version,
      persistence: "postgres",
      authEnabled: true,
      distributed: {
        queueMode: deps.getQueueMode(),
        workerMode: deps.workerMode,
      },
      plugins: deps.getPlugins(),
      customModules: deps.getCustomModules(),
      moduleMigrationPlans: deps.getMigrationPlans(),
      adminExtensions: deps.adminExtensions,
      providers: deps.providers.list(),
      permissions: deps.rbac.listPermissions(),
      roles: deps.rbac.listRoles(),
      links: deps.linkRegistry.list().map((l) => ({
        name: l.name,
        tableName: l.tableName,
        left: l.left,
        right: l.right,
      })),
      cronJobs: deps.cron.list(),
    }),
  );

  return router;
}

export function createWorkflowExecutionsAdminRouter(
  workflowRepo: WorkflowExecutionRepository,
  rbac: RbacServiceLike,
  workflows?: WorkflowEngine,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const rawLimit = Number(c.req.query("limit") ?? "50");
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.floor(rawLimit))) : 50;
    const rawOffset = Number(c.req.query("offset") ?? "0");
    const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

    const [executions, total] = await Promise.all([
      workflowRepo.list(limit, offset),
      workflowRepo.count ? workflowRepo.count() : Promise.resolve(null),
    ]);

    return respond.ok(c, {
      executions,
      count: total ?? executions.length,
      limit,
      offset,
    });
  });

  router.get("/:id", requirePermission(rbac, "settings:read"), async (c) => {
    const execution = await workflowRepo.findById(c.req.param("id"));

    if (!execution) {
      throw new ZayHttpError(404, "NOT_FOUND", "Workflow execution not found");
    }

    return respond.ok(c, { execution });
  });

  if (workflows) {
    router.post("/:id/compensate", requirePermission(rbac, "settings:manage"), async (c) => {
      const execution = await workflows.compensateExecution(c.req.param("id"));

      if (!execution) {
        throw new ZayHttpError(404, "NOT_FOUND", "Workflow execution not found");
      }

      return respond.ok(c, { execution });
    });
  }

  return router;
}
