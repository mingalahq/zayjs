import { createTrustedOriginsResolver, loadEnv } from "@zay/config";
import type { ZayDbClient } from "@zay/db";
import { authTables, customerAuthTables } from "@zay/db/internal";
import type { ProviderRegistryLike } from "@zay/types";
import { getErrorMessage } from "@zay/utils";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer } from "better-auth/plugins";

export interface ResetPasswordCallbackPayload {
  user: { id: string; email: string; name?: string };
  url: string;
  token: string;
}

export interface ZayAuthOptions {
  dbClient: ZayDbClient<Record<string, unknown>>;
  basePath?: string;
  cookiePrefix?: string;
  schema?: Record<string, unknown>;
  defaultRole?: string;
  baseUrl?: string;
  secret?: string;
  trustedOrigins?: string[];
  allowLanOrigins?: boolean;
  onSendResetPassword?: (payload: ResetPasswordCallbackPayload) => Promise<void> | void;
}

export interface ZaySessionUser {
  id: string;
  email: string;
  name?: string;
  role?: string;
}

export interface ZayAuthInstance {
  handler(request: Request): Promise<Response>;
  resolveUser(headers: Headers): Promise<ZaySessionUser | null>;
}

/**
 * Configures an isolated Better Auth instance against Zay's PostgreSQL Drizzle client
 * with its own route prefix, cookie prefix, and user/session tables.
 */
export function createZayAuth(options: ZayAuthOptions): ZayAuthInstance {
  const env = loadEnv(process.env);
  const baseUrl = options.baseUrl ?? env.authBaseUrl;
  const secret = options.secret ?? env.authSecret;
  const allowLan = options.allowLanOrigins ?? env.allowLanOrigins;
  const basePath = options.basePath ?? "/auth/admin";
  const cookiePrefix = options.cookiePrefix ?? "zay_admin";
  const defaultRole = options.defaultRole ?? "viewer";
  const schema = options.schema ?? authTables;

  const configuredOrigins = Array.from(
    new Set([...(options.trustedOrigins ?? env.trustedOrigins), baseUrl]),
  );

  const auth = betterAuth({
    basePath,
    baseURL: baseUrl,
    secret,
    trustedOrigins: createTrustedOriginsResolver(configuredOrigins, allowLan),
    advanced: {
      cookiePrefix,
      ...(env.isProduction
        ? {
            defaultCookieAttributes: {
              sameSite: "none" as const,
              secure: true,
            },
          }
        : {}),
    },
    plugins: [bearer()],
    database: drizzleAdapter(options.dbClient.db, {
      provider: "pg",
      schema,
    }),
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      ...(options.onSendResetPassword
        ? {
            sendResetPassword: async (data: {
              user: { id: string; email: string; name?: string };
              url: string;
              token: string;
            }) => {
              await options.onSendResetPassword?.(data);
            },
          }
        : {}),
    },
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: defaultRole,
        },
      },
    },
  });

  return {
    handler(request: Request) {
      return auth.handler(request);
    },
    async resolveUser(headers: Headers): Promise<ZaySessionUser | null> {
      try {
        const session = await auth.api.getSession({ headers });

        if (!session?.user) {
          return null;
        }

        const rawUser = session.user as {
          id: string;
          email: string;
          name?: string;
          role?: string;
        };

        return {
          id: rawUser.id,
          email: rawUser.email,
          name: rawUser.name,
          role: rawUser.role ?? defaultRole,
        };
      } catch {
        return null;
      }
    },
  };
}

/**
 * Builds the password-reset email dispatch callback for Better Auth.
 * Logs transport errors instead of blocking token generation.
 */
export function createPasswordResetNotifier(
  providers: ProviderRegistryLike,
  audience: "admin" | "storefront",
): (payload: ResetPasswordCallbackPayload) => Promise<void> {
  return async (payload) => {
    try {
      const notifier = providers.getNotificationByChannel("email");
      await notifier.send({
        to: payload.user.email,
        channel: "email",
        template: audience === "admin" ? "admin.password_reset" : "customer.password_reset",
        subject:
          audience === "admin" ? "Reset your Zay Admin password" : "Reset your account password",
        data: {
          name: payload.user.name ?? payload.user.email,
          url: payload.url,
          token: payload.token,
        },
      });
    } catch (err) {
      const errorMessage = getErrorMessage(err);
      console.error(
        `[zay:auth] Failed to dispatch ${audience} password reset email:`,
        errorMessage,
      );
    }
  };
}

/**
 * Admin Staff auth instance: `/auth/admin/*`, `zay_admin` cookie, `auth_*` tables.
 */
export function createAdminAuth(
  options: Omit<ZayAuthOptions, "basePath" | "cookiePrefix" | "schema" | "defaultRole">,
): ZayAuthInstance {
  return createZayAuth({
    ...options,
    basePath: "/auth/admin",
    cookiePrefix: "zay_admin",
    schema: authTables,
    defaultRole: "viewer",
  });
}

/**
 * Storefront Customer auth instance: `/auth/store/*`, `zay_store` cookie, `customer_auth_*` tables.
 */
export function createCustomerAuth(
  options: Omit<ZayAuthOptions, "basePath" | "cookiePrefix" | "schema" | "defaultRole">,
): ZayAuthInstance {
  return createZayAuth({
    ...options,
    basePath: "/auth/store",
    cookiePrefix: "zay_store",
    schema: customerAuthTables,
    defaultRole: "customer",
  });
}
