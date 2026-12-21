import type { LinkRegistry, WorkflowExecutionRepository } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import type {
  CronSchedulerLike,
  KernelMetaDTO,
  LoadedModuleSummary,
  ModuleAdminMetadata,
  ModuleMigrationPlan,
  ProviderRegistryLike,
  RbacServiceLike,
} from "@zay/types";
import { Hono } from "hono";
import {
  applyListQuery,
  applyPagination,
  matchesDateRange,
  parseDateRangeQuery,
  parsePagination,
  ZayHttpError,
} from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { RbacService } from "#rbac/rbac-service";
import type { WorkflowEngine } from "#workflow/engine";

export interface KernelMetaRouterDeps {
  version: string;
  getQueueMode: () => string;
  workerMode: string;
  getPlugins: () => Array<{ name: string; version: string }>;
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

  router.get("/meta", requirePermission(deps.rbac, "settings:read"), (c) => {
    const params = parsePagination(c);
    const plugins = applyListQuery(deps.getPlugins(), params, {
      searchText: (plugin) => `${plugin.name} ${plugin.version}`,
      sortFields: {
        name: (plugin) => plugin.name,
        version: (plugin) => plugin.version,
      },
    });
    const links = applyListQuery(
      deps.linkRegistry.list().map((l) => ({
        name: l.name,
        tableName: l.tableName,
        left: l.left,
        right: l.right,
      })),
      params,
      {
        searchText: (link) =>
          `${link.tableName} ${link.left?.module ?? ""} ${link.left?.entity ?? ""} ${link.right?.module ?? ""} ${link.right?.entity ?? ""}`,
        sortFields: {
          tableName: (link) => link.tableName,
          name: (link) => link.name,
        },
      },
    );

    const meta: KernelMetaDTO = {
      framework: "zay",
      version: deps.version,
      persistence: "postgres",
      authEnabled: true,
      distributed: {
        queueMode: deps.getQueueMode(),
        workerMode: deps.workerMode,
      },
      plugins,
      customModules: deps.getCustomModules(),
      moduleMigrationPlans: deps.getMigrationPlans(),
      adminExtensions: deps.adminExtensions,
      providers: deps.providers.list(),
      permissions: deps.rbac.listPermissions(),
      roles: deps.rbac.listRoles(),
      links,
      cronJobs: deps.cron.list(),
    };

    return respond.ok(c, meta);
  });

  return router;
}

export function createWorkflowExecutionsAdminRouter(
  workflowRepo: WorkflowExecutionRepository,
  rbac: RbacServiceLike,
  workflows?: WorkflowEngine,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const params = parsePagination(c);
    const createdRange = parseDateRangeQuery(c, "created");

    if (workflowRepo.listPaginated) {
      const page = await workflowRepo.listPaginated({
        limit: params.limit,
        offset: params.offset,
        q: params.q,
        status: params.status,
        createdAfter: createdRange.after,
        createdBefore: createdRange.before,
        sort: params.sort,
        direction: params.direction,
      });

      return respond.ok(c, {
        executions: page.executions,
        count: page.count,
        limit: params.limit,
        offset: params.offset,
      });
    }

    const executions = (await workflowRepo.listAll()).filter((execution) => {
      if (params.status && execution.status !== params.status) {
        return false;
      }
      if (!matchesDateRange(execution.createdAt, createdRange)) {
        return false;
      }
      return true;
    });
    const page = applyPagination(
      executions,
      params,
      (execution) =>
        [
          execution.id,
          execution.workflowName,
          execution.status,
          execution.activeStep ?? "",
          execution.executedSteps.join(" "),
          execution.errorMessage ?? "",
        ].join(" "),
      {
        workflowName: (execution) => execution.workflowName,
        status: (execution) => execution.status,
        durationMs: (execution) => execution.durationMs,
        createdAt: (execution) => execution.createdAt,
        finishedAt: (execution) => execution.finishedAt,
      },
    );

    return respond.ok(c, {
      executions: page.items,
      count: page.count,
      limit: page.limit,
      offset: page.offset,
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
