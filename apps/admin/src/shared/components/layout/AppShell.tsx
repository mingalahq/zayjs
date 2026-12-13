import { hasPermissionMatch, useAdminRoutes, useRbac } from "@zay/admin-sdk";
import { Badge, Button, cn, DialogModal, ZayLogo } from "@zay/ui";
import {
  ArrowLeft,
  Blocks,
  ChevronRight,
  LogOut,
  Menu,
  Search,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/features/auth/context/AuthProvider";
import { CommandPalette } from "@/shared/components/CommandPalette";
import { ErrorBoundary } from "@/shared/components/ErrorBoundary";
import { CORE_NAV_ITEMS, SETTINGS_NAV_ITEMS } from "./navigation";

export function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, roleLabel, signOut } = useAuth();
  const [cmdOpen, setCmdOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const { permissions } = useRbac();
  const canSettings = hasPermissionMatch(permissions, "settings:read");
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
      } else if (e.key === "Escape") {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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

  const renderSidebarBody = (onNavigate?: () => void) => (
    <>
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-2">
          {isSettingsMode ? (
            <button
              type="button"
              onClick={() => {
                navigate("/");
                onNavigate?.();
              }}
              className="flex flex-1 cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 hover:text-slate-900"
            >
              <ArrowLeft className="h-4 w-4" />
              Settings
            </button>
          ) : (
            <Link to="/" onClick={onNavigate} className="flex items-center gap-2.5 px-2.5">
              <ZayLogo size={32} />
              <div>
                <p className="text-sm font-semibold text-slate-900">Zay Commerce</p>
              </div>
            </Link>
          )}

          {onNavigate && (
            <button
              type="button"
              aria-label="Close navigation"
              onClick={onNavigate}
              className="cursor-pointer rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 lg:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <nav className="space-y-0.5" aria-label={isSettingsMode ? "Settings" : "Primary"}>
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const isBranchActive =
              item.to === "/"
                ? location.pathname === "/"
                : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);

            return (
              <div key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.to === "/"}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition",
                      isActive || (!item.children && isBranchActive)
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                    )
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </NavLink>

                {item.children && isBranchActive && (
                  <div className="mt-0.5 ml-6 space-y-0.5 border-l border-slate-200 pl-3">
                    {item.children.map((child) => (
                      <NavLink
                        key={child.to}
                        to={child.to}
                        onClick={onNavigate}
                        className={({ isActive }) =>
                          cn(
                            "block rounded-lg px-2.5 py-1.5 text-xs font-medium transition",
                            isActive
                              ? "bg-slate-100 text-slate-900"
                              : "text-slate-500 hover:bg-slate-50 hover:text-slate-900",
                          )
                        }
                      >
                        {child.label}
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {!isSettingsMode && pluginRoutes.length > 0 && (
            <div className="pt-4">
              <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Extensions
              </p>
              {pluginRoutes.map((route) => (
                <NavLink
                  key={route.id}
                  to={route.path}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition",
                      isActive
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                    )
                  }
                >
                  <Blocks className="h-4 w-4" />
                  {route.label}
                </NavLink>
              ))}
            </div>
          )}
        </nav>
      </div>

      <div className="mt-6 space-y-2.5">
        {!isSettingsMode && canSettings && (
          <NavLink
            to="/settings/store"
            onClick={onNavigate}
            className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <Settings className="h-4 w-4" />
            Settings
          </NavLink>
        )}

        <div className="rounded-2xl bg-slate-50 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-slate-900">
                {user?.name || user?.email || "Admin"}
              </p>
              {user?.email && <p className="truncate text-[11px] text-slate-500">{user.email}</p>}
            </div>
            <button
              type="button"
              title="Sign out"
              aria-label="Sign out"
              onClick={() => setSignOutConfirmOpen(true)}
              className="shrink-0 cursor-pointer rounded-lg p-1 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
            <Badge variant="accent" className="text-[11px]">
              {roleLabel}
            </Badge>
          </div>
        </div>
      </div>
    </>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <aside className="hidden bg-white px-3.5 py-5 shadow-xs lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:overflow-y-auto">
        {renderSidebarBody()}
      </aside>

      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation backdrop"
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-[2px]"
          />
          <aside className="relative z-10 flex h-full w-72 max-w-[82vw] flex-col justify-between overflow-y-auto bg-white px-3.5 py-5 shadow-2xl">
            {renderSidebarBody(() => setMobileNavOpen(false))}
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

            <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto whitespace-nowrap text-xs font-medium text-slate-500">
              <Link to="/" className="shrink-0 hover:text-slate-900">
                Home
              </Link>
              {breadcrumbs.map((bc) => (
                <span key={bc.path} className="flex shrink-0 items-center gap-1.5">
                  <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
                  <Link to={bc.path} className="capitalize hover:text-slate-900">
                    {bc.label}
                  </Link>
                </span>
              ))}
            </div>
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

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6 lg:p-8">
          <ErrorBoundary resetKey={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />

      <DialogModal
        open={signOutConfirmOpen}
        onClose={() => !signingOut && setSignOutConfirmOpen(false)}
        ariaLabel="Confirm sign out"
        className="max-w-sm"
      >
        <div className="space-y-4 p-5 sm:p-6">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">Sign out of Zay Commerce?</h2>
            <p className="text-xs text-slate-500">
              You will need to sign in again to access the admin console
              {user?.email ? ` as ${user.email}` : ""}.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={signingOut}
              onClick={() => setSignOutConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              variant="danger"
              disabled={signingOut}
              onClick={() => {
                setSigningOut(true);
                void signOut()
                  .then(() => {
                    setSignOutConfirmOpen(false);
                    navigate("/login", { replace: true });
                  })
                  .finally(() => setSigningOut(false));
              }}
            >
              {signingOut ? "Signing out..." : "Sign out"}
            </Button>
          </div>
        </div>
      </DialogModal>
    </div>
  );
}
