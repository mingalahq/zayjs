import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { respond } from "@zay/core";
import { ZAY_ERROR_CODES } from "@zay/types";
import { type Context, Hono } from "hono";

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".json": "application/json",
};

const INLINE_RASTER_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".avif",
  ".gif",
  ".ico",
]);

const SECURITY_HEADERS: Record<string, string> = {
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; sandbox",
  "Cache-Control": "public, max-age=3600",
};

function errorResponse(
  c: Context,
  status: 400 | 403 | 404,
  code: string,
  message: string,
): Response {
  return respond.error(c, { status, code, message });
}

function hasHiddenSegment(relativePath: string): boolean {
  return relativePath.split(/[\\/]/).some((segment) => segment.startsWith("."));
}

function isInsideDirectory(candidate: string, directory: string): boolean {
  const prefix = directory.endsWith(sep) ? directory : `${directory}${sep}`;
  return candidate.startsWith(prefix);
}

/**
 * Serves locally uploaded assets under `/uploads/*` when using the default
 * `LocalDiskStorageProvider`.
 *
 * Protections: path-traversal and symlink-escape checks, hidden-file rejection,
 * `nosniff` plus a sandboxing CSP, streamed responses, and conditional GET support.
 */
export function createLocalUploadsRouter(uploadsDir: string): Hono {
  const uploadsRoot = resolve(uploadsDir);
  const router = new Hono();

  router.get("/*", async (c) => {
    const rawRelativePath = c.req.path.replace(/^\/uploads\/+/, "");
    let relativePath: string;

    try {
      relativePath = decodeURIComponent(rawRelativePath);
    } catch {
      return errorResponse(c, 400, ZAY_ERROR_CODES.BAD_REQUEST, "Malformed upload path.");
    }

    if (!relativePath || relativePath.includes("\0") || hasHiddenSegment(relativePath)) {
      return errorResponse(c, 403, ZAY_ERROR_CODES.FORBIDDEN, "Forbidden.");
    }

    const requestedPath = resolve(uploadsRoot, relativePath);

    if (!isInsideDirectory(requestedPath, uploadsRoot)) {
      return errorResponse(c, 403, ZAY_ERROR_CODES.FORBIDDEN, "Forbidden.");
    }

    let realFilePath: string;
    let realRoot: string;

    try {
      realRoot = await realpath(uploadsRoot);
      realFilePath = await realpath(requestedPath);
    } catch {
      return errorResponse(c, 404, ZAY_ERROR_CODES.NOT_FOUND, "File not found.");
    }

    // A symlink inside the uploads directory must not lead outside of it.
    if (!isInsideDirectory(realFilePath, realRoot)) {
      return errorResponse(c, 403, ZAY_ERROR_CODES.FORBIDDEN, "Forbidden.");
    }

    const fileStat = await stat(realFilePath).catch(() => null);

    if (!fileStat?.isFile()) {
      return errorResponse(c, 404, ZAY_ERROR_CODES.NOT_FOUND, "File not found.");
    }

    const etag = `W/"${fileStat.size.toString(16)}-${Math.floor(fileStat.mtimeMs).toString(16)}"`;
    const cacheHeaders = {
      ...SECURITY_HEADERS,
      ETag: etag,
      "Last-Modified": fileStat.mtime.toUTCString(),
    };

    if (c.req.header("if-none-match") === etag) {
      return new Response(null, { status: 304, headers: cacheHeaders });
    }

    const extension = extname(realFilePath).toLowerCase();
    const contentType = MIME_BY_EXT[extension] ?? "application/octet-stream";
    const responseHeaders: Record<string, string> = {
      ...cacheHeaders,
      "Content-Type": contentType,
      "Content-Length": String(fileStat.size),
    };

    if (!INLINE_RASTER_EXTENSIONS.has(extension)) {
      responseHeaders["Content-Disposition"] = "attachment";
    }

    const body = Readable.toWeb(createReadStream(realFilePath)) as ReadableStream;

    return new Response(body, {
      headers: responseHeaders,
    });
  });

  return router;
}
