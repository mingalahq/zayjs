import {
  IconBlocks as Blocks,
  IconLogout as LogOut,
  IconSettings as Settings,
  IconShieldCheck as ShieldCheck,
  IconX as X,
} from "@tabler/icons-react";
import type { ReactAdminRoute } from "@zay/admin-sdk";
import {
  Badge,
  cn,
  IconButton,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
  ZayLogo,
} from "@zay/ui";
import { Link, NavLink, useLocation } from "react-router-dom";
import { APP_NAME } from "@/shared/constants/brand";
import { ROUTES } from "@/shared/constants/routes";
import type { NavItemConfig } from "./navigation";

export interface AppSidebarProps {
  appName?: string;
  collapsed?: boolean;
  isSettingsMode: boolean;
  canSettings: boolean;
  navItems: NavItemConfig[];
  pluginRoutes: ReactAdminRoute[];
  user: { name?: string | null; email?: string | null } | null;
  roleLabel: string;
  onNavigate?: () => void;
  onRequestSignOut: () => void;
}

function SidebarHeader({
  appName,
  collapsed,
  isSettingsMode,
  onNavigate,
}: {
  appName: string;
  collapsed: boolean;
  isSettingsMode: boolean;
  onNavigate?: () => void;
}) {
  return (
    <div
      className={cn("flex items-center gap-2", collapsed ? "justify-center" : "justify-between")}
    >
      {isSettingsMode ? (
        <Link
          to={ROUTES.home}
          title={collapsed ? "Dashboard" : undefined}
          aria-label="Dashboard"
          onClick={onNavigate}
          className={cn(
            "flex items-center gap-2 rounded-xl py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 hover:text-slate-900",
            collapsed ? "justify-center px-2.5" : "flex-1 px-3",
          )}
        >
          <Blocks className="h-4 w-4 shrink-0" />
          {!collapsed && <span>Dashboard</span>}
        </Link>
      ) : (
        <Link
          to={ROUTES.home}
          title={collapsed ? appName : undefined}
          aria-label={appName}
          onClick={onNavigate}
          className={cn("flex items-center gap-2.5", collapsed ? "justify-center" : "px-2.5")}
        >
          <ZayLogo variant="admin" size={32} />
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">{appName}</p>
            </div>
          )}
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
  );
}

export function AppSidebar({
  appName = APP_NAME,
  collapsed = false,
  isSettingsMode,
  canSettings,
  navItems,
  pluginRoutes,
  user,
  roleLabel,
  onNavigate,
  onRequestSignOut,
}: AppSidebarProps) {
  const location = useLocation();
  return (
    <>
      <div className="space-y-5">
        <SidebarHeader
          appName={appName}
          collapsed={collapsed}
          isSettingsMode={isSettingsMode}
          onNavigate={onNavigate}
        />

        <nav className="space-y-0.5" aria-label={isSettingsMode ? "Settings" : "Primary"}>
          {navItems.map((item, index) => {
            const Icon = item.icon;
            const startsSection =
              isSettingsMode && item.section && navItems[index - 1]?.section !== item.section;
            const isBranchActive =
              item.to === "/"
                ? location.pathname === "/"
                : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);

            return (
              <div key={item.to}>
                {startsSection && !collapsed && (
                  <p
                    className={cn(
                      "px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400",
                      index === 0 ? "pt-1.5" : "pt-4",
                    )}
                  >
                    {item.section}
                  </p>
                )}
                {startsSection && collapsed && index > 0 && (
                  <div aria-hidden="true" className="mx-3 my-2 border-t border-slate-200" />
                )}
                {collapsed && item.children ? (
                  <Popover>
                    <PopoverTrigger
                      type="button"
                      title={item.label}
                      aria-label={item.label}
                      className={cn(
                        "flex w-full cursor-pointer items-center justify-center rounded-xl px-2.5 py-2 text-sm font-medium transition",
                        isBranchActive
                          ? "bg-slate-900 text-white"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                    </PopoverTrigger>
                    <PopoverContent side="right" align="start" sideOffset={10} className="w-48 p-2">
                      <p className="px-2.5 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        {item.label}
                      </p>
                      <div className="space-y-0.5">
                        <PopoverClose
                          render={
                            <NavLink
                              to={item.to}
                              end
                              className={({ isActive }) =>
                                cn(
                                  "block rounded-lg px-2.5 py-1.5 text-xs font-medium transition",
                                  isActive
                                    ? "bg-slate-900 text-white"
                                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                                )
                              }
                            >
                              All {item.label}
                            </NavLink>
                          }
                        />
                        {item.children.map((child) => (
                          <PopoverClose
                            key={child.to}
                            render={
                              <NavLink
                                to={child.to}
                                className={({ isActive }) =>
                                  cn(
                                    "block rounded-lg px-2.5 py-1.5 text-xs font-medium transition",
                                    isActive
                                      ? "bg-slate-900 text-white"
                                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                                  )
                                }
                              >
                                {child.label}
                              </NavLink>
                            }
                          />
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                ) : (
                  <>
                    <NavLink
                      to={item.to}
                      end={item.to === "/"}
                      title={collapsed ? item.label : undefined}
                      aria-label={item.label}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        cn(
                          "flex items-center rounded-xl py-2 text-sm font-medium transition",
                          collapsed ? "justify-center px-2.5" : "gap-2.5 px-3",
                          isActive || (!item.children && isBranchActive)
                            ? "bg-slate-900 text-white"
                            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                        )
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </NavLink>

                    {!collapsed && item.children && isBranchActive && (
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
                  </>
                )}
              </div>
            );
          })}

          {!isSettingsMode && pluginRoutes.length > 0 && (
            <div className="pt-4">
              {!collapsed && (
                <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Extensions
                </p>
              )}
              {pluginRoutes.map((route) => (
                <NavLink
                  key={route.id}
                  to={route.path}
                  title={collapsed ? route.label : undefined}
                  aria-label={route.label}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center rounded-xl py-2 text-sm font-medium transition",
                      collapsed ? "justify-center px-2.5" : "gap-2.5 px-3",
                      isActive
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                    )
                  }
                >
                  <Blocks className="h-4 w-4 shrink-0" />
                  {!collapsed && <span className="truncate">{route.label}</span>}
                </NavLink>
              ))}
            </div>
          )}
        </nav>
      </div>

      <div className="mt-6 space-y-2.5">
        {!isSettingsMode && canSettings && (
          <NavLink
            to={ROUTES.settings.store}
            title={collapsed ? "Settings" : undefined}
            aria-label="Settings"
            onClick={onNavigate}
            className={cn(
              "flex items-center rounded-xl py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900",
              collapsed ? "justify-center px-2.5" : "gap-2.5 px-3",
            )}
          >
            <Settings className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Settings</span>}
          </NavLink>
        )}

        {collapsed ? (
          <div className="flex justify-center">
            <IconButton
              variant="outline"
              size="md"
              title={`Sign out (${user?.email || user?.name || "Admin"})`}
              aria-label="Sign out"
              onClick={onRequestSignOut}
            >
              <LogOut className="h-4 w-4" />
            </IconButton>
          </div>
        ) : (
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
                onClick={onRequestSignOut}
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
        )}
      </div>
    </>
  );
}
