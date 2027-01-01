import { runModuleCli } from "./runner.js";

runModuleCli(process.argv.slice(2))
  .then((exitCode) => {
    process.exit(exitCode);
  })
  .catch((error: unknown) => {
    console.error("[CreateModule] Failed to scaffold module", { error });
    process.exit(1);
  });
