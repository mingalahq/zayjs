import { createTrustedOriginsResolver, loadEnv } from "@zay/config";
import { authTables, customerAuthTables } from "@zay/db/internal";
import type { ProviderRegistryLike } from "@zay/types";
import { getErrorMessage } from "@zay/utils";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer } from "better-auth/plugins";
import { zayLogger } from "#kernel/logger";
import type {
  AuthAudience,
  PasswordResetNotifierOptions,
  ResetPasswordCallbackPayload,
  ZayAuthInstance,
  ZayAuthOptions,
  ZaySessionUser,
} from "./types.js";

const DEFAULT_RESET_PASSWORD_NOTIFICATION = {
  admin: {
    template: "admin.password_reset",
    subject: "Reset your admin password",
  },
  storefront: {
    template: "customer.password_reset",
    subject: "Reset your account password",
  },
} as const;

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

  const defaultCookieAttributes = env.isProduction
    ? { sameSite: "none" as const, secure: true }
    : undefined;

  const onSendResetPassword = options.onSendResetPassword;

  const sendResetPassword = onSendResetPassword
    ? async (data: ResetPasswordCallbackPayload) => {
        await onSendResetPassword(data);
      }
    : undefined;

  const auth = betterAuth({
    basePath,
    baseURL: baseUrl,
    secret,
    trustedOrigins: createTrustedOriginsResolver(configuredOrigins, allowLan),
    advanced: {
      cookiePrefix,
      defaultCookieAttributes,
    },
    plugins: [bearer()],
    database: drizzleAdapter(options.dbClient.db, {
      provider: "pg",
      schema,
    }),
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      sendResetPassword,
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
 * Builds the default password-reset notification callback for Better Auth.
 * Delegates to the active NotificationProvider and logs transport errors
 * instead of blocking token generation.
 */
export function createPasswordResetNotifier(
  providers: ProviderRegistryLike,
  audience: AuthAudience,
  options: PasswordResetNotifierOptions = {},
): (payload: ResetPasswordCallbackPayload) => Promise<void> {
  const defaults = DEFAULT_RESET_PASSWORD_NOTIFICATION[audience];
  const channel = options.channel ?? "email";
  const template = options.template ?? defaults.template;
  const subject = options.subject ?? defaults.subject;
  const logger = options.logger ?? zayLogger;

  return async (payload) => {
    try {
      const notifier = providers.getNotificationByChannel(channel);

      await notifier.send({
        to: payload.user.email,
        channel,
        template,
        subject,
        data: {
          name: payload.user.name ?? payload.user.email,
          url: payload.url,
          token: payload.token,
        },
      });
    } catch (err) {
      const errorMessage = getErrorMessage(err);

      logger.error(
        `[zay:auth] Failed to dispatch ${audience} password reset notification:`,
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
