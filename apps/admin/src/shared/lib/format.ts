import { ADMIN_DEFAULTS } from "@zay/config/client";
import {
  formatCurrencyAmount,
  formatDateTime as formatDateTimeUtil,
  getErrorMessage as getErrorMessageUtil,
} from "@zay/utils";

export { formatPersonName } from "@zay/utils";

export function formatDateTime(iso: string | null | undefined): string {
  return formatDateTimeUtil(iso);
}

export function formatMinorAmount(
  amount: number | null | undefined,
  currencyCode: string = ADMIN_DEFAULTS.currencyCode,
): string {
  return formatCurrencyAmount(amount, currencyCode);
}

export function getErrorMessage(
  error: unknown,
  fallback = "Unexpected error",
): string {
  return getErrorMessageUtil(error, fallback);
}
