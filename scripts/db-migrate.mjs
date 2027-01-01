import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const CORE_MIGRATION_ADVISORY_LOCK_ID = 74291833;
const requireFromDb = createRequire(new URL("../packages/db/package.json", import.meta.url));
const { Client } = requireFromDb("pg");

const databaseUrl =
  process.env.MIGRATION_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim();

async function runWithAdvisoryLock() {
  let client = null;
  let lockAcquired = false;

  if (databaseUrl) {
    client = new Client({ connectionString: databaseUrl });

    try {
      await client.connect();
      await client.query("SET lock_timeout = '5s'");
      const lockRes = await client.query("SELECT pg_try_advisory_lock($1) AS locked", [
        CORE_MIGRATION_ADVISORY_LOCK_ID,
      ]);

      if (!lockRes.rows[0]?.locked) {
        console.error(
          "[zay:db:migrate] Another migration process currently holds the advisory lock; aborting.",
        );
        process.exitCode = 1;
        return;
      }

      lockAcquired = true;
    } catch (err) {
      console.error(
        "[zay:db:migrate] Failed to acquire PostgreSQL advisory lock:",
        err instanceof Error ? err.message : String(err),
      );
      process.exitCode = 1;
      return;
    }
  }

  try {
    const result = spawnSync("pnpm", ["--filter", "@zay/db", "db:migrate"], {
      stdio: "inherit",
      env: {
        ...process.env,
        ...(databaseUrl ? { DATABASE_URL: databaseUrl } : {}),
      },
    });

    if (result.error) {
      console.error("[zay:db:migrate] Failed to start pnpm:", result.error.message);
      process.exitCode = 1;
      return;
    }

    if ((result.status ?? 1) !== 0) {
      process.exitCode = result.status ?? 1;
      return;
    }
  } finally {
    if (client) {
      if (lockAcquired) {
        await client
          .query("SELECT pg_advisory_unlock($1)", [CORE_MIGRATION_ADVISORY_LOCK_ID])
          .catch(() => undefined);
      }

      await client.end().catch(() => undefined);
    }
  }

  const moduleResult = spawnSync("pnpm", ["--filter", "@zay/server", "db:migrate:modules"], {
    stdio: "inherit",
    env: {
      ...process.env,
      ...(databaseUrl ? { DATABASE_URL: databaseUrl } : {}),
    },
  });

  if (moduleResult.error) {
    console.error(
      "[zay:db:migrate] Failed to run custom module migrations:",
      moduleResult.error.message,
    );
    process.exitCode = 1;
    return;
  }

  process.exitCode = moduleResult.status ?? 1;
}

runWithAdvisoryLock().catch((err) => {
  console.error("[zay:db:migrate] Unexpected error:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
