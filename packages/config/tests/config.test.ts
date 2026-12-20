import { afterEach, describe, expect, it } from "vitest";
import {
  buildOriginUrl,
  ConfigValidationError,
  createTrustedOriginsResolver,
  DEFAULTS,
  isPrivateLanOrigin,
  loadEnv,
  loadProxyEnv,
  PORTS,
  resolveClientApiUrl,
  resolveCorsOrigin,
} from "../src/index.js";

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
      NODE_ENV: "production",
      DATABASE_URL: "postgres://prod:secret@db.internal:5432/zay",
      PORT: "9100",
      REDIS_URL: "redis://redis-main:6379",
      WORKER_MODE: "worker",
      CORS_ORIGINS: "https://shop.example.com/, https://admin.example.com",
      AUTH_URL: "https://api.example.com",
      AUTH_SECRET: "super-secure-production-secret-32chars",
    });

    expect(env.isProduction).toBe(true);
    expect(env.port).toBe(9100);
    expect(env.redisUrl).toBe("redis://redis-main:6379");
    expect(env.workerMode).toBe("worker");
    expect(env.corsOrigins).toEqual(["https://shop.example.com", "https://admin.example.com"]);
    expect(env.authBaseUrl).toBe("https://api.example.com");
    expect(env.allowLanOrigins).toBe(false);

    // REDIS_URL is optional in production when running single-node without @zay/queue-bullmq
    const prodNoRedis = loadEnv({
      NODE_ENV: "production",
      DATABASE_URL: "postgres://prod:secret@db.internal:5432/zay",
      AUTH_SECRET: "super-secure-production-secret-32chars",
    });
    expect(prodNoRedis.redisUrl).toBeUndefined();
    expect(prodNoRedis.corsOrigins).toEqual([]);
  });

  it("identifies private LAN origins and rejects public ones", () => {
    expect(isPrivateLanOrigin(buildOriginUrl(PORTS.storefront))).toBe(true);
    expect(isPrivateLanOrigin("http://127.0.0.1:5173")).toBe(true);
    expect(isPrivateLanOrigin("http://192.168.1.42:3000")).toBe(true);
    expect(isPrivateLanOrigin("http://10.0.0.5:5173")).toBe(true);
    expect(isPrivateLanOrigin("http://172.16.8.9:3000")).toBe(true);
    expect(isPrivateLanOrigin("http://macbook.local:3000")).toBe(true);

    expect(isPrivateLanOrigin("http://172.32.0.1:3000")).toBe(false);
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

    const resolver = createTrustedOriginsResolver(configured, true);
    const lanReq = new Request("http://192.168.1.25:9000/auth/sign-in/email", {
      headers: { origin: "http://192.168.1.25:3000" },
    });
    expect(resolver(lanReq)).toContain("http://192.168.1.25:3000");

    const prodResolver = createTrustedOriginsResolver(configured, false);
    expect(prodResolver(lanReq)).not.toContain("http://192.168.1.25:3000");
  });

  it("resolves client API URL across explicit override, browser LAN, HTTPS, custom port, and SSR", () => {
    expect(resolveClientApiUrl("https://api.zay.dev///")).toBe("https://api.zay.dev");
    expect(resolveClientApiUrl("   ")).toBe(buildOriginUrl(PORTS.server));
    expect(resolveClientApiUrl(undefined, 9100)).toBe(buildOriginUrl(9100));

    (globalThis as { window?: unknown }).window = {
      location: { protocol: "http:", hostname: "192.168.1.25" },
    };
    expect(resolveClientApiUrl(undefined)).toBe("http://192.168.1.25:9000");
    expect(resolveClientApiUrl("http://custom.local:9999")).toBe("http://custom.local:9999");

    (globalThis as { window?: unknown }).window = {
      location: { protocol: "https:", hostname: "shop.local" },
    };
    expect(resolveClientApiUrl(undefined, 8443)).toBe("https://shop.local:8443");
  });

  it("throws ConfigValidationError when production AUTH_SECRET or DATABASE_URL is missing/weak, or NODE_ENV is invalid", () => {
    const prodDb = "postgres://prod:secret@db.internal:5432/zay";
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
      loadEnv({ NODE_ENV: "production", AUTH_SECRET: "super-secure-production-secret-32chars" }),
    ).toThrow(ConfigValidationError);
    expect(() => loadEnv({ NODE_ENV: "prod" })).toThrow(ConfigValidationError);
  });

  it("falls back safely on invalid ports, worker modes, and parses explicit boolean overrides", () => {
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

  it("normalizes NODE_ENV casing/whitespace, trailing slashes on AUTH_URL, and IPv6 client hosts", () => {
    expect(() => loadEnv({ NODE_ENV: " PRODUCTION " })).toThrow(ConfigValidationError);

    const env = loadEnv({
      NODE_ENV: " Production ",
      DATABASE_URL: "postgres://prod:secret@db.internal:5432/zay",
      AUTH_URL: "https://api.example.com///",
      AUTH_SECRET: "super-secure-production-secret-32chars",
    });
    expect(env.isProduction).toBe(true);
    expect(env.authBaseUrl).toBe("https://api.example.com");
    expect(env.trustedOrigins).toContain("https://api.example.com");

    (globalThis as { window?: unknown }).window = {
      location: { protocol: "http:", hostname: "::1" },
    };
    expect(resolveClientApiUrl(undefined)).toBe("http://[::1]:9000");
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
