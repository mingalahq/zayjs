import type { StoreSettingsDTO } from "@zay/types";
import {
  COUNTRY_PRESETS,
  COUNTRY_OPTIONS as SHARED_COUNTRY_OPTIONS,
  CURRENCY_OPTIONS as SHARED_CURRENCY_OPTIONS,
} from "@zay/utils";

export { COUNTRY_PRESETS };

export const CURRENCY_OPTIONS = [...SHARED_CURRENCY_OPTIONS];
export const COUNTRY_OPTIONS = [...SHARED_COUNTRY_OPTIONS];

/**
 * Checks the server-persisted onboarding completion flag stored on `store.metadata`.
 */
export function isStoreOnboardingCompleted(
  store: Pick<StoreSettingsDTO, "metadata"> | null | undefined,
): boolean {
  return store?.metadata?.onboardingCompleted === true;
}
