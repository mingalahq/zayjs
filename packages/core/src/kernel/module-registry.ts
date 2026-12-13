import type { LoadedModuleSummary, ModuleMigrationPlan } from "@zay/types";

/**
 * @internal Framework runtime registry tracking loaded custom business modules
 * and their migration plans. Used internally by `ModuleLoader` and `createZayKernel`.
 */
export class ModuleRegistry {
  private readonly summaries = new Map<string, LoadedModuleSummary>();

  register(summary: LoadedModuleSummary): void {
    if (this.summaries.has(summary.name)) {
      throw new Error(`Duplicate module registration in ModuleRegistry: "${summary.name}"`);
    }

    this.summaries.set(summary.name, summary);
  }

  unregister(name: string): void {
    this.summaries.delete(name);
  }

  has(name: string): boolean {
    return this.summaries.has(name);
  }

  get(name: string): LoadedModuleSummary | undefined {
    return this.summaries.get(name);
  }

  list(): LoadedModuleSummary[] {
    return Array.from(this.summaries.values());
  }

  getMigrationPlans(): ModuleMigrationPlan[] {
    return this.list().map((m) => m.migrationPlan);
  }

  clear(): void {
    this.summaries.clear();
  }
}
