import { readFileSync } from "node:fs";
import { defineConfig } from "tsup";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
  version: string;
};

export default defineConfig({
  entry: ["src/index.ts", "src/internal.ts"],
  format: ["esm"],
  dts: true,
  clean: true,
  sourcemap: true,
  define: {
    __ZAY_CORE_VERSION__: JSON.stringify(pkg.version),
  },
  external: ["hono", "pg", "drizzle-orm", "better-auth", "better-auth/adapters/drizzle"],
});
