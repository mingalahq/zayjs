import { respond } from "@zay/module-sdk";
import type { ProviderRegistryLike, RbacServiceLike } from "@zay/types";
import { Hono } from "hono";
import { parseJsonBody, ZayHttpError } from "#http/utils";
import { requirePermission, type ZayHonoEnv } from "#rbac/middleware";
import { base64UploadSchema } from "./platform-schemas.js";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

type AllowedImageMime = "image/png" | "image/jpeg" | "image/webp" | "image/avif" | "image/gif";

const EXTENSION_TO_MIME: Record<string, AllowedImageMime> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
};

function matchesImageMagicBytes(mime: AllowedImageMime, bytes: Uint8Array): boolean {
  if (mime === "image/png") {
    return (
      bytes.length >= 4 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    );
  }

  if (mime === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }

  if (mime === "image/gif") {
    return (
      bytes.length >= 6 &&
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38 &&
      (bytes[4] === 0x37 || bytes[4] === 0x39) &&
      bytes[5] === 0x61
    );
  }

  if (mime === "image/webp") {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }

  // image/avif: ISO BMFF box header with "ftyp" at bytes 4..7
  return (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  );
}

function validateUploadedImage(filename: string, mimeType: string, bytes: Uint8Array): void {
  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new ZayHttpError(
      413,
      "PAYLOAD_TOO_LARGE",
      `Uploaded file exceeds maximum allowed size of ${MAX_UPLOAD_BYTES} bytes`,
    );
  }

  const lastDot = filename.lastIndexOf(".");
  const ext = lastDot >= 0 ? filename.slice(lastDot).toLowerCase() : "";
  const expectedMime = EXTENSION_TO_MIME[ext];

  if (!expectedMime) {
    throw new ZayHttpError(
      400,
      "INVALID_FILE_TYPE",
      "Only PNG, JPEG, WebP, AVIF, and GIF images are allowed",
    );
  }

  const normalizedMime = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";

  if (normalizedMime !== expectedMime) {
    throw new ZayHttpError(
      400,
      "INVALID_FILE_TYPE",
      "Declared MIME type does not match allowed image extension",
    );
  }

  if (!matchesImageMagicBytes(expectedMime, bytes)) {
    throw new ZayHttpError(
      400,
      "INVALID_FILE_TYPE",
      "Uploaded file bytes do not match declared image type",
    );
  }
}

export function createUploadsAdminRouter(
  providers: ProviderRegistryLike,
  rbac: RbacServiceLike,
): Hono<ZayHonoEnv> {
  const router = new Hono<ZayHonoEnv>();

  router.post("/", requirePermission(rbac, "products:write"), async (c) => {
    const storage = providers.get("storage");
    const contentType = c.req.header("content-type") ?? "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await c.req.formData();
      const file = formData.get("file");

      if (!(file instanceof File)) {
        throw new ZayHttpError(400, "VALIDATION_ERROR", 'Expected multipart field "file"');
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      const filename = file.name || "upload.bin";
      const mimeType = file.type || "application/octet-stream";

      validateUploadedImage(filename, mimeType, bytes);

      const uploaded = await storage.upload({
        filename,
        mimeType,
        content: bytes,
        folder: String(formData.get("folder") ?? "products"),
      });

      return respond.created(c, { file: uploaded });
    }

    const parsed = await parseJsonBody(c, base64UploadSchema);
    const cleanB64 = parsed.contentBase64.replace(/^data:[^;]+;base64,/, "");
    const bytes = new Uint8Array(Buffer.from(cleanB64, "base64"));

    validateUploadedImage(parsed.filename, parsed.mimeType, bytes);

    const uploaded = await storage.upload({
      filename: parsed.filename,
      mimeType: parsed.mimeType,
      content: bytes,
      folder: parsed.folder ?? "products",
    });

    return respond.created(c, { file: uploaded });
  });

  return router;
}
