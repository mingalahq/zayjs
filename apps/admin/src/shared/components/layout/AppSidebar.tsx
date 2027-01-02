import {
  IconBlocks as Blocks,
  IconContrast as Contrast,
  IconLogout as LogOut,
  IconDots as MoreHorizontal,
  IconSettings as Settings,
  IconX as X,
} from "@tabler/icons-react";
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
  ZayLogo,
} from "@zay/ui";
import { Link, NavLink, useLocation } from "react-router-dom";
import { APP_NAME } from "@/shared/constants/brand";
import { ROUTES } from "@/shared/constants/routes";
import { useTheme } from "@/shared/hooks/useTheme";
import type { NavItemConfig } from "./navigation";

interface AppSidebarProps {
  collapsed?: boolean;
  isSettingsMode: boolean;
  canSettings: boolean;
  appName?: string;
  roleLabel: string;
  navItems: NavItemConfig[];
  user: { name?: string | null; email?: string | null } | null;
  onNavigate?: () => void;
  onRequestSignOut: () => void;
}

function SidebarHeader({
  collapsed,
  isSettingsMode,
  appName,
  onNavigate,
}: {
  collapsed: boolean;
  isSettingsMode: boolean;
  appName: string;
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

function SidebarUserMenu({
  collapsed,
  roleLabel,
  user,
  onRequestSignOut,
}: {
  collapsed: boolean;
  roleLabel: string;
  user: { name?: string | null; email?: string | null } | null;
  onRequestSignOut: () => void;
}) {
  const { isDark, toggleTheme } = useTheme();
  const displayName = user?.name || user?.email || "Admin";
  const initial = displayName.trim().charAt(0).toUpperCase() || "A";

  return (
    <div className="border-t border-dashed border-border pt-3">
      <DropdownMenu>
        <DropdownMenuTrigger
          type="button"
          title={collapsed ? displayName : undefined}
          aria-label={`Account menu for ${displayName}`}
          className={cn(
            "flex w-full cursor-pointer items-center rounded-lg py-1.5 text-left transition hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            collapsed ? "justify-center px-1" : "justify-between gap-2.5 px-2",
          )}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-surface-subtle text-xs font-medium text-fg shadow-xs">
              {initial}
            </span>
            {!collapsed && (
              <span className="truncate text-sm font-medium text-fg">{displayName}</span>
            )}
          </div>
          {!collapsed && <MoreHorizontal className="h-4 w-4 shrink-0 text-fg-subtle" />}
        </DropdownMenuTrigger>

        <DropdownMenuContent
          side={collapsed ? "right" : "top"}
          align={collapsed ? "end" : "start"}
          sideOffset={8}
          className="w-56"
        >
          <div className="flex items-center gap-2.5 px-2.5 py-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-surface-subtle text-xs font-medium text-fg">
              {initial}
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-fg">{displayName}</p>
              {user?.email && <p className="truncate text-[11px] text-fg-muted">{user.email}</p>}
              <p className="truncate text-[10px] text-fg-subtle">{roleLabel}</p>
            </div>
          </div>

          <DropdownMenuSeparator />

          <DropdownMenuItem onSelect={toggleTheme}>
            <Contrast className="h-3.5 w-3.5 text-fg-muted" />
            <span className="flex-1">Theme</span>
            <span className="text-[11px] text-fg-subtle">{isDark ? "Dark" : "Light"}</span>
          </DropdownMenuItem>

          <DropdownMenuSeparator />

          <DropdownMenuItem onSelect={onRequestSignOut}>
            <LogOut className="h-3.5 w-3.5 text-fg-muted" />
            <span>Log out</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function AppSidebar({
  collapsed = false,
  isSettingsMode,
  canSettings,
  appName = APP_NAME,
  roleLabel,
  navItems,
  user,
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
                        "flex w-full cursor-pointer items-center justify-center rounded-lg px-2.5 py-2 text-sm font-medium transition",
                        isBranchActive
                          ? "bg-surface-subtle text-fg shadow-xs ring-1 ring-border"
                          : "text-fg-muted hover:bg-surface-subtle/70 hover:text-fg",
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
                                    ? "bg-surface-subtle text-fg shadow-xs ring-1 ring-border"
                                    : "text-fg-muted hover:bg-surface-subtle/70 hover:text-fg",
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
                                      ? "bg-surface-subtle text-fg shadow-xs ring-1 ring-border"
                                      : "text-fg-muted hover:bg-surface-subtle/70 hover:text-fg",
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
                      end={item.to === "/" || Boolean(item.children)}
                      title={collapsed ? item.label : undefined}
                      aria-label={item.label}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        cn(
                          "flex items-center rounded-lg py-2 text-sm font-medium transition",
                          collapsed ? "justify-center px-2.5" : "gap-2.5 px-3",
                          isActive || (!item.children && isBranchActive)
                            ? "bg-surface-subtle text-fg shadow-xs ring-1 ring-border"
                            : "text-fg-muted hover:bg-surface-subtle/70 hover:text-fg",
                        )
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </NavLink>

                    {!collapsed && item.children && isBranchActive && (
                      <div className="mt-1 space-y-0.5">
                        {item.children.map((child) => (
                          <NavLink
                            key={child.to}
                            to={child.to}
                            onClick={onNavigate}
                            className={({ isActive }) =>
                              cn(
                                "block rounded-lg py-1.5 pl-[38px] pr-3 text-sm font-medium transition",
                                isActive
                                  ? "bg-surface-subtle text-fg shadow-xs ring-1 ring-border"
                                  : "text-fg-muted hover:bg-surface-subtle/70 hover:text-fg",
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

        <SidebarUserMenu
          collapsed={collapsed}
          roleLabel={roleLabel}
          user={user}
          onRequestSignOut={onRequestSignOut}
        />
      </div>
    </>
  );
}
