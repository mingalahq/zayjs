import { runAppCli } from "./runner.js";

runAppCli(process.argv.slice(2))
  .then((exitCode) => {
    process.exit(exitCode);
  })
  .catch((error: unknown) => {
    console.error("[create-zay-app] Failed:", error);
    process.exit(1);
  });
