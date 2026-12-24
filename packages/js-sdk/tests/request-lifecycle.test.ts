import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createMemoryTokenStorage,
  createZaySDK,
  SET_AUTH_TOKEN_HEADER,
  ZayApiError,
} from "../src/index.js";

const TEST_BASE_URL = "https://api.zay.test";

function never<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

function jsonResponse(body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { headers });
}

describe("request lifecycle over real HTTP", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    // Sends headers and a partial body at once, then never finishes the body.
    server = createServer((request, response) => {
      const status = request.url?.includes("/error") ? 500 : 200;
      response.writeHead(status, { "content-type": "application/json" });
      response.write('{"data":');
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => {
      server.close(resolve);
    });
  });

  it.each(["/slow", "/error"])("times out while the body of %s is still loading", async (path) => {
    const sdk = createZaySDK({ baseUrl, timeoutMs: 100 });

    await expect(sdk.client.get(path)).rejects.toThrow("Request timed out after 100ms");
  });

  it.each([
    { path: "/slow", timeoutMs: undefined },
    { path: "/slow", timeoutMs: 5000 },
    { path: "/error", timeoutMs: undefined },
    { path: "/error", timeoutMs: 5000 },
  ])("propagates a caller abort during the body: $path, timeout $timeoutMs", async (testCase) => {
    const controller = new AbortController();
    const reason = new Error("user cancelled");
    const sdk = createZaySDK({
      baseUrl,
      fetch: async (input, init) => {
        const response = await fetch(input, init);
        setTimeout(() => controller.abort(reason), 20);
        return response;
      },
    });

    await expect(
      sdk.client.get(testCase.path, { signal: controller.signal, timeoutMs: testCase.timeoutMs }),
    ).rejects.toBe(reason);
  });
});

describe("request lifecycle", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("covers token lookup and does not send the request after timing out", async () => {
    let resolveToken: (token: string) => void = () => undefined;
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse({}));
    const sdk = createZaySDK({
      baseUrl: TEST_BASE_URL,
      auth: {
        mode: "bearer",
        tokenStorage: {
          getToken: () =>
            new Promise<string>((resolve) => {
              resolveToken = resolve;
            }),
          setToken: () => undefined,
        },
      },
      fetch: fetchMock,
    });

    await expect(sdk.store.carts.complete("cart_1", { timeoutMs: 20 })).rejects.toThrow(
      "Request timed out after 20ms",
    );

    resolveToken("late_token");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("times out when a custom fetch ignores its signal, and never stores its late token", async () => {
    let resolveFetch: (response: Response) => void = () => undefined;
    const tokenStorage = createMemoryTokenStorage();
    const sdk = createZaySDK({
      baseUrl: TEST_BASE_URL,
      auth: { mode: "bearer", tokenStorage },
      fetch: () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    });

    await expect(
      sdk.auth.store.signIn({ email: "a@zay.test", password: "pw" }, { timeoutMs: 20 }),
    ).rejects.toThrow("Request timed out after 20ms");

    resolveFetch(jsonResponse({}, { [SET_AUTH_TOKEN_HEADER]: "late_token" }));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(tokenStorage.getToken()).toBeNull();
  });

  it("rejects without calling fetch when the signal is already aborted", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse({}));
    const reason = new Error("already cancelled");
    const sdk = createZaySDK({ baseUrl: TEST_BASE_URL, fetch: fetchMock });

    await expect(
      sdk.client.get("/store/regions", { signal: AbortSignal.abort(reason), timeoutMs: 1000 }),
    ).rejects.toBe(reason);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("aborts the signal given to fetch when the timeout elapses", async () => {
    let fetchSignal: AbortSignal | null | undefined;
    const sdk = createZaySDK({
      baseUrl: TEST_BASE_URL,
      fetch: (_input, init) => {
        fetchSignal = init?.signal;
        return never<Response>();
      },
    });

    await expect(sdk.client.get("/x", { timeoutMs: 20 })).rejects.toThrow("timed out");
    expect(fetchSignal?.aborted).toBe(true);
  });

  it.each([
    { outcome: "success", status: 200 },
    { outcome: "API error", status: 500 },
    { outcome: "network failure", status: 0 },
  ])("releases its timer and abort listener after $outcome", async ({ status }) => {
    vi.useFakeTimers();
    const { signal } = new AbortController();
    const addListener = vi.spyOn(signal, "addEventListener");
    const removeListener = vi.spyOn(signal, "removeEventListener");
    const sdk = createZaySDK({
      baseUrl: TEST_BASE_URL,
      fetch: async () => {
        if (status === 0) {
          throw new TypeError("network down");
        }

        return new Response("{}", { status });
      },
    });

    const outcome = await sdk.client.get("/x", { signal, timeoutMs: 1000 }).catch((err) => err);

    if (status === 500) {
      expect(outcome).toBeInstanceOf(ZayApiError);
    } else if (status === 0) {
      expect(outcome).toBeInstanceOf(TypeError);
    } else {
      expect(outcome).toEqual({});
    }

    expect(vi.getTimerCount()).toBe(0);
    expect(addListener).toHaveBeenCalledTimes(1);
    expect(removeListener).toHaveBeenCalledWith("abort", addListener.mock.calls[0]?.[1]);
  });

  it("passes the caller's own signal to fetch when no timeout is set", async () => {
    const { signal } = new AbortController();
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse({}));
    const sdk = createZaySDK({ baseUrl: TEST_BASE_URL, fetch: fetchMock });

    await sdk.client.get("/x", { signal });
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(signal);
  });
});

describe("admin list call styles", () => {
  it("accepts list(params, options) and the older list(options)", async () => {
    const calls: Array<{ url: string; trace: string | null }> = [];
    const sdk = createZaySDK({
      baseUrl: TEST_BASE_URL,
      fetch: async (input, init) => {
        calls.push({ url: String(input), trace: new Headers(init?.headers).get("x-trace") });
        return jsonResponse({});
      },
    });
    const headers = { "x-trace": "t1" };

    await sdk.admin.inventory.listLocations({ q: "main" }, { headers });
    await sdk.admin.inventory.listLocations({ headers, query: { q: "main" } });
    await sdk.admin.users.list({ headers, query: { q: "main" } });
    await sdk.admin.regions.list({ q: "main" }, { headers });

    expect(calls).toEqual([
      { url: `${TEST_BASE_URL}/admin/stock-locations?q=main`, trace: "t1" },
      { url: `${TEST_BASE_URL}/admin/stock-locations?q=main`, trace: "t1" },
      { url: `${TEST_BASE_URL}/admin/users?q=main`, trace: "t1" },
      { url: `${TEST_BASE_URL}/admin/regions?q=main`, trace: "t1" },
    ]);
  });
});
