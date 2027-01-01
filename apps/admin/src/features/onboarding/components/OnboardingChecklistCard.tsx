import {
  IconArrowRight as ArrowRight,
  IconCircleCheck as CheckCircle2,
  IconCircle as Circle,
  IconSparkles as Sparkles,
  IconX as X,
} from "@tabler/icons-react";
import { ADMIN_DEFAULTS } from "@zay/config/client";
import { Button, Card } from "@zay/ui";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ROUTES } from "@/shared/constants/routes";

const CHECKLIST_DISMISSED_KEY = ADMIN_DEFAULTS.checklistDismissedKey;

export interface OnboardingChecklistCardProps {
  storeConfigured: boolean;
  onboardingCompleted?: boolean;
  regionsCount: number;
  productsCount: number;
  ordersCount: number;
}

export function OnboardingChecklistCard({
  storeConfigured,
  onboardingCompleted = false,
  regionsCount,
  productsCount,
  ordersCount,
}: OnboardingChecklistCardProps) {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(CHECKLIST_DISMISSED_KEY) === "true";
    } catch {
      return false;
    }
  });

  const steps = [
    {
      key: "store",
      label: "Configure store name & default currency",
      done: storeConfigured || onboardingCompleted,
      to: ROUTES.settings.store,
    },
    {
      key: "regions",
      label: "Set up shipping regions & currencies",
      done: regionsCount > 0,
      to: ROUTES.settings.regions,
    },
    {
      key: "products",
      label: "Publish your first product",
      done: productsCount > 0,
      to: ROUTES.products,
    },
    {
      key: "orders",
      label: "Receive your first storefront order",
      done: ordersCount > 0,
      to: ROUTES.orders,
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const allDone = completedCount === steps.length;

  if (dismissed || allDone) {
    return null;
  }

  const handleDismiss = () => {
    window.localStorage.setItem(CHECKLIST_DISMISSED_KEY, "true");
    setDismissed(true);
  };

  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
            <h2 className="text-sm font-semibold text-slate-900">Get started with your store</h2>
            <span className="text-xs font-medium text-slate-400">
              {completedCount}/{steps.length}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Complete these steps to launch your storefront and start taking orders.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            render={<Link to={ROUTES.onboarding} />}
            nativeButton={false}
            size="sm"
            variant="secondary"
          >
            Setup Wizard
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
          <button
            type="button"
            aria-label="Dismiss setup checklist"
            onClick={handleDismiss}
            className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full bg-slate-900 transition-all"
          style={{ width: `${Math.round((completedCount / steps.length) * 100)}%` }}
        />
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {steps.map((item) => (
          <Link
            key={item.key}
            to={item.to}
            className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs transition hover:bg-slate-100"
          >
            <span className="flex min-w-0 items-center gap-2">
              {item.done ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <Circle className="h-4 w-4 shrink-0 text-slate-300" />
              )}
              <span
                className={
                  item.done
                    ? "truncate text-slate-400 line-through"
                    : "truncate font-medium text-slate-800"
                }
              >
                {item.label}
              </span>
            </span>
            {!item.done && <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
          </Link>
        ))}
      </div>
    </Card>
  );
}
