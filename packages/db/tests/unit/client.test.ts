import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDbClient } from "../../src/client.js";
import { ConnectionError, UniqueConstraintViolationError } from "../../src/errors.js";

const poolState = vi.hoisted(() => ({
  queryError: undefined as unknown,
  connectError: undefined as unknown,
  clientQueryError: undefined as unknown,
}));

vi.mock("drizzle-orm/node-postgres", () => ({
  drizzle: () => ({}),
}));

vi.mock("pg", () => ({
  Pool: class FakePool {
    on(): void {}

    async query(): Promise<{ rows: unknown[] }> {
      if (poolState.queryError) {
        throw poolState.queryError;
      }

      return { rows: [] };
    }

    async connect() {
      if (poolState.connectError) {
        throw poolState.connectError;
      }

      return {
        query: async () => {
          if (poolState.clientQueryError) {
            throw poolState.clientQueryError;
          }

          return { rows: [] };
        },
        release: () => {},
      };
    }

    async end(): Promise<void> {}
  },
}));

function driverError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

describe("createDbClient pool error normalisation", () => {
  beforeEach(() => {
    poolState.queryError = undefined;
    poolState.connectError = undefined;
    poolState.clientQueryError = undefined;
  });

  it("returns rows from a successful query", async () => {
    const client = createDbClient("postgres://localhost/zay");

    await expect(client.pool.query("SELECT 1")).resolves.toEqual({ rows: [] });
    await expect(client.pool.exec("SELECT 1")).resolves.toBeUndefined();
  });

  it("normalises unique violations raised by pool.query and pool.exec", async () => {
    const client = createDbClient("postgres://localhost/zay");
    poolState.queryError = driverError("23505", "duplicate key value");

    await expect(
      client.pool.query("INSERT INTO promotion (code) VALUES ($1)"),
    ).rejects.toBeInstanceOf(UniqueConstraintViolationError);
    await expect(
      client.pool.exec("INSERT INTO promotion (code) VALUES ('A')"),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("normalises connection failures from pool.connect and checked-out clients", async () => {
    const client = createDbClient("postgres://localhost/zay");
    poolState.connectError = driverError("ECONNREFUSED", "connect ECONNREFUSED");

    await expect(client.pool.connect?.()).rejects.toBeInstanceOf(ConnectionError);

    poolState.connectError = undefined;
    poolState.clientQueryError = driverError("08006", "server closed the connection unexpectedly");
    const checkedOut = await client.pool.connect?.();

    if (!checkedOut) {
      throw new Error("expected a checked-out client");
    }

    await expect(checkedOut.query("SELECT 1")).rejects.toBeInstanceOf(ConnectionError);
    checkedOut.release();
  });
});
