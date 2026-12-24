import { afterEach, describe, expect, it } from "vitest";
import * as clientExports from "../src/client.js";
import {
  buildOriginUrl,
  ConfigValidationError,
  createCorsOriginResolver,
  createTrustedOriginsResolver,
  DEFAULTS,
  isPrivateIpv4,
  isPrivateLanHostname,
  isPrivateLanOrigin,
  loadEnv,
  loadProxyEnv,
  normalizeOrigin,
  PORTS,
  parseIpv4Octets,
  parseOriginList,
  resolveClientApiUrl,
  resolveCorsOrigin,
} from "../src/index.js";

const PROD_BASE_ENV = {
  NODE_ENV: "production",
  DATABASE_URL: "postgres://prod:secret@db.internal:5432/zay",
  AUTH_SECRET: "super-secure-production-secret-32chars",
} as const;

describe("@zay/config", () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it("loads centralized defaults when env is empty", () => {
    const env = loadEnv({});
    expect(env.nodeEnv).toBe("development");
    expect(env.isProduction).toBe(false);
    expect(env.port).toBe(DEFAULTS.serverPort);
    expect(env.adminPort).toBe(DEFAULTS.adminPort);
    expect(env.storefrontPort).toBe(DEFAULTS.storefrontPort);
    expect(env.databaseUrl).toBe(DEFAULTS.databaseUrl);
    expect(env.redisUrl).toBeUndefined();
    expect(env.workerMode).toBe("all");
    expect(env.authBaseUrl).toBe(buildOriginUrl(PORTS.server));
    expect(env.authSecret).toBe(DEFAULTS.authSecret);
    expect(env.corsOrigins).toEqual([
      buildOriginUrl(PORTS.admin),
      buildOriginUrl(PORTS.storefront),
    ]);
    expect(env.allowLanOrigins).toBe(true);
  });

  it("respects custom ports, origins, REDIS_URL, WORKER_MODE, and production LAN lockdown", () => {
    const env = loadEnv({
      ...PROD_BASE_ENV,
      PORT: "9100",
      REDIS_URL: "redis://redis-main:6379",
      WORKER_MODE: "worker",
      CORS_ORIGINS: "https://shop.example.com/, https://admin.example.com",
      AUTH_URL: "https://api.example.com",
    });

    expect(env.isProduction).toBe(true);
    expect(env.port).toBe(9100);
    expect(env.redisUrl).toBe("redis://redis-main:6379");
    expect(env.workerMode).toBe("worker");
    expect(env.corsOrigins).toEqual(["https://shop.example.com", "https://admin.example.com"]);
    expect(env.authBaseUrl).toBe("https://api.example.com");
    expect(env.allowLanOrigins).toBe(false);

    // REDIS_URL is optional in production when running single-node without @zay/queue-bullmq
    const prodNoRedis = loadEnv(PROD_BASE_ENV);
    expect(prodNoRedis.redisUrl).toBeUndefined();
    expect(prodNoRedis.corsOrigins).toEqual([]);
  });

  it("normalizes origins, rejects credentials/paths/queries/fragments, and deduplicates lists", () => {
    expect(normalizeOrigin("https://Shop.Example.com:443///")).toBe("https://shop.example.com");
    expect(normalizeOrigin("http://example.com:80")).toBe("http://example.com");
    expect(normalizeOrigin("http://[::1]:3000/")).toBe("http://[::1]:3000");

    expect(normalizeOrigin("ftp://example.com")).toBe("");
    expect(normalizeOrigin("https://user:pass@example.com")).toBe("");
    expect(normalizeOrigin("https://example.com/api")).toBe("");
    expect(normalizeOrigin("https://example.com?a=1")).toBe("");
    expect(normalizeOrigin("https://example.com#frag")).toBe("");
    expect(normalizeOrigin("not-a-url")).toBe("");

    expect(
      parseOriginList(
        "https://a.example.com/, https://A.EXAMPLE.COM:443, invalid, https://b.example.com",
      ),
    ).toEqual(["https://a.example.com", "https://b.example.com"]);
  });

  it("validates IPv4 octets strictly (rejecting leading zeros) and classifies IPv4/IPv6 LAN hosts", () => {
    expect(parseIpv4Octets("192.168.1.1")).toEqual([192, 168, 1, 1]);
    expect(parseIpv4Octets("0.0.0.0")).toEqual([0, 0, 0, 0]);
    expect(parseIpv4Octets("010.0.0.1")).toBeNull();
    expect(parseIpv4Octets("192.168.01.1")).toBeNull();
    expect(parseIpv4Octets("256.0.0.1")).toBeNull();
    expect(parseIpv4Octets("1.2.3")).toBeNull();

    // Private IPv4 includes loopback and RFC-1918, excludes link-local/metadata and public
    expect(isPrivateIpv4("127.0.0.1")).toBe(true);
    expect(isPrivateIpv4("10.0.0.1")).toBe(true);
    expect(isPrivateIpv4("172.16.0.1")).toBe(true);
    expect(isPrivateIpv4("192.168.1.1")).toBe(true);
    expect(isPrivateIpv4("169.254.169.254")).toBe(false);
    expect(isPrivateIpv4("010.0.0.1")).toBe(false);
    expect(isPrivateIpv4("8.8.8.8")).toBe(false);

    // IPv6 loopback and ULA (fc00::/7) are LAN; link-local (fe80::/10) and "::" are excluded
    expect(isPrivateLanHostname("::1")).toBe(true);
    expect(isPrivateLanHostname("[::1]")).toBe(true);
    expect(isPrivateLanHostname("[fd12:3456::1]")).toBe(true);
    expect(isPrivateLanHostname("[fe80::1]")).toBe(false);
    expect(isPrivateLanHostname("::")).toBe(false);

    expect(isPrivateLanOrigin(buildOriginUrl(PORTS.storefront))).toBe(true);
    expect(isPrivateLanOrigin("http://127.0.0.1:5173")).toBe(true);
    expect(isPrivateLanOrigin("http://192.168.1.42:3000")).toBe(true);
    expect(isPrivateLanOrigin("http://10.0.0.5:5173")).toBe(true);
    expect(isPrivateLanOrigin("http://172.16.8.9:3000")).toBe(true);
    expect(isPrivateLanOrigin("http://macbook.local:3000")).toBe(true);
    expect(isPrivateLanOrigin("http://[::1]:3000")).toBe(true);
    expect(isPrivateLanOrigin("http://[fd00::1]:3000")).toBe(true);

    expect(isPrivateLanOrigin("http://172.32.0.1:3000")).toBe(false);
    expect(isPrivateLanOrigin("http://169.254.169.254")).toBe(false);
    expect(isPrivateLanOrigin("http://[fe80::1]:3000")).toBe(false);
    expect(isPrivateLanOrigin("https://evil.example.com")).toBe(false);
    expect(isPrivateLanOrigin("not-a-url")).toBe(false);
    expect(isPrivateLanOrigin("http://evil.com@localhost:3000")).toBe(false);
    expect(isPrivateLanOrigin(`${buildOriginUrl(PORTS.storefront)}/foo?a=1`)).toBe(false);
    expect(isPrivateLanOrigin("http://.local:3000")).toBe(false);
    expect(isPrivateLanOrigin("http://127.0.0.2:3000")).toBe(true);
  });

  it("resolves CORS and Better Auth trusted origins for LAN in dev only", () => {
    const configured = [buildOriginUrl(PORTS.storefront), buildOriginUrl(PORTS.admin)];

    expect(resolveCorsOrigin("http://192.168.1.25:3000", configured, true)).toBe(
      "http://192.168.1.25:3000",
    );
    expect(resolveCorsOrigin("http://192.168.1.25:3000", configured, false)).toBeNull();
    expect(resolveCorsOrigin("https://evil.example.com", configured, true)).toBeNull();
    expect(resolveCorsOrigin("https://shop.example.com", ["https://Shop.Example.com"], false)).toBe(
      "https://shop.example.com",
    );
    expect(resolveCorsOrigin("http://192.168.1.25:3000/path", [], true)).toBeNull();

    const corsResolver = createCorsOriginResolver(["https://Shop.Example.com///"], false);
    expect(corsResolver("https://shop.example.com")).toBe("https://shop.example.com");
    expect(corsResolver("http://192.168.1.25:3000")).toBeNull();
    expect(corsResolver("https://evil.example.com")).toBeNull();

    const lanCorsResolver = createCorsOriginResolver([], true);
    expect(lanCorsResolver("http://192.168.1.25:3000")).toBe("http://192.168.1.25:3000");

    const resolver = createTrustedOriginsResolver(configured, true);
    const lanReq = new Request("http://192.168.1.25:9000/auth/sign-in/email", {
      headers: { origin: "http://192.168.1.25:3000" },
    });
    expect(resolver(lanReq)).toContain("http://192.168.1.25:3000");

    // Already-configured origin is not duplicated
    const configuredReq = new Request("http://127.0.0.1:9000/auth/sign-in/email", {
      headers: { origin: buildOriginUrl(PORTS.storefront) },
    });
    const resolvedConfigured = resolver(configuredReq);
    expect(resolvedConfigured.filter((o) => o === buildOriginUrl(PORTS.storefront))).toHaveLength(
      1,
    );

    const prodResolver = createTrustedOriginsResolver(configured, false);
    expect(prodResolver(lanReq)).not.toContain("http://192.168.1.25:3000");
  });

  it("builds origin URLs cleanly for IPv6 hosts and default ports", () => {
    expect(buildOriginUrl(80, "example.com", "http")).toBe("http://example.com");
    expect(buildOriginUrl(443, "example.com", "https")).toBe("https://example.com");
    expect(buildOriginUrl(9000, "::1", "http")).toBe("http://[::1]:9000");
    expect(buildOriginUrl(9000, "[::1]", "http")).toBe("http://[::1]:9000");
  });

  it("resolves client API URL across explicit override, browser LAN, HTTPS, default port, IPv6, and SSR", () => {
    expect(resolveClientApiUrl("https://api.zay.dev///")).toBe("https://api.zay.dev");
    expect(resolveClientApiUrl("   ")).toBe(buildOriginUrl(PORTS.server));
    expect(resolveClientApiUrl(undefined, 9100)).toBe(buildOriginUrl(9100));
    expect(resolveClientApiUrl(undefined, 80)).toBe("http://localhost");

    (globalThis as { window?: unknown }).window = {
      location: { protocol: "http:", hostname: "192.168.1.25" },
    };
    expect(resolveClientApiUrl(undefined)).toBe("http://192.168.1.25:9000");
    expect(resolveClientApiUrl("http://custom.local:9999")).toBe("http://custom.local:9999");

    (globalThis as { window?: unknown }).window = {
      location: { protocol: "https:", hostname: "shop.local" },
    };
    expect(resolveClientApiUrl(undefined, 8443)).toBe("https://shop.local:8443");
    expect(resolveClientApiUrl(undefined, 443)).toBe("https://shop.local");

    (globalThis as { window?: unknown }).window = {
      location: { protocol: "http:", hostname: "::1" },
    };
    expect(resolveClientApiUrl(undefined)).toBe("http://[::1]:9000");
  });

  it("keeps browser-safe client subpath free of server secrets and infrastructure defaults", () => {
    expect("DEFAULTS" in clientExports).toBe(false);
    expect("loadEnv" in clientExports).toBe(false);
    expect(clientExports.PORTS.server).toBe(9000);
  });

  it("throws ConfigValidationError on invalid production secrets, URLs, booleans, pool max, and prod TRUST_PROXY/CORS_ORIGINS", () => {
    const prodDb = PROD_BASE_ENV.DATABASE_URL;
    const secretCases = [
      { NODE_ENV: "production", DATABASE_URL: prodDb },
      { NODE_ENV: "production", DATABASE_URL: prodDb, AUTH_SECRET: DEFAULTS.authSecret },
      { NODE_ENV: "production", DATABASE_URL: prodDb, AUTH_SECRET: "too-short-under-32-chars" },
    ];

    for (const rawEnv of secretCases) {
      expect(() => loadEnv(rawEnv)).toThrow(ConfigValidationError);

      try {
        loadEnv(rawEnv);
      } catch (err) {
        expect(err).toBeInstanceOf(ConfigValidationError);
        expect((err as ConfigValidationError).code).toBe("CONFIG_VALIDATION_ERROR");
        expect((err as ConfigValidationError).variable).toBe("AUTH_SECRET");
      }
    }

    expect(() =>
      loadEnv({ NODE_ENV: "production", AUTH_SECRET: PROD_BASE_ENV.AUTH_SECRET }),
    ).toThrow(ConfigValidationError);
    expect(() => loadEnv({ NODE_ENV: "prod" })).toThrow(ConfigValidationError);

    // Malformed AUTH_URL must not silently fall back
    expect(() => loadEnv({ AUTH_URL: "https://api.example.com/auth" })).toThrow(
      ConfigValidationError,
    );
    expect(() => loadEnv({ AUTH_URL: "not-a-url" })).toThrow(ConfigValidationError);

    // Invalid DB/Redis URLs must reject without leaking credentials
    try {
      loadEnv({ DATABASE_URL: "http://secret-user:super-secret-pass@evil.example.com/db" });
      expect.unreachable("Expected DATABASE_URL protocol validation to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigValidationError);
      expect((err as ConfigValidationError).variable).toBe("DATABASE_URL");
      expect((err as Error).message).not.toContain("super-secret-pass");
    }

    expect(() => loadEnv({ MIGRATION_DATABASE_URL: "mysql://localhost:3306/db" })).toThrow(
      ConfigValidationError,
    );
    expect(() => loadEnv({ REDIS_URL: "http://redis:6379" })).toThrow(ConfigValidationError);
    expect(() => loadEnv({ DB_POOL_MAX: "0" })).toThrow(ConfigValidationError);
    expect(() => loadEnv({ ALLOW_LAN_ORIGINS: "maybe" })).toThrow(ConfigValidationError);
    expect(() => loadEnv({ ZAY_ALLOW_PROD_SEED: "yep" })).toThrow(ConfigValidationError);

    // Production strictness on TRUST_PROXY and CORS_ORIGINS
    expect(() => loadEnv({ ...PROD_BASE_ENV, TRUST_PROXY: "invalid" })).toThrow(
      ConfigValidationError,
    );
    expect(() =>
      loadEnv({ ...PROD_BASE_ENV, CORS_ORIGINS: "https://shop.example.com, not-a-url" }),
    ).toThrow(ConfigValidationError);
  });

  it("falls back safely in development on invalid ports, worker modes, and parses explicit boolean overrides", () => {
    const env = loadEnv({
      NODE_ENV: "development",
      PORT: "99999",
      ADMIN_PORT: "abc",
      WORKER_MODE: "unknown",
      ALLOW_LAN_ORIGINS: "false",
    });

    expect(env.port).toBe(DEFAULTS.serverPort);
    expect(env.adminPort).toBe(DEFAULTS.adminPort);
    expect(env.workerMode).toBe("all");
    expect(env.allowLanOrigins).toBe(false);
  });

  it("normalizes NODE_ENV casing/whitespace and trailing slashes on AUTH_URL", () => {
    expect(() => loadEnv({ NODE_ENV: " PRODUCTION " })).toThrow(ConfigValidationError);

    const env = loadEnv({
      ...PROD_BASE_ENV,
      NODE_ENV: " Production ",
      AUTH_URL: "https://api.example.com///",
    });
    expect(env.isProduction).toBe(true);
    expect(env.authBaseUrl).toBe("https://api.example.com");
    expect(env.trustedOrigins).toContain("https://api.example.com");
  });

  it("parses TRUST_PROXY, ZAY_ALLOW_PROD_SEED, hasExplicitAuthUrl, and loadProxyEnv()", () => {
    const defaultEnv = loadEnv({});
    expect(defaultEnv.trustProxy).toBe(false);
    expect(defaultEnv.allowProdSeed).toBe(false);
    expect(defaultEnv.hasExplicitAuthUrl).toBe(false);

    expect(loadEnv({ TRUST_PROXY: "true" }).trustProxy).toBe(true);
    expect(loadEnv({ TRUST_PROXY: "2" }).trustProxy).toBe(2);
    expect(loadEnv({ TRUST_PROXY: "0" }).trustProxy).toBe(false);
    expect(loadEnv({ TRUST_PROXY: "invalid" }).trustProxy).toBe(false);
    expect(loadEnv({ ZAY_ALLOW_PROD_SEED: "true" }).allowProdSeed).toBe(true);
    expect(loadEnv({ AUTH_URL: "https://api.zay.test" }).hasExplicitAuthUrl).toBe(true);

    const proxyEnv = loadProxyEnv({
      NODE_ENV: "production",
      ZAY_SERVER_URL: " https://api.zay.test ",
      ZAY_PUBLISHABLE_KEY: " pk_live_123 ",
      TRUST_PROXY_IP_HEADER: " X-Real-IP ",
    });
    expect(proxyEnv).toEqual({
      isProduction: true,
      serverUrl: "https://api.zay.test",
      publishableKey: "pk_live_123",
      trustProxyIpHeader: "x-real-ip",
    });

    expect(loadProxyEnv({})).toEqual({
      isProduction: false,
      serverUrl: undefined,
      publishableKey: undefined,
      trustProxyIpHeader: undefined,
    });
  });
});
