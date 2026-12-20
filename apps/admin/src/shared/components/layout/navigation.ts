import {
  IconActivity as Activity,
  IconBlocks as Blocks,
  IconPackages as Boxes,
  IconGlobe as Globe,
  IconHistory as History,
  IconKey as KeyRound,
  IconLayoutDashboard as LayoutDashboard,
  IconMapPin as MapPin,
  IconPackage as Package,
  IconPercentage as Percent,
  IconShield as Shield,
  IconShoppingBag as ShoppingBag,
  IconBuildingStore as Store,
  type TablerIcon,
  IconTag as Tag,
  IconTruck as Truck,
  IconUsers as Users,
  IconWebhook as Webhook,
} from "@tabler/icons-react";
import type { PermissionString } from "@zay/types";

export interface NavItemConfig {
  to: string;
  label: string;
  icon: TablerIcon;
  permission?: PermissionString;
  section?: "General" | "Developer";
  children?: Array<{ to: string; label: string }>;
}

export const CORE_NAV_ITEMS: NavItemConfig[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  {
    to: "/orders",
    label: "Orders",
    icon: ShoppingBag,
    permission: "orders:read",
    children: [{ to: "/orders/drafts", label: "Draft Orders" }],
  },
  {
    to: "/products",
    label: "Products",
    icon: Package,
    permission: "products:read",
    children: [
      { to: "/products/collections", label: "Collections" },
      { to: "/products/categories", label: "Categories" },
    ],
  },
  {
    to: "/inventory",
    label: "Inventory",
    icon: Boxes,
    permission: "inventory:read",
    children: [{ to: "/inventory/reservations", label: "Reservations" }],
  },
  {
    to: "/customers",
    label: "Customers",
    icon: Users,
    permission: "customers:read",
    children: [{ to: "/customers/groups", label: "Customer Groups" }],
  },
  {
    to: "/promotions",
    label: "Promotions",
    icon: Tag,
    permission: "products:read",
    children: [{ to: "/promotions/campaigns", label: "Campaigns" }],
  },
  { to: "/price-lists", label: "Price Lists", icon: Percent, permission: "products:read" },
];

export const SETTINGS_NAV_ITEMS: NavItemConfig[] = [
  {
    to: "/settings/store",
    label: "Store",
    icon: Store,
    permission: "settings:read",
    section: "General",
  },
  {
    to: "/settings/regions",
    label: "Regions",
    icon: Globe,
    permission: "settings:read",
    section: "General",
  },
  {
    to: "/settings/taxes",
    label: "Taxes",
    icon: Percent,
    permission: "settings:read",
    section: "General",
  },
  {
    to: "/settings/product-types",
    label: "Types & Tags",
    icon: Tag,
    permission: "products:read",
    section: "General",
  },
  {
    to: "/settings/reasons",
    label: "Refund Reasons",
    icon: Package,
    permission: "settings:read",
    section: "General",
  },
  {
    to: "/settings/sales-channels",
    label: "Sales Channels",
    icon: ShoppingBag,
    permission: "products:read",
    section: "General",
  },
  {
    to: "/settings/locations",
    label: "Stock Locations",
    icon: MapPin,
    permission: "inventory:read",
    section: "General",
  },
  {
    to: "/settings/shipping",
    label: "Shipping Zones",
    icon: Truck,
    permission: "inventory:read",
    section: "General",
  },
  {
    to: "/settings/users",
    label: "Team & Invites",
    icon: Users,
    permission: "settings:read",
    section: "General",
  },
  {
    to: "/settings/roles",
    label: "Roles & RBAC",
    icon: Shield,
    permission: "settings:read",
    section: "General",
  },
  {
    to: "/settings/api-keys",
    label: "API Keys",
    icon: KeyRound,
    permission: "settings:read",
    section: "Developer",
  },
  {
    to: "/settings/webhooks",
    label: "Webhooks",
    icon: Webhook,
    permission: "settings:read",
    section: "Developer",
  },
  {
    to: "/settings/workflows",
    label: "Workflows",
    icon: Activity,
    permission: "settings:read",
    section: "Developer",
  },
  {
    to: "/settings/audit-logs",
    label: "Audit Log",
    icon: History,
    permission: "settings:read",
    section: "Developer",
  },
  {
    to: "/settings/plugins",
    label: "Kernel & Plugins",
    icon: Blocks,
    permission: "settings:read",
    section: "Developer",
  },
];

export interface CommandPaletteItemConfig {
  label: string;
  path: string;
  group: string;
  permission?: PermissionString;
}

export const COMMAND_PALETTE_ITEMS: readonly CommandPaletteItemConfig[] = [
  { label: "Dashboard", path: "/", group: "Core" },
  { label: "Orders", path: "/orders", group: "Core", permission: "orders:read" },
  { label: "Draft Orders", path: "/orders/drafts", group: "Core", permission: "orders:read" },
  { label: "Products", path: "/products", group: "Catalog", permission: "products:read" },
  {
    label: "Collections",
    path: "/products/collections",
    group: "Catalog",
    permission: "products:read",
  },
  {
    label: "Categories",
    path: "/products/categories",
    group: "Catalog",
    permission: "products:read",
  },
  { label: "Inventory", path: "/inventory", group: "Inventory", permission: "inventory:read" },
  {
    label: "Reservations",
    path: "/inventory/reservations",
    group: "Inventory",
    permission: "inventory:read",
  },
  { label: "Customers", path: "/customers", group: "Customers", permission: "customers:read" },
  {
    label: "Customer Groups",
    path: "/customers/groups",
    group: "Customers",
    permission: "customers:read",
  },
  { label: "Promotions", path: "/promotions", group: "Marketing", permission: "products:read" },
  {
    label: "Campaigns",
    path: "/promotions/campaigns",
    group: "Marketing",
    permission: "products:read",
  },
  { label: "Price Lists", path: "/price-lists", group: "Marketing", permission: "products:read" },
  {
    label: "Settings: Store",
    path: "/settings/store",
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Regions & Currencies",
    path: "/settings/regions",
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Tax Regions & Rates",
    path: "/settings/taxes",
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Types & Tags",
    path: "/settings/product-types",
    group: "Settings",
    permission: "products:read",
  },
  {
    label: "Settings: Refund Reasons",
    path: "/settings/reasons",
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Sales Channels",
    path: "/settings/sales-channels",
    group: "Settings",
    permission: "products:read",
  },
  {
    label: "Settings: Stock Locations",
    path: "/settings/locations",
    group: "Settings",
    permission: "inventory:read",
  },
  {
    label: "Settings: Shipping & Service Zones",
    path: "/settings/shipping",
    group: "Settings",
    permission: "inventory:read",
  },
  {
    label: "Settings: Team & Invites",
    path: "/settings/users",
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Roles & Permissions",
    path: "/settings/roles",
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: API Keys",
    path: "/settings/api-keys",
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Webhooks & Outbox",
    path: "/settings/webhooks",
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Workflow Executions",
    path: "/settings/workflows",
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Audit Log",
    path: "/settings/audit-logs",
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Kernel & Plugins",
    path: "/settings/plugins",
    group: "Settings",
    permission: "settings:read",
  },
];
