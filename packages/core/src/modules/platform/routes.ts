import {
  apiKeySalesChannelLink,
  type LinkRegistry,
  type WorkflowExecutionRepository,
} from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import {
  type CronSchedulerLike,
  createRoleSchema,
  type LoadedModuleSummary,
  type ModuleAdminMetadata,
  type ModuleMigrationPlan,
  type PermissionString,
  type ProviderRegistryLike,
  type RbacPrincipal,
  type RbacServiceLike,
  updateRoleSchema,
} from "@zay/types";
import { Hono } from "hono";
import { z } from "zod";
import { parseJsonBody, ZayHttpError } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import type { RbacService } from "#rbac/rbac-service";
import type { WorkflowEngine } from "#workflow/engine";
import type { PlatformService } from "./service.js";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

type AllowedImageMime = "image/png" | "image/jpeg" | "image/webp" | "image/avif" | "image/gif";

const EXTENSION_TO_MIME: Record<string, AllowedImageMime> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
};

function matchesImageMagicBytes(mime: AllowedImageMime, bytes: Uint8Array): boolean {
  if (mime === "image/png") {
    return (
      bytes.length >= 4 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    );
  }

  if (mime === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }

  if (mime === "image/gif") {
    return (
      bytes.length >= 6 &&
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38 &&
      (bytes[4] === 0x37 || bytes[4] === 0x39) &&
      bytes[5] === 0x61
    );
  }

  if (mime === "image/webp") {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }

  // image/avif: ISO BMFF box header with "ftyp" at bytes 4..7
  return (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  );
}

function validateUploadedImage(filename: string, mimeType: string, bytes: Uint8Array): void {
  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new ZayHttpError(
      413,
      "PAYLOAD_TOO_LARGE",
      `Uploaded file exceeds maximum allowed size of ${MAX_UPLOAD_BYTES} bytes`,
    );
  }

  const lastDot = filename.lastIndexOf(".");
  const ext = lastDot >= 0 ? filename.slice(lastDot).toLowerCase() : "";
  const expectedMime = EXTENSION_TO_MIME[ext];

  if (!expectedMime) {
    throw new ZayHttpError(
      400,
      "INVALID_FILE_TYPE",
      "Only PNG, JPEG, WebP, AVIF, and GIF images are allowed",
    );
  }

  const normalizedMime = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";

  if (normalizedMime !== expectedMime) {
    throw new ZayHttpError(
      400,
      "INVALID_FILE_TYPE",
      "Declared MIME type does not match allowed image extension",
    );
  }

  if (!matchesImageMagicBytes(expectedMime, bytes)) {
    throw new ZayHttpError(
      400,
      "INVALID_FILE_TYPE",
      "Uploaded file bytes do not match declared image type",
    );
  }
}

const base64UploadSchema = z.object({
  filename: z.string().min(1),
  mimeType: z.string().min(1).default("application/octet-stream"),
  contentBase64: z.string().min(1),
  folder: z.string().optional(),
});

const syncApiKeyChannelsSchema = z.object({
  add: z.array(z.string().min(1)).optional().default([]),
  remove: z.array(z.string().min(1)).optional().default([]),
});

export function createStoreConfigStoreRouter(
  platformService: PlatformService,
  publicPluginConfig: Record<string, Record<string, unknown>> = {},
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", async (c) => {
    const full = await platformService.getStore();
    return respond.ok(c, {
      store: {
        id: full.id,
        name: full.name,
        defaultCurrencyCode: full.defaultCurrencyCode,
        supportedCurrencyCodes: full.supportedCurrencyCodes,
        defaultRegionId: full.defaultRegionId,
        defaultSalesChannelId: full.defaultSalesChannelId,
        pluginConfig: publicPluginConfig,
      },
    });
  });

  return router;
}

export function createStoreSettingsAdminRouter(
  platformService: PlatformService,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const store = await platformService.getStore();
    return respond.ok(c, { store });
  });

  router.patch("/", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody(c);
    const store = await platformService.updateStore(body);

    return respond.ok(c, { store });
  });

  return router;
}

export function createApiKeysAdminRouter(
  platformService: PlatformService,
  rbac: RbacServiceLike,
  linkRegistry?: LinkRegistry,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/", requirePermission(rbac, "settings:read"), async (c) => {
    const rawKeys = await platformService.listApiKeys();

    if (!linkRegistry || rawKeys.length === 0) {
      return respond.ok(c, { api_keys: rawKeys, count: rawKeys.length });
    }

    const { map } = await linkRegistry.findLinkedIds(
      "api_key",
      "sales_channel",
      rawKeys.map((k) => k.id),
    );
    const api_keys = rawKeys.map((k) => ({
      ...k,
      salesChannelIds: map.get(k.id) ?? [],
    }));

    return respond.ok(c, { api_keys, count: api_keys.length });
  });

  router.post("/", requirePermission(rbac, "settings:manage"), async (c) => {
    const body = await parseJsonBody<{ title: string; type: "publishable" | "secret" }>(c);
    const principal = c.get("principal");
    const api_key = await platformService.createApiKey(body, principal?.email ?? principal?.id);

    return respond.created(c, { api_key });
  });

  router.post("/:id/revoke", requirePermission(rbac, "settings:manage"), async (c) => {
    const api_key = await platformService.revokeApiKey(c.req.param("id"));

    if (!api_key) {
      throw new ZayHttpError(404, "NOT_FOUND", "API key not found");
    }

    return respond.ok(c, { api_key });
  });

  router.post("/:id/sales-channels", requirePermission(rbac, "settings:manage"), async (c) => {
    if (!linkRegistry) {
      throw new ZayHttpError(500, "LINK_REGISTRY_UNAVAILABLE", "Link registry not configured");
    }

    const keyId = c.req.param("id");
    const allKeys = await platformService.listApiKeys();
    const apiKey = allKeys.find((k) => k.id === keyId);

    if (!apiKey) {
      throw new ZayHttpError(404, "NOT_FOUND", "API key not found");
    }

    const body = await parseJsonBody(c, syncApiKeyChannelsSchema);

    for (const scId of body.add) {
      await linkRegistry.createLink(apiKeySalesChannelLink, keyId, scId);
    }

    for (const scId of body.remove) {
      await linkRegistry.dismissLink(apiKeySalesChannelLink, keyId, scId);
    }

    const { map } = await linkRegistry.findLinkedIds("api_key", "sales_channel", [keyId]);

    return respond.ok(c, {
      api_key: {
        ...apiKey,
        salesChannelIds: map.get(keyId) ?? [],
      },
    });
  });

  return router;
}

export function createUploadsAdminRouter(
  providers: ProviderRegistryLike,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.post("/", requirePermission(rbac, "products:write"), async (c) => {
    const storage = providers.get("storage");
    const contentType = c.req.header("content-type") ?? "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await c.req.formData();
      const file = formData.get("file");

      if (!(file instanceof File)) {
        throw new ZayHttpError(400, "VALIDATION_ERROR", 'Expected multipart field "file"');
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      const filename = file.name || "upload.bin";
      const mimeType = file.type || "application/octet-stream";

      validateUploadedImage(filename, mimeType, bytes);

      const uploaded = await storage.upload({
        filename,
        mimeType,
        content: bytes,
        folder: String(formData.get("folder") ?? "products"),
      });

      return respond.created(c, { file: uploaded });
    }

    const parsed = await parseJsonBody(c, base64UploadSchema);
    const cleanB64 = parsed.contentBase64.replace(/^data:[^;]+;base64,/, "");
    const bytes = new Uint8Array(Buffer.from(cleanB64, "base64"));

    validateUploadedImage(parsed.filename, parsed.mimeType, bytes);

    const uploaded = await storage.upload({
      filename: parsed.filename,
      mimeType: parsed.mimeType,
      content: bytes,
      folder: parsed.folder ?? "products",
    });

    return respond.created(c, { file: uploaded });
  });

  return router;
}

export function createRbacAdminRouter(rbac: RbacService): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.get("/permissions", requirePermission(rbac, "settings:read"), (c) => {
    const permissions = rbac.listPermissions();
    return respond.ok(c, { permissions, count: permissions.length });
  });

  router.get("/roles", requirePermission(rbac, "settings:read"), (c) => {
    const roles = rbac.listRoles();
    return respond.ok(c, { roles, count: roles.length });
  });

  router.post("/roles", requirePermission(rbac, "settings:manage"), async (c) => {
    const parsed = await parseJsonBody(c, createRoleSchema);
    const id =
      parsed.id ??
      parsed.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
    const role = await rbac.saveRole({
      id,
      name: parsed.name,
      description: parsed.description,
      permissions: parsed.permissions as PermissionString[],
      isSystem: false,
    });

    return respond.created(c, { role });
  });

  router.patch("/roles/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const existing = rbac.listRoles().find((r) => r.id === id);

    if (!existing) {
      throw new ZayHttpError(404, "NOT_FOUND", "Role not found");
    }

    const parsed = await parseJsonBody(c, updateRoleSchema);
    const updated = await rbac.saveRole({
      ...existing,
      name: parsed.name ?? existing.name,
      description: parsed.description ?? existing.description,
      permissions: (parsed.permissions as PermissionString[] | undefined) ?? existing.permissions,
    });

    return respond.ok(c, { role: updated });
  });

  router.delete("/roles/:id", requirePermission(rbac, "settings:manage"), async (c) => {
    const id = c.req.param("id");
    const existing = rbac.listRoles().find((r) => r.id === id);

    if (!existing) {
      throw new ZayHttpError(404, "NOT_FOUND", "Role not found");
    }

    if (existing.isSystem) {
      throw new ZayHttpError(400, "SYSTEM_ROLE", "Cannot delete built-in system role");
    }

    await rbac.removeRole(id);

    return respond.ok(c, { id, deleted: true });
  });

  router.get("/me", (c) => {
    const principal: RbacPrincipal | null = c.get("principal");

    if (!principal) {
      return respond.error(c, {
        status: 401,
        code: "UNAUTHORIZED",
        message: "Authentication required",
      });
    }

    return respond.ok(c, {
      principal,
      permissions: rbac.resolvePermissions(principal),
      roles: rbac.listRoles(),
    });
  });

  return router;
}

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
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, rawLimit)) : 50;
    const executions = await workflowRepo.list(limit);

    return respond.ok(c, { executions, count: executions.length });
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
