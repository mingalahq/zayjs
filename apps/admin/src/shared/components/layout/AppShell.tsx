import {
  IconChevronRight as ChevronRight,
  IconMenu as Menu,
  IconLayoutSidebarLeftCollapse as PanelLeftClose,
  IconLayoutSidebarLeftExpand as PanelLeftOpen,
  IconSearch as Search,
} from "@tabler/icons-react";
import { hasPermissionMatch, useAdminRoutes, useRbac } from "@zay/admin-sdk";
import { cn } from "@zay/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/features/auth/context/AuthProvider";
import { useStoreSettings } from "@/features/settings/hooks/useSettings";
import { CommandPalette } from "@/shared/components/CommandPalette";
import { useConfirm } from "@/shared/components/ConfirmProvider";
import { ErrorBoundary } from "@/shared/components/ErrorBoundary";
import { APP_NAME } from "@/shared/constants/brand";
import { AppSidebar } from "./AppSidebar";
import { CORE_NAV_ITEMS, SETTINGS_NAV_ITEMS } from "./navigation";

const SIDEBAR_STORAGE_KEY = "zay_admin_sidebar_collapsed";

function readInitialSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function AppShell() {
  const location = useLocation();
  const { user, roleLabel, signOut } = useAuth();
  const confirm = useConfirm();
  const [cmdOpen, setCmdOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readInitialSidebarCollapsed);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;

      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors in restricted browsing contexts
      }

      return next;
    });
  }, []);

  const { permissions } = useRbac();
  const canSettings = hasPermissionMatch(permissions, "settings:read");
  const storeQuery = useStoreSettings({ enabled: canSettings });
  const appName = storeQuery.data?.store?.name?.trim() || APP_NAME;

  const handleRequestSignOut = useCallback(() => {
    void confirm({
      title: `Sign out of ${appName}?`,
      description: `You will need to sign in again to access the admin console${user?.email ? ` as ${user.email}` : ""}.`,
      confirmLabel: "Sign out",
      onConfirm: async () => {
        await signOut();
      },
    });
  }, [appName, confirm, signOut, user?.email]);

  const pluginRoutes = useAdminRoutes();
  const isSettingsMode = location.pathname.startsWith("/settings");

  useEffect(() => {
    void location.pathname;
    setMobileNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
      } else if (e.key === "Escape") {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleSidebar]);

  const visibleNavItems = useMemo(() => {
    const items = isSettingsMode ? SETTINGS_NAV_ITEMS : CORE_NAV_ITEMS;
    return items.filter(
      (item) => !item.permission || hasPermissionMatch(permissions, item.permission),
    );
  }, [isSettingsMode, permissions]);

  const breadcrumbs = useMemo(
    () =>
      location.pathname
        .split("/")
        .filter(Boolean)
        .map((segment, idx, arr) => ({
          label: segment.replace(/-/g, " "),
          path: `/${arr.slice(0, idx + 1).join("/")}`,
        })),
    [location.pathname],
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <aside
        className={cn(
          "hidden bg-white py-5 shadow-xs transition-[width] duration-200 ease-out lg:sticky lg:top-0 lg:flex lg:h-screen lg:shrink-0 lg:flex-col lg:justify-between lg:overflow-y-auto",
          sidebarCollapsed ? "px-2.5 lg:w-[72px]" : "px-3.5 lg:w-64",
        )}
      >
        <AppSidebar
          appName={appName}
          collapsed={sidebarCollapsed}
          isSettingsMode={isSettingsMode}
          canSettings={canSettings}
          navItems={visibleNavItems}
          pluginRoutes={pluginRoutes}
          user={user}
          roleLabel={roleLabel}
          onRequestSignOut={handleRequestSignOut}
        />
      </aside>

      {mobileNavOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Navigation"
          className="fixed inset-0 z-40 flex lg:hidden"
        >
          <button
            type="button"
            aria-label="Close navigation backdrop"
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[2px]"
          />
          <aside className="relative z-10 flex h-full w-72 max-w-[82vw] flex-col justify-between overflow-y-auto bg-white px-3.5 py-5 shadow-2xl">
            <AppSidebar
              appName={appName}
              isSettingsMode={isSettingsMode}
              canSettings={canSettings}
              navItems={visibleNavItems}
              pluginRoutes={pluginRoutes}
              user={user}
              roleLabel={roleLabel}
              onNavigate={() => setMobileNavOpen(false)}
              onRequestSignOut={handleRequestSignOut}
            />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-slate-200/70 bg-white/90 px-4 backdrop-blur sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileNavOpen(true)}
              className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            <button
              type="button"
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expand sidebar (⌘B)" : "Collapse sidebar (⌘B)"}
              onClick={toggleSidebar}
              className="hidden h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 lg:inline-flex"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>

            <nav
              aria-label="Breadcrumb"
              className="min-w-0 overflow-x-auto whitespace-nowrap text-xs font-medium text-slate-500"
            >
              <ol className="flex items-center gap-1.5">
                <li className="shrink-0">
                  <Link
                    to="/"
                    aria-current={breadcrumbs.length === 0 ? "page" : undefined}
                    className={cn(
                      "transition",
                      breadcrumbs.length === 0 ? "text-slate-900" : "hover:text-slate-900",
                    )}
                  >
                    Home
                  </Link>
                </li>
                {breadcrumbs.map((bc, idx) => {
                  const isLast = idx === breadcrumbs.length - 1;
                  return (
                    <li key={bc.path} className="flex shrink-0 items-center gap-1.5">
                      <ChevronRight className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
                      {isLast ? (
                        <span
                          aria-current="page"
                          title={bc.label}
                          className="max-w-[160px] truncate capitalize text-slate-900 sm:max-w-[240px]"
                        >
                          {bc.label}
                        </span>
                      ) : (
                        <Link
                          to={bc.path}
                          className="max-w-[140px] truncate capitalize hover:text-slate-900"
                        >
                          {bc.label}
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ol>
            </nav>
          </div>

          <button
            type="button"
            aria-label="Quick Jump"
            onClick={() => setCmdOpen(true)}
            className="flex shrink-0 cursor-pointer items-center gap-2 rounded-xl bg-slate-100 px-2.5 py-1.5 text-xs text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-800 sm:px-3"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Quick Jump</span>
            <kbd className="hidden rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 sm:inline">
              ⌘K
            </kbd>
          </button>
        </header>

        <main className="w-full flex-1 p-4 sm:p-6 lg:p-8">
          <ErrorBoundary resetKey={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </div>
  );
}
