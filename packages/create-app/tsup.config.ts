import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/cli.ts"],
  format: ["esm"],
  noExternal: ["@zay/utils"],
  dts: false,
  clean: true,
  banner: {
    js: "#!/usr/bin/env node",
  },
});
