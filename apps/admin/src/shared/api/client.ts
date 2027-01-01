import { buildQueryString, createZaySDK, type UploadedFileDTO, ZayApiError } from "@zay/js-sdk";

/**
 * Same-origin proxy base path (`/api/zay`).
 * - In development, Vite proxies `/api/zay/*` to `ZAY_SERVER_URL`.
 * - In production, the reverse proxy / BFF (`api/zay.ts`, Nginx, or Caddy) forwards `/api/zay/*`
 *   to `ZAY_SERVER_URL` and rewrites `Set-Cookie` to first-party cookies so Safari ITP never blocks admin sessions.
 */
export const ADMIN_API_URL = "/api/zay";

export function getAdminApiUrl(): string {
  return ADMIN_API_URL;
}

export type { UploadedFileDTO };
export { buildQueryString, ZayApiError };

/**
 * Shared `@zay/js-sdk` instance for Admin Console first-party cookie sessions.
 */
export const adminSdk = createZaySDK({
  baseUrl: ADMIN_API_URL,
  auth: { mode: "cookie" },
});

export async function uploadAdminFile(file: File, folder = "products"): Promise<UploadedFileDTO> {
  const result = await adminSdk.admin.uploads.upload(file, folder);
  const url = result.file.url.startsWith("http")
    ? result.file.url
    : `${ADMIN_API_URL}${result.file.url}`;

  return { ...result.file, url };
}
