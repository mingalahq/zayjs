import { runPluginCli } from "./runner.js";

runPluginCli(process.argv.slice(2))
  .then((exitCode) => {
    process.exit(exitCode);
  })
  .catch((error: unknown) => {
    console.error("[CreatePlugin] Failed to scaffold plugin", { error });
    process.exit(1);
  });
