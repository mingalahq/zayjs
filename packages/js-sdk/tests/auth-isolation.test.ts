import { describe, expect, it } from "vitest";
import {
  type AuthStrategyConfig,
  createMemoryTokenStorage,
  createZaySDK,
  SET_AUTH_TOKEN_HEADER,
} from "../src/index.js";

interface SeenRequest {
  path: string;
  headers: Headers;
  credentials?: RequestCredentials;
}

function createRecordingSdk(auth: AuthStrategyConfig, headers?: Record<string, string>) {
  const requests: SeenRequest[] = [];
  const sdk = createZaySDK({
    baseUrl: "https://api.zay.test",
    auth,
    headers,
    fetch: async (input, init) => {
      const path = new URL(String(input)).pathname;
      requests.push({ path, headers: new Headers(init?.headers), credentials: init?.credentials });

      if (path.endsWith("/sign-out")) {
        return new Response(null, { status: 204 });
      }

      const responseHeaders = new Headers({ "content-type": "application/json" });

      if (path.endsWith("/sign-in/email")) {
        const token = path.startsWith("/auth/admin") ? "admin_token" : "store_token";
        responseHeaders.set(SET_AUTH_TOKEN_HEADER, token);
      }

      return new Response(JSON.stringify({ data: {} }), { headers: responseHeaders });
    },
  });

  return { sdk, requests };
}

const credentials = { email: "user@zay.test", password: "password123" };

describe("bearer session isolation", () => {
  it.each(["store-first", "admin-first"])(
    "keeps simultaneous Store and Admin sessions apart (%s)",
    async (order) => {
      const { sdk, requests } = createRecordingSdk({ mode: "bearer" });
      const signIns = [
        () => sdk.auth.store.signIn(credentials),
        () => sdk.auth.admin.signIn(credentials),
      ];

      if (order === "admin-first") {
        signIns.reverse();
      }

      for (const signIn of signIns) {
        await signIn();
      }

      await sdk.store.customers.retrieveMe();
      await sdk.auth.store.getSession();
      await sdk.client.get("/custom/route");
      await sdk.admin.products.list();
      await sdk.client.get("/admin?view=summary");
      await sdk.client.get("/administrator");

      const sentTokens = requests.map(({ path, headers }) => [path, headers.get("authorization")]);
      const signInTokens = sentTokens.filter(([path]) => path?.endsWith("/sign-in/email"));

      expect(signInTokens.map(([, token]) => token)).toEqual([null, null]);
      expect(sentTokens).toContainEqual(["/auth/admin/me", "Bearer admin_token"]);
      expect(sentTokens.slice(-6)).toEqual([
        ["/store/customers/me", "Bearer store_token"],
        ["/auth/store/get-session", "Bearer store_token"],
        ["/custom/route", "Bearer store_token"],
        ["/admin/products", "Bearer admin_token"],
        ["/admin", "Bearer admin_token"],
        ["/administrator", "Bearer store_token"],
      ]);
    },
  );

  it("signs out of one session without clearing the other", async () => {
    const { sdk } = createRecordingSdk({ mode: "bearer" });
    await sdk.auth.store.signIn(credentials);
    await sdk.auth.admin.signIn(credentials);

    await sdk.auth.admin.signOut();
    expect(await sdk.client.getToken("admin")).toBeNull();
    expect(await sdk.client.getToken("store")).toBe("store_token");

    await sdk.auth.admin.signIn(credentials);
    await sdk.auth.store.signOut();
    expect(await sdk.client.getToken("store")).toBeNull();
    expect(await sdk.client.getToken("admin")).toBe("admin_token");
  });

  it("never sends a customer token to Admin routes when only the customer is signed in", async () => {
    const { sdk, requests } = createRecordingSdk({ mode: "bearer" });
    await sdk.auth.store.signIn(credentials);
    await sdk.admin.orders.list();

    expect(requests.at(-1)?.headers.get("authorization")).toBeNull();
  });

  it("persists each session through its own custom token storage", async () => {
    const tokenStorage = createMemoryTokenStorage();
    const adminTokenStorage = createMemoryTokenStorage();
    const { sdk } = createRecordingSdk({ mode: "bearer", tokenStorage, adminTokenStorage });

    await sdk.auth.store.signIn(credentials);
    await sdk.auth.admin.signIn(credentials);

    expect(tokenStorage.getToken()).toBe("store_token");
    expect(adminTokenStorage.getToken()).toBe("admin_token");
    expect(sdk.client.tokenStorage).toBe(tokenStorage);
  });

  it("keeps the unscoped token helpers acting on the Store session", async () => {
    const { sdk } = createRecordingSdk({ mode: "bearer" });
    await sdk.client.setToken("admin_manual", "admin");
    await sdk.client.setToken("store_manual");
    expect(await sdk.client.getToken()).toBe("store_manual");

    await sdk.client.clearToken();
    expect(await sdk.client.getToken()).toBeNull();
    expect(await sdk.client.getToken("admin")).toBe("admin_manual");
  });

  it("leaves cookie mode on browser credentials without Authorization headers", async () => {
    const { sdk, requests } = createRecordingSdk({ mode: "cookie" });
    await sdk.auth.store.signIn(credentials);
    await sdk.auth.admin.signIn(credentials);
    await sdk.auth.admin.signOut();
    await sdk.store.customers.retrieveMe();

    expect(requests.map((request) => request.credentials)).toEqual(requests.map(() => "include"));
    expect(requests.every((request) => !request.headers.has("authorization"))).toBe(true);
    expect(await sdk.client.getToken()).toBeNull();
  });
});

describe("auth.admin.signIn header forwarding", () => {
  it("keeps custom headers through sign-in and the session lookup", async () => {
    const { sdk, requests } = createRecordingSdk({ mode: "cookie" }, { "x-app": "console" });
    await sdk.auth.admin.signIn(credentials, {
      headers: { "x-tenant-id": "tenant_1", "Accept-Language": "my" },
    });

    expect(requests.map((request) => request.path)).toEqual([
      "/auth/admin/sign-in/email",
      "/auth/admin/me",
    ]);

    for (const { headers } of requests) {
      expect(headers.get("x-tenant-id")).toBe("tenant_1");
      expect(headers.get("accept-language")).toBe("my");
      expect(headers.get("x-app")).toBe("console");
    }
  });

  it("drops replaced credentials and the idempotency key from the session lookup", async () => {
    const { sdk, requests } = createRecordingSdk({ mode: "bearer" });
    await sdk.auth.admin.signIn(credentials, {
      headers: {
        Authorization: "Bearer previous_user",
        Cookie: "zay_admin=previous_user",
        "Idempotency-Key": "header_key",
      },
      idempotencyKey: "option_key",
      query: { source: "login" },
    });

    const [signIn, me] = requests;
    expect(signIn?.headers.get("authorization")).toBe("Bearer previous_user");
    expect(signIn?.headers.get("idempotency-key")).toBe("option_key");
    expect(me?.headers.get("authorization")).toBe("Bearer admin_token");
    expect(me?.headers.has("cookie")).toBe(false);
    expect(me?.headers.has("idempotency-key")).toBe(false);
  });
});
