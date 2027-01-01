import { runAppCli } from "./runner.js";

runAppCli(process.argv.slice(2))
  .then((exitCode) => {
    process.exit(exitCode);
  })
  .catch((error: unknown) => {
    console.error("[CreateApp] Failed to scaffold application", { error });
    process.exit(1);
  });
