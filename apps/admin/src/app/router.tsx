import { IconShieldExclamation as ShieldAlert } from "@tabler/icons-react";
import { hasPermissionMatch, useAdminRoutes, useCanPermission, useRbac } from "@zay/admin-sdk";
import type { PermissionString } from "@zay/types";
import { Card, ZayLogo } from "@zay/ui";
import { lazy, Suspense } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "@/features/auth/context/AuthProvider";
import { isStoreOnboardingCompleted } from "@/features/onboarding/constants/onboarding-constants";
import { useStoreSettings } from "@/features/settings/hooks/useSettings";
import { ErrorBoundary } from "@/shared/components/ErrorBoundary";
import { AppShell } from "@/shared/components/layout/AppShell";
import { SETTINGS_NAV_ITEMS } from "@/shared/components/layout/navigation";
import { ROUTES } from "@/shared/constants/routes";
import { sanitizeRedirectPath } from "@/shared/lib/redirect";

const AcceptInvitePage = lazy(() =>
  import("@/features/auth/pages/AcceptInvitePage").then((m) => ({ default: m.AcceptInvitePage })),
);
const ForgotPasswordPage = lazy(() =>
  import("@/features/auth/pages/ForgotPasswordPage").then((m) => ({
    default: m.ForgotPasswordPage,
  })),
);
const LoginPage = lazy(() =>
  import("@/features/auth/pages/LoginPage").then((m) => ({ default: m.LoginPage })),
);
const ResetPasswordPage = lazy(() =>
  import("@/features/auth/pages/ResetPasswordPage").then((m) => ({ default: m.ResetPasswordPage })),
);
const CustomersPage = lazy(() =>
  import("@/features/customers/pages/CustomersPage").then((m) => ({ default: m.CustomersPage })),
);
const CustomerDetailPage = lazy(() =>
  import("@/features/customers/pages/CustomerDetailPage").then((m) => ({
    default: m.CustomerDetailPage,
  })),
);
const CustomerGroupsPage = lazy(() =>
  import("@/features/customers/pages/CustomerGroupsPage").then((m) => ({
    default: m.CustomerGroupsPage,
  })),
);
const DashboardPage = lazy(() =>
  import("@/features/dashboard/pages/DashboardPage").then((m) => ({ default: m.DashboardPage })),
);
const InventoryPage = lazy(() =>
  import("@/features/inventory/pages/InventoryPage").then((m) => ({ default: m.InventoryPage })),
);
const ReservationsPage = lazy(() =>
  import("@/features/inventory/pages/ReservationsPage").then((m) => ({
    default: m.ReservationsPage,
  })),
);
const OnboardingPage = lazy(() =>
  import("@/features/onboarding/pages/OnboardingPage").then((m) => ({ default: m.OnboardingPage })),
);
const DraftOrdersPage = lazy(() =>
  import("@/features/orders/pages/DraftOrdersPage").then((m) => ({ default: m.DraftOrdersPage })),
);
const OrderDetailPage = lazy(() =>
  import("@/features/orders/pages/OrderDetailPage").then((m) => ({ default: m.OrderDetailPage })),
);
const OrdersPage = lazy(() =>
  import("@/features/orders/pages/OrdersPage").then((m) => ({ default: m.OrdersPage })),
);
const PriceListsPage = lazy(() =>
  import("@/features/price-lists/pages/PriceListsPage").then((m) => ({
    default: m.PriceListsPage,
  })),
);
const PriceListDetailPage = lazy(() =>
  import("@/features/price-lists/pages/PriceListDetailPage").then((m) => ({
    default: m.PriceListDetailPage,
  })),
);
const CategoriesPage = lazy(() =>
  import("@/features/products/pages/CategoriesPage").then((m) => ({
    default: m.CategoriesPage,
  })),
);
const CollectionsPage = lazy(() =>
  import("@/features/products/pages/CollectionsPage").then((m) => ({
    default: m.CollectionsPage,
  })),
);
const ProductDetailPage = lazy(() =>
  import("@/features/products/pages/ProductDetailPage").then((m) => ({
    default: m.ProductDetailPage,
  })),
);
const ProductsPage = lazy(() =>
  import("@/features/products/pages/ProductsPage").then((m) => ({ default: m.ProductsPage })),
);
const PromotionsPage = lazy(() =>
  import("@/features/promotions/pages/PromotionsPage").then((m) => ({ default: m.PromotionsPage })),
);
const CampaignsPage = lazy(() =>
  import("@/features/settings/pages/CampaignsPage").then((m) => ({
    default: m.CampaignsPage,
  })),
);
const CatalogTaxonomySettingsPage = lazy(() =>
  import("@/features/settings/pages/CatalogTaxonomySettingsPage").then((m) => ({
    default: m.CatalogTaxonomySettingsPage,
  })),
);
const ReturnAndRefundReasonsPage = lazy(() =>
  import("@/features/settings/pages/ReturnAndRefundReasonsPage").then((m) => ({
    default: m.ReturnAndRefundReasonsPage,
  })),
);
const LocationsSettingsPage = lazy(() =>
  import("@/features/settings/pages/LocationsSettingsPage").then((m) => ({
    default: m.LocationsSettingsPage,
  })),
);
const SalesChannelsSettingsPage = lazy(() =>
  import("@/features/settings/pages/SalesChannelsSettingsPage").then((m) => ({
    default: m.SalesChannelsSettingsPage,
  })),
);
const RegionsSettingsPage = lazy(() =>
  import("@/features/settings/pages/RegionsSettingsPage").then((m) => ({
    default: m.RegionsSettingsPage,
  })),
);
const ApiKeysSettingsPage = lazy(() =>
  import("@/features/settings/pages/ApiKeysSettingsPage").then((m) => ({
    default: m.ApiKeysSettingsPage,
  })),
);
const PluginsSettingsPage = lazy(() =>
  import("@/features/settings/pages/PluginsSettingsPage").then((m) => ({
    default: m.PluginsSettingsPage,
  })),
);
const RolesSettingsPage = lazy(() =>
  import("@/features/settings/pages/RolesSettingsPage").then((m) => ({
    default: m.RolesSettingsPage,
  })),
);
const ShippingSettingsPage = lazy(() =>
  import("@/features/settings/pages/ShippingSettingsPage").then((m) => ({
    default: m.ShippingSettingsPage,
  })),
);
const StoreSettingsPage = lazy(() =>
  import("@/features/settings/pages/StoreSettingsPage").then((m) => ({
    default: m.StoreSettingsPage,
  })),
);
const TaxSettingsPage = lazy(() =>
  import("@/features/settings/pages/TaxSettingsPage").then((m) => ({ default: m.TaxSettingsPage })),
);
const UsersSettingsPage = lazy(() =>
  import("@/features/settings/pages/UsersSettingsPage").then((m) => ({
    default: m.UsersSettingsPage,
  })),
);
const WebhooksSettingsPage = lazy(() =>
  import("@/features/settings/pages/WebhooksSettingsPage").then((m) => ({
    default: m.WebhooksSettingsPage,
  })),
);
const WorkflowExecutionsPage = lazy(() =>
  import("@/features/settings/pages/WorkflowExecutionsPage").then((m) => ({
    default: m.WorkflowExecutionsPage,
  })),
);
const AuditLogsPage = lazy(() =>
  import("@/features/settings/pages/AuditLogsPage").then((m) => ({
    default: m.AuditLogsPage,
  })),
);

function AuthSplash() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50">
      <ZayLogo variant="admin" size={40} className="animate-pulse" />
      <p className="text-xs font-medium text-slate-400">Loading workspace...</p>
    </div>
  );
}

function RequireAuth() {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <AuthSplash />;
  }

  if (!isAuthenticated) {
    const returnTo = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={ROUTES.login} state={{ from: returnTo }} replace />;
  }

  return <Outlet />;
}

function RequirePermission({ permission }: { permission: PermissionString }) {
  const allowed = useCanPermission(permission);

  if (!allowed) {
    return (
      <Card className="mx-auto my-8 max-w-md text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
          <ShieldAlert className="h-5 w-5" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-base font-semibold text-[var(--zay-fg,#0f172a)]">
          Access Restricted
        </h1>
        <p className="mt-1 text-xs text-[var(--zay-fg-muted,#64748b)]">
          Your role does not include the required permission ({permission}) to view this section.
        </p>
      </Card>
    );
  }

  return <Outlet />;
}

function SettingsIndexRedirect() {
  const { permissions } = useRbac();
  const firstAllowed = SETTINGS_NAV_ITEMS.find(
    (item) => !item.permission || hasPermissionMatch(permissions, item.permission),
  );

  return <Navigate to={firstAllowed?.to ?? ROUTES.home} replace />;
}

function RequireOnboarding() {
  const canReadSettings = useCanPermission("settings:read");

  const storeQuery = useStoreSettings({ enabled: canReadSettings });

  if (!canReadSettings) {
    return <Outlet />;
  }

  if (storeQuery.isLoading) {
    return <AuthSplash />;
  }

  if (storeQuery.error) {
    return <Outlet />;
  }

  if (!isStoreOnboardingCompleted(storeQuery.data?.store)) {
    return <Navigate to={ROUTES.onboarding} replace />;
  }

  return <Outlet />;
}

function PublicOnly() {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <AuthSplash />;
  }

  if (isAuthenticated) {
    const target = sanitizeRedirectPath((location.state as { from?: unknown } | null)?.from);
    return <Navigate to={target} replace />;
  }

  return <Outlet />;
}

export function AdminRouter() {
  const pluginRoutes = useAdminRoutes();

  return (
    <Suspense fallback={<AuthSplash />}>
      <Routes>
        <Route element={<PublicOnly />}>
          <Route path={ROUTES.login} element={<LoginPage />} />
          <Route path={ROUTES.invite} element={<AcceptInvitePage />} />
          <Route path={ROUTES.forgotPassword} element={<ForgotPasswordPage />} />
          <Route path={ROUTES.resetPassword} element={<ResetPasswordPage />} />
        </Route>

        <Route element={<RequireAuth />}>
          <Route element={<RequirePermission permission="settings:write" />}>
            <Route path={ROUTES.onboarding} element={<OnboardingPage />} />
          </Route>

          <Route element={<RequireOnboarding />}>
            <Route element={<AppShell />}>
              <Route path={ROUTES.home} element={<DashboardPage />} />

              <Route element={<RequirePermission permission="orders:read" />}>
                <Route path={ROUTES.orders} element={<OrdersPage />} />
                <Route path={ROUTES.draftOrders} element={<DraftOrdersPage />} />
                <Route path="/orders/:id" element={<OrderDetailPage />} />
              </Route>

              <Route element={<RequirePermission permission="products:read" />}>
                <Route path={ROUTES.products} element={<ProductsPage />} />
                <Route path={ROUTES.productCollections} element={<CollectionsPage />} />
                <Route path={ROUTES.productCategories} element={<CategoriesPage />} />
                <Route path="/products/:id" element={<ProductDetailPage />} />
                <Route path={ROUTES.promotions} element={<PromotionsPage />} />
                <Route path={ROUTES.promotionCampaigns} element={<CampaignsPage />} />
                <Route path={ROUTES.priceLists} element={<PriceListsPage />} />
                <Route path="/price-lists/:id" element={<PriceListDetailPage />} />
                <Route
                  path={ROUTES.settings.productTypes}
                  element={<CatalogTaxonomySettingsPage />}
                />
                <Route
                  path={ROUTES.settings.salesChannels}
                  element={<SalesChannelsSettingsPage />}
                />
              </Route>

              <Route element={<RequirePermission permission="inventory:read" />}>
                <Route path={ROUTES.inventory} element={<InventoryPage />} />
                <Route path={ROUTES.inventoryReservations} element={<ReservationsPage />} />
                <Route path={ROUTES.settings.locations} element={<LocationsSettingsPage />} />
                <Route path={ROUTES.settings.shipping} element={<ShippingSettingsPage />} />
              </Route>

              <Route element={<RequirePermission permission="customers:read" />}>
                <Route path={ROUTES.customers} element={<CustomersPage />} />
                <Route path={ROUTES.customerGroups} element={<CustomerGroupsPage />} />
                <Route path="/customers/:id" element={<CustomerDetailPage />} />
              </Route>

              <Route path={ROUTES.settings.index} element={<SettingsIndexRedirect />} />

              <Route element={<RequirePermission permission="settings:read" />}>
                <Route path={ROUTES.settings.store} element={<StoreSettingsPage />} />
                <Route path={ROUTES.settings.regions} element={<RegionsSettingsPage />} />
                <Route path={ROUTES.settings.taxes} element={<TaxSettingsPage />} />
                <Route path={ROUTES.settings.reasons} element={<ReturnAndRefundReasonsPage />} />
                <Route path={ROUTES.settings.users} element={<UsersSettingsPage />} />
                <Route path={ROUTES.settings.roles} element={<RolesSettingsPage />} />
                <Route path={ROUTES.settings.apiKeys} element={<ApiKeysSettingsPage />} />
                <Route path={ROUTES.settings.webhooks} element={<WebhooksSettingsPage />} />
                <Route path={ROUTES.settings.workflows} element={<WorkflowExecutionsPage />} />
                <Route path={ROUTES.settings.auditLogs} element={<AuditLogsPage />} />
                <Route path={ROUTES.settings.plugins} element={<PluginsSettingsPage />} />
              </Route>

              {pluginRoutes.map((route) => {
                const Component = route.component;
                return (
                  <Route
                    key={route.id}
                    path={route.path}
                    element={
                      <ErrorBoundary
                        resetKey={route.path}
                        title={`Extension "${route.label}" failed to render`}
                      >
                        <Component />
                      </ErrorBoundary>
                    }
                  />
                );
              })}
            </Route>
          </Route>
        </Route>

        <Route path="*" element={<Navigate to={ROUTES.home} replace />} />
      </Routes>
    </Suspense>
  );
}
