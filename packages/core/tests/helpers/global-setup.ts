import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { allCoreTables } from "@zay/db/internal";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

const MIGRATIONS_DIR = fileURLToPath(new URL("../../../db/drizzle", import.meta.url));

let snapshotDir: string | null = null;

export async function setup(): Promise<void> {
  const base = new PGlite();
  const baseDb = drizzle(base, { schema: allCoreTables });
  await migrate(baseDb, { migrationsFolder: MIGRATIONS_DIR });
  const dump = await base.dumpDataDir("none");
  const bytes = Buffer.from(await dump.arrayBuffer());
  await base.close();

  snapshotDir = mkdtempSync(join(tmpdir(), "zay-pglite-"));
  const snapshotPath = join(snapshotDir, "migrated.tar");
  writeFileSync(snapshotPath, bytes);
  process.env.ZAY_PGLITE_SNAPSHOT_PATH = snapshotPath;
}

export async function teardown(): Promise<void> {
  if (snapshotDir) {
    rmSync(snapshotDir, { recursive: true, force: true });
    snapshotDir = null;
  }

  delete process.env.ZAY_PGLITE_SNAPSHOT_PATH;
}
