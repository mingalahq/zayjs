import { createZayKernel } from "@zay/core";
import type { ZayDbClient } from "@zay/db";
import { definePlugin, type ZayPlugin } from "@zay/types";
import {
  RESERVED_ADMIN_ROUTE_PREFIXES,
  RESERVED_PERMISSION_PREFIXES,
  RESERVED_STORE_ROUTE_PREFIXES,
} from "@zay/utils";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { derivePluginNamespace } from "../src/templates.js";
import { createMigratedPgliteClient } from "./helpers/pglite-db.js";

/**
 * Builds the same registrations a generated plugin performs (permission, capability,
 * public config, Store route, Admin route) for an arbitrary namespace.
 */
function createNamespacePlugin(packageName: string, namespace: string): ZayPlugin<Hono> {
  return definePlugin<Hono>({
    name: packageName,
    version: "0.1.0",
    capabilities: [namespace],
    permissions: [
      { key: `${namespace}:read`, description: `Read ${namespace}`, module: packageName },
    ],
    setup(ctx) {
      ctx.registerPublicConfig(namespace, { enabled: true });
      ctx.mountStoreRouter(`/${namespace}`, new Hono());
      ctx.mountAdminRouter(`/${namespace}`, new Hono());
    },
  });
}

const RESERVED_NAMES: readonly string[] = [
  ...new Set([
    ...RESERVED_PERMISSION_PREFIXES,
    ...RESERVED_ADMIN_ROUTE_PREFIXES,
    ...RESERVED_STORE_ROUTE_PREFIXES,
  ]),
];

describe("reserved core namespaces", () => {
  let dbClient: ZayDbClient<Record<string, unknown>>;

  beforeAll(async () => {
    dbClient = await createMigratedPgliteClient();
  }, 60_000);

  afterAll(async () => {
    await dbClient?.close();
  });

  it("derives a loadable namespace for every reserved name", async () => {
    const reservedNames = RESERVED_NAMES;
    const plugins = reservedNames.map((name) => {
      const packageName = `zay-plugin-${name}`;
      const namespace = derivePluginNamespace(packageName, name);

      expect(namespace).toBe(`plugin-${name}`);

      return createNamespacePlugin(packageName, namespace);
    });

    const kernel = await createZayKernel({ plugins }, { dbClient, silentNotifications: true });

    try {
      expect(kernel.plugins).toHaveLength(reservedNames.length);
    } finally {
      await kernel.shutdown();
    }
  }, 60_000);

  it("keeps the reserved list honest: the un-prefixed name is rejected by PluginLoader", async () => {
    for (const name of RESERVED_NAMES) {
      await expect(
        createZayKernel(
          { plugins: [createNamespacePlugin(`zay-plugin-${name}`, name)] },
          { dbClient, silentNotifications: true },
        ),
        `reserved name "${name}" should be rejected without the plugin- prefix`,
      ).rejects.toThrow(/is reserved|route collision/);
    }
  }, 120_000);
});
