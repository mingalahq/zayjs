export {
  type AppliedModuleMigrationRecord,
  applyModuleMigrations,
  computeMigrationChecksum,
  prepareModuleMigrationPlan,
  validateModuleTableOwnership,
} from "./module-migrations.js";
export { ModuleServiceRegistry } from "./module-resolver.js";
export { ModuleLoader } from "./modules/module-loader.js";
export type { ModuleLifecycleStatus, ModuleLoaderDeps } from "./modules/types.js";
