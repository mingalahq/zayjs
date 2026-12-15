import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLocalUploadsRouter } from "../src/uploads.js";

describe("createLocalUploadsRouter", () => {
  let sandbox: string;
  let uploadsDir: string;
  let app: Hono;

  beforeAll(async () => {
    sandbox = await mkdtemp(join(tmpdir(), "zay-uploads-"));
    uploadsDir = join(sandbox, "uploads");
    await mkdir(join(uploadsDir, "products"), { recursive: true });
    await writeFile(
      join(uploadsDir, "products", "logo.png"),
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    );
    await writeFile(
      join(uploadsDir, "products", "vector.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    );
    await writeFile(join(uploadsDir, "products", "notes.txt"), "hello world");
    await writeFile(join(uploadsDir, "products", ".secret"), "hidden");
    await writeFile(join(sandbox, "outside.txt"), "outside the uploads root");
    await symlink(join(sandbox, "outside.txt"), join(uploadsDir, "products", "link.txt"));

    app = new Hono();
    app.route("/uploads", createLocalUploadsRouter(uploadsDir));
  });

  afterAll(async () => {
    await rm(sandbox, { recursive: true, force: true });
  });

  it("serves raster files inline with sandboxing headers, content type, and length", async () => {
    const res = await app.request("/uploads/products/logo.png");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("content-length")).toBe("4");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("content-security-policy")).toBe(
      "default-src 'none'; frame-ancestors 'none'; sandbox",
    );
    expect(res.headers.get("content-disposition")).toBeNull();
    expect(Buffer.from(await res.arrayBuffer())).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  });

  it("forces Content-Disposition attachment for non-raster files like svg and txt", async () => {
    const svgRes = await app.request("/uploads/products/vector.svg");
    expect(svgRes.status).toBe(200);
    expect(svgRes.headers.get("content-type")).toBe("image/svg+xml");
    expect(svgRes.headers.get("x-frame-options")).toBe("DENY");
    expect(svgRes.headers.get("content-security-policy")).toBe(
      "default-src 'none'; frame-ancestors 'none'; sandbox",
    );
    expect(svgRes.headers.get("content-disposition")).toBe("attachment");

    const txtRes = await app.request("/uploads/products/notes.txt");
    expect(txtRes.status).toBe(200);
    expect(txtRes.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(txtRes.headers.get("x-frame-options")).toBe("DENY");
    expect(txtRes.headers.get("content-disposition")).toBe("attachment");
  });

  it("answers conditional requests with 304 when the ETag matches", async () => {
    const first = await app.request("/uploads/products/logo.png");
    const etag = first.headers.get("etag");
    expect(etag).toBeTruthy();

    const second = await app.request("/uploads/products/logo.png", {
      headers: { "if-none-match": etag ?? "" },
    });
    expect(second.status).toBe(304);
  });

  it("rejects traversal, encoded traversal, null bytes, hidden files, and malformed encoding", async () => {
    const forbidden = [
      "/uploads/../outside.txt",
      "/uploads/%2e%2e/outside.txt",
      "/uploads/products/%2e%2e/%2e%2e/outside.txt",
      "/uploads/products/%00logo.png",
      "/uploads/products/.secret",
    ];

    for (const path of forbidden) {
      const res = await app.request(path);
      expect([403, 404], `${path} must not be served`).toContain(res.status);
      expect(res.status === 200).toBe(false);
    }

    const malformed = await app.request("/uploads/%E0%A4%A");
    expect(malformed.status).toBe(400);
  });

  it("refuses symlinks that escape the uploads directory", async () => {
    const res = await app.request("/uploads/products/link.txt");
    expect(res.status).toBe(403);
    expect(await res.text()).not.toContain("outside the uploads root");
  });

  it("returns the standard Zay error envelope for missing files and directories", async () => {
    const missing = await app.request("/uploads/products/nope.png");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({
      error: {
        code: "NOT_FOUND",
        message: "File not found.",
        details: null,
      },
    });

    const directory = await app.request("/uploads/products");
    expect(directory.status).toBe(404);
  });
});
