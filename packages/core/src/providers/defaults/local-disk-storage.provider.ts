import { mkdir, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { generateEntityId } from "@zay/db";
import type { StorageProvider, StorageUploadInput, StorageUploadResult } from "@zay/types";

/**
 * Built-in zero-plugin Local Disk Storage Provider with path-traversal confinement.
 */
export class LocalDiskStorageProvider implements StorageProvider {
  readonly id = "local-disk";
  private readonly rootDir: string;

  constructor(
    rootDir = "./uploads",
    private readonly publicBaseUrl = "/uploads",
  ) {
    this.rootDir = resolve(rootDir);
  }

  private resolveSafePath(key: string): string {
    const normalized = resolve(this.rootDir, key);

    if (!normalized.startsWith(`${this.rootDir}/`) && normalized !== this.rootDir) {
      throw new Error(`Invalid storage key outside root directory: "${key}"`);
    }

    return normalized;
  }

  async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
    const safeName = basename(input.filename).replace(/[^a-zA-Z0-9._-]/g, "_");
    const uniqueName = `${generateEntityId("fil")}_${safeName}`;
    const safeFolder = input.folder
      ? input.folder.replace(/[^a-zA-Z0-9/_-]/g, "").replace(/^\/+|\/+$/g, "")
      : "";
    const key = safeFolder ? join(safeFolder, uniqueName) : uniqueName;

    const absPath = this.resolveSafePath(key);
    await mkdir(dirname(absPath), { recursive: true });
    await writeFile(absPath, input.content);

    return {
      key,
      url: `${this.publicBaseUrl.replace(/\/+$/, "")}/${key}`,
      size: input.content.byteLength,
      mimeType: input.mimeType,
    };
  }

  async delete(key: string): Promise<void> {
    const absPath = this.resolveSafePath(key);
    await unlink(absPath).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== "ENOENT") {
        throw err;
      }
    });
  }

  async getUrl(key: string): Promise<string> {
    this.resolveSafePath(key);
    return `${this.publicBaseUrl.replace(/\/+$/, "")}/${key}`;
  }
}
