import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  defineModule,
  deriveModuleTablePrefix,
  ModuleConfigValidationError,
  type ModuleRouteContextLike,
  type PermissionString,
  type RbacPrincipal,
  requireModulePermission,
  validateModuleConfig,
  validateModuleManifest,
} from "../src/index.js";

describe("@zay/module-sdk", () => {
  it("derives deterministic table prefixes for local and scoped package modules", () => {
    expect(deriveModuleTablePrefix("restaurant")).toBe("mod_restaurant_");
    expect(deriveModuleTablePrefix("@acme/zay-module-loyalty")).toBe(
      "mod_acme_zay_module_loyalty_",
    );
  });

  it.each([
    ["restaurant", "mod_restaurant_"],
    ["zay-module-loyalty", "mod_zay_module_loyalty_"],
    ["@acme/loyalty", "mod_acme_loyalty_"],
    ["loyalty2", "mod_loyalty2_"],
    ["foo.bar", "mod_foo_bar_"],
    ["foo--bar", "mod_foo_bar_"],
    ["custom", "mod_custom_"],
    ["~", "mod_custom_"],
  ])("keeps the published prefix for %s", (moduleName, tablePrefix) => {
    expect(deriveModuleTablePrefix(moduleName)).toBe(tablePrefix);
  });

  it("keeps colliding names on their published prefix and lets either set its own", () => {
    expect(deriveModuleTablePrefix("@acme/foo-bar")).toBe("mod_acme_foo_bar_");
    expect(deriveModuleTablePrefix("@acme-foo/bar")).toBe("mod_acme_foo_bar_");

    const mod = defineModule({
      manifest: { name: "@acme-foo/bar", version: "1.0.0", tablePrefix: "mod_acmefoo_bar_" },
    });
    expect(mod.manifest.tablePrefix).toBe("mod_acmefoo_bar_");
  });

  it("derives a valid prefix for names that start with a digit", () => {
    expect(deriveModuleTablePrefix("2fa")).toBe("mod_m2fa_");
    expect(deriveModuleTablePrefix("@2fa/login")).toBe("mod_m2fa_login_");

    const { manifest } = defineModule({ manifest: { name: "2fa", version: "1.0.0" } });
    expect(validateModuleManifest(manifest).tablePrefix).toBe("mod_m2fa_");
  });

  it("uses database.tablePrefix when the manifest has none, and validates it", () => {
    const manifest = { name: "booking", version: "1.0.0" };

    expect(
      defineModule({ manifest, database: { tablePrefix: "mod_reservations_" } }).manifest
        .tablePrefix,
    ).toBe("mod_reservations_");
    expect(() => defineModule({ manifest, database: { tablePrefix: "order_" } })).toThrow(
      /tablePrefix must match/,
    );
    expect(
      defineModule({
        manifest: { ...manifest, tablePrefix: "mod_booking_" },
        database: { tablePrefix: "mod_other_" },
      }).manifest.tablePrefix,
    ).toBe("mod_booking_");
  });

  it("validates manifest and defaults distribution to private", () => {
    const mod = defineModule({
      manifest: {
        name: "booking",
        version: "1.0.0",
        description: "Appointment booking module",
      },
    });
    expect(mod.manifest.distribution).toBe("private");
    expect(mod.manifest.tablePrefix).toBe("mod_booking_");
  });

  it("rejects invalid manifest names", () => {
    expect(() =>
      validateModuleManifest({
        name: "Invalid Module Name!",
        version: "1.0.0",
      }),
    ).toThrow();
  });

  it("validates module config against Zod schema with typed ModuleConfigValidationError", () => {
    const schema = z.object({
      maxPartySize: z.number().int().positive().default(12),
    });
    expect(validateModuleConfig(schema, {}, "restaurant")).toEqual({ maxPartySize: 12 });
    expect(() => validateModuleConfig(schema, { maxPartySize: -3 }, "restaurant")).toThrow(
      ModuleConfigValidationError,
    );

    try {
      validateModuleConfig(schema, { maxPartySize: -3 }, "restaurant");
    } catch (err) {
      expect(err).toBeInstanceOf(ModuleConfigValidationError);
      const validationErr = err as ModuleConfigValidationError;
      expect(validationErr.moduleName).toBe("restaurant");
      expect(validationErr.issues).toHaveLength(1);
      expect(validationErr.message).toMatch(/restaurant.*maxPartySize/);
    }

    const transformSchema = z.object({
      retries: z
        .union([z.number(), z.string()])
        .transform((val) => Number(val))
        .pipe(z.number().int().nonnegative()),
    });
    expect(validateModuleConfig(transformSchema, { retries: "3" }, "restaurant")).toEqual({
      retries: 3,
    });
  });

  it("enforces 401/403 and allows authorized principals via requireModulePermission", async () => {
    const createMockCtx = (principal: RbacPrincipal | null) =>
      ({
        get: (key: string) => (key === "principal" ? principal : undefined),
        json: (data: unknown, status = 200) =>
          new Response(JSON.stringify(data), {
            status,
            headers: { "content-type": "application/json" },
          }),
        body: (data: null, status = 204) => new Response(data, { status }),
      }) as unknown as ModuleRouteContextLike;

    const rbac = {
      hasPermission: (p: RbacPrincipal | null | undefined, perm: PermissionString) =>
        Boolean(p?.directPermissions?.includes(perm)),
    };
    const guard = requireModulePermission(rbac, "loyalty:write");

    let calledNext = false;
    const unauthRes = await guard(createMockCtx(null), async () => {
      calledNext = true;
    });
    expect(unauthRes?.status).toBe(401);
    expect(calledNext).toBe(false);

    const forbiddenRes = await guard(
      createMockCtx({ id: "u1", roles: ["staff"], directPermissions: ["loyalty:read"] }),
      async () => {
        calledNext = true;
      },
    );
    expect(forbiddenRes?.status).toBe(403);
    expect(calledNext).toBe(false);

    const okRes = await guard(
      createMockCtx({ id: "u1", roles: ["admin"], directPermissions: ["loyalty:write"] }),
      async () => {
        calledNext = true;
      },
    );
    expect(okRes).toBeUndefined();
    expect(calledNext).toBe(true);
  });
});
