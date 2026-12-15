import type { ZayQueryExecutor } from "@zay/db";
import type { RbacRepository } from "@zay/db/internal";
import { respond } from "@zay/module-sdk";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { parseJsonBody, ZayHttpError } from "#http/utils";
import { logNonCriticalError } from "#kernel/logger";
import type { ZayHonoEnv } from "#rbac/middleware";
import type { RbacService } from "#rbac/rbac-service";
import type { AuthRouterDeps } from "./types.js";

const acceptInviteBodySchema = z.object({
  token: z.string().trim().min(1, "Invite token is required"),
  name: z.string().trim().min(1, "Full name is required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

const adminSetupSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  email: z.string().trim().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export async function resolveAdminRoles(
  rbacRepo: RbacRepository,
  userId: string,
  fallbackRole?: string | null,
): Promise<string[]> {
  const assigned = await rbacRepo.getUserRoleIds(userId).catch((err) => {
    logNonCriticalError("auth:rbac", err);
    return [];
  });

  if (assigned.length > 0) {
    return assigned;
  }

  if (fallbackRole && fallbackRole !== "customer") {
    return [fallbackRole];
  }

  return [];
}

function resolveRoleLabel(rbac: RbacService, roles: string[]): string {
  const primaryId = roles[0];

  if (!primaryId) {
    return "Operator";
  }

  const found = rbac.listRoles().find((r) => r.id === primaryId);

  if (found) {
    return found.name;
  }

  return primaryId
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function copyForwardHeaders(c: Parameters<MiddlewareHandler<ZayHonoEnv>>[0]): Headers {
  const forwardHeaders = new Headers({ "Content-Type": "application/json" });
  const incomingOrigin = c.req.header("origin");

  if (incomingOrigin) {
    forwardHeaders.set("origin", incomingOrigin);
  }

  const incomingUa = c.req.header("user-agent");

  if (incomingUa) {
    forwardHeaders.set("user-agent", incomingUa);
  }

  return forwardHeaders;
}

function copySetCookies(from: Headers): Headers {
  const outHeaders = new Headers({ "Content-Type": "application/json" });
  let setCookies: string[] = [];

  if (typeof from.getSetCookie === "function") {
    setCookies = from.getSetCookie();
  } else {
    const rawCookie = from.get("set-cookie");

    if (rawCookie) {
      setCookies = [rawCookie];
    }
  }

  for (const cookie of setCookies) {
    outHeaders.append("set-cookie", cookie);
  }

  return outHeaders;
}

function mapSignUpErrorStatus(status: number): 400 | 409 | 422 | 500 {
  if (status === 409) {
    return 409;
  }

  if (status === 422) {
    return 422;
  }

  if (status >= 500) {
    return 500;
  }

  return 400;
}

const ADMIN_SETUP_ADVISORY_LOCK_NS = 202607;
const ADMIN_SETUP_ADVISORY_LOCK_KEY = 1;

async function withSetupLock<T>(
  dbPool: ZayQueryExecutor | undefined,
  operation: () => Promise<T>,
): Promise<T> {
  if (!dbPool?.connect) {
    return operation();
  }

  const client = await dbPool.connect();
  let lockAcquired = false;

  try {
    const lockRes = await client.query("SELECT pg_try_advisory_lock($1, $2) AS acquired", [
      ADMIN_SETUP_ADVISORY_LOCK_NS,
      ADMIN_SETUP_ADVISORY_LOCK_KEY,
    ]);
    const firstRow = lockRes.rows[0] as { acquired?: boolean } | undefined;
    lockAcquired = Boolean(firstRow?.acquired);

    if (!lockAcquired) {
      throw new ZayHttpError(
        409,
        "SETUP_IN_PROGRESS",
        "Initial admin setup is already in progress.",
      );
    }

    return await operation();
  } finally {
    if (lockAcquired) {
      await client
        .query("SELECT pg_advisory_unlock($1, $2)", [
          ADMIN_SETUP_ADVISORY_LOCK_NS,
          ADMIN_SETUP_ADVISORY_LOCK_KEY,
        ])
        .catch((err) => {
          logNonCriticalError("auth:setup-lock", err);
        });
    }

    client.release();
  }
}

/**
 * Mounts `/auth/*` routes: staff invite inspection/acceptance, first-admin setup,
 * live RBAC session inspection (`/auth/admin/me`), and Better Auth handlers.
 */
export function createAuthRouter(deps: AuthRouterDeps): Hono<ZayHonoEnv> {
  const { adminAuth, customerAuth, usersService, rbac, rbacRepo, dbPool } = deps;
  const router = new Hono<ZayHonoEnv>();
  let setupInFlight = false;

  router.get("/admin/invite/:token", async (c) => {
    const token = c.req.param("token").trim();
    const invite = await usersService.findInviteByToken(token);

    if (!invite) {
      throw new ZayHttpError(404, "NOT_FOUND", "Invite link is invalid.");
    }

    if (invite.acceptedAt) {
      throw new ZayHttpError(410, "INVITE_USED", "This invite has already been accepted.");
    }

    if (new Date(invite.expiresAt).getTime() < Date.now()) {
      throw new ZayHttpError(410, "INVITE_EXPIRED", "This invite link has expired.");
    }

    return respond.ok(c, {
      invite: {
        email: invite.email,
        roleId: invite.roleId,
        roleName: resolveRoleLabel(rbac, [invite.roleId]),
        expiresAt: invite.expiresAt,
      },
    });
  });

  const handleAcceptInvite = async (c: Parameters<MiddlewareHandler<ZayHonoEnv>>[0]) => {
    const input = await parseJsonBody(c, acceptInviteBodySchema);
    const invite = await usersService.findInviteByToken(input.token);

    if (!invite) {
      throw new ZayHttpError(400, "INVALID_INVITE", "Invalid invite token.");
    }

    if (invite.acceptedAt) {
      throw new ZayHttpError(400, "INVITE_USED", "Invite has already been accepted.");
    }

    if (new Date(invite.expiresAt).getTime() < Date.now()) {
      throw new ZayHttpError(400, "INVITE_EXPIRED", "Invite token has expired.");
    }

    const reqUrl = new URL(c.req.url);
    const signUpReq = new Request(`${reqUrl.origin}/auth/admin/sign-up/email`, {
      method: "POST",
      headers: copyForwardHeaders(c),
      body: JSON.stringify({
        name: input.name,
        email: invite.email,
        password: input.password,
      }),
    });

    const signUpRes = await adminAuth.handler(signUpReq);
    const signUpBody = (await signUpRes.json().catch(() => ({}))) as {
      user?: { id: string; email: string; name?: string };
      message?: string;
    };

    if (!signUpRes.ok || !signUpBody.user?.id) {
      throw new ZayHttpError(
        mapSignUpErrorStatus(signUpRes.status),
        "INVITE_ACCEPT_FAILED",
        signUpBody.message ?? "Could not create account for invited user.",
      );
    }

    const updatedUser = await usersService.updateUserRoles(signUpBody.user.id, {
      roleIds: [invite.roleId],
    });
    const acceptedInvite = (await usersService.markInviteAccepted(invite.id)) ?? invite;

    const roles = updatedUser?.roles ?? [invite.roleId];
    const permissions = rbac.resolvePermissions({
      id: signUpBody.user.id,
      email: signUpBody.user.email,
      roles,
    });

    return new Response(
      JSON.stringify({
        user: { ...signUpBody.user, role: roles[0], roles },
        invite: acceptedInvite,
        roles,
        roleLabel: resolveRoleLabel(rbac, roles),
        permissions,
      }),
      { status: 201, headers: copySetCookies(signUpRes.headers) },
    );
  };

  router.post("/admin/accept-invite", handleAcceptInvite);
  router.post("/accept-invite", handleAcceptInvite);

  router.get("/admin/status", async (c) => {
    const staff = await usersService.listUsers();
    return respond.ok(c, {
      hasAdmin: staff.length > 0,
      authEnabled: Boolean(adminAuth),
    });
  });

  router.get("/admin/me", async (c) => {
    const sessionUser = await adminAuth.resolveUser(c.req.raw.headers);

    if (!sessionUser) {
      return respond.error(c, {
        status: 401,
        code: "UNAUTHORIZED",
        message: "Authentication required.",
      });
    }

    const roles = await resolveAdminRoles(rbacRepo, sessionUser.id, sessionUser.role);

    if (roles.length === 0) {
      return respond.error(c, {
        status: 403,
        code: "FORBIDDEN",
        message: "This account does not have admin access.",
      });
    }

    const permissions = rbac.resolvePermissions({
      id: sessionUser.id,
      email: sessionUser.email,
      roles,
    });

    return respond.ok(c, {
      user: { ...sessionUser, role: roles[0], roles },
      roles,
      roleLabel: resolveRoleLabel(rbac, roles),
      permissions,
    });
  });

  router.post("/admin/setup", async (c) => {
    if (setupInFlight) {
      throw new ZayHttpError(
        409,
        "SETUP_IN_PROGRESS",
        "Initial admin setup is already in progress.",
      );
    }

    setupInFlight = true;

    try {
      return await withSetupLock(dbPool, async () => {
        const existingStaff = await usersService.listUsers();

        if (existingStaff.length > 0) {
          throw new ZayHttpError(
            403,
            "ADMIN_EXISTS",
            "An admin account already exists. Please sign in.",
          );
        }

        const input = await parseJsonBody(c, adminSetupSchema);
        await rbac.hydrateFromStore();
        const reqUrl = new URL(c.req.url);

        const signUpReq = new Request(`${reqUrl.origin}/auth/admin/sign-up/email`, {
          method: "POST",
          headers: copyForwardHeaders(c),
          body: JSON.stringify({
            name: input.name,
            email: input.email,
            password: input.password,
          }),
        });

        const signUpRes = await adminAuth.handler(signUpReq);
        const signUpBody = (await signUpRes.json().catch(() => ({}))) as {
          user?: { id: string; email: string; name?: string };
          message?: string;
        };

        if (!signUpRes.ok || !signUpBody.user?.id) {
          throw new ZayHttpError(
            mapSignUpErrorStatus(signUpRes.status),
            "SETUP_FAILED",
            signUpBody.message ?? "Could not create initial admin account.",
          );
        }

        await usersService.updateUserRoles(signUpBody.user.id, {
          roleIds: ["super_admin"],
        });

        const roles = ["super_admin"];
        const permissions = rbac.resolvePermissions({
          id: signUpBody.user.id,
          email: signUpBody.user.email,
          roles,
        });

        return new Response(
          JSON.stringify({
            user: { ...signUpBody.user, role: "super_admin", roles },
            roles,
            roleLabel: resolveRoleLabel(rbac, roles),
            permissions,
          }),
          { status: 201, headers: copySetCookies(signUpRes.headers) },
        );
      });
    } finally {
      setupInFlight = false;
    }
  });

  router.on(["GET", "POST"], "/admin/*", (c) => adminAuth.handler(c.req.raw));
  router.on(["GET", "POST"], "/store/*", (c) => customerAuth.handler(c.req.raw));

  return router;
}
