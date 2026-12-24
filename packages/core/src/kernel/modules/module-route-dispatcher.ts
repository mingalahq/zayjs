import { respond } from "@zay/module-sdk";
import { ZAY_ERROR_CODES } from "@zay/types";
import { Hono } from "hono";
import { handleKernelError } from "#http/utils";
import type { ZayHonoEnv, ZayHonoVariables } from "#rbac/middleware";

export class ModuleRouteDispatcher {
  private readonly storeRouters = new Map<string, Hono<ZayHonoEnv>>();
  private readonly adminRouters = new Map<string, Hono<ZayHonoEnv>>();
  private readonly forwardedVars = new WeakMap<Request, Partial<ZayHonoVariables>>();
  private attached = false;

  constructor(
    private readonly storeApp: Hono<ZayHonoEnv>,
    private readonly adminApp: Hono<ZayHonoEnv>,
  ) {}

  attach(): void {
    if (this.attached) {
      return;
    }

    this.attached = true;
    this.attachToApp(this.storeApp, this.storeRouters, "/store");
    this.attachToApp(this.adminApp, this.adminRouters, "/admin");
  }

  hasRoute(scope: "store" | "admin", normalizedPath: string): boolean {
    return this.getMap(scope).has(normalizedPath);
  }

  mountRoute(scope: "store" | "admin", normalizedPath: string, router: Hono<ZayHonoEnv>): void {
    this.getMap(scope).set(normalizedPath, this.wrapSubRouter(router));
  }

  unmountRoute(scope: "store" | "admin", normalizedPath: string): void {
    this.getMap(scope).delete(normalizedPath);
  }

  private getMap(scope: "store" | "admin"): Map<string, Hono<ZayHonoEnv>> {
    return scope === "store" ? this.storeRouters : this.adminRouters;
  }

  private wrapSubRouter(router: Hono<ZayHonoEnv>): Hono<ZayHonoEnv> {
    const bridge = new Hono<ZayHonoEnv>();

    bridge.onError(handleKernelError);
    bridge.use("*", async (subC, subNext) => {
      const vars = this.forwardedVars.get(subC.req.raw);

      if (vars) {
        if (vars.principal !== undefined) {
          subC.set("principal", vars.principal);
        }

        if (vars.authUser !== undefined) {
          subC.set("authUser", vars.authUser);
        }

        if (vars.apiKey !== undefined) {
          subC.set("apiKey", vars.apiKey);
        }

        if (vars.requestId !== undefined) {
          subC.set("requestId", vars.requestId);
        }

        if (vars.scopedSalesChannelIds !== undefined) {
          subC.set("scopedSalesChannelIds", vars.scopedSalesChannelIds);
        }
      }

      await subNext();
    });
    bridge.route("/", router);

    return bridge;
  }

  private attachToApp(
    app: Hono<ZayHonoEnv>,
    routerMap: Map<string, Hono<ZayHonoEnv>>,
    mountPrefix: string,
  ): void {
    app.all("*", async (c, next) => {
      const rawPath = c.req.path;
      const reqPath =
        rawPath === mountPrefix || rawPath.startsWith(`${mountPrefix}/`)
          ? rawPath.slice(mountPrefix.length) || "/"
          : rawPath;

      // Match longest basePath first so nested routes (e.g. /loyalty/rewards) are never shadowed by /loyalty
      const sortedEntries = Array.from(routerMap.entries()).sort(([a], [b]) => b.length - a.length);

      for (const [basePath, bridge] of sortedEntries) {
        if (reqPath === basePath || reqPath.startsWith(`${basePath}/`)) {
          if (mountPrefix === "/admin" && !c.get("principal")) {
            return respond.error(c, {
              status: 401,
              code: ZAY_ERROR_CODES.UNAUTHORIZED,
              message: "Authentication required for admin extension routes.",
            });
          }

          const subPath = reqPath.slice(basePath.length) || "/";
          const url = new URL(c.req.url);

          url.pathname = subPath;

          const subReq = new Request(url.toString(), c.req.raw);

          this.forwardedVars.set(subReq, {
            principal: c.get("principal"),
            authUser: c.get("authUser"),
            apiKey: c.get("apiKey"),
            requestId: c.get("requestId"),
            scopedSalesChannelIds: c.get("scopedSalesChannelIds"),
          });

          return bridge.fetch(subReq, c.env);
        }
      }

      return next();
    });
  }
}
