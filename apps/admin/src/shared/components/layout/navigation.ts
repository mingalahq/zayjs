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
import { ROUTES } from "@/shared/constants/routes";

export interface NavItemConfig {
  to: string;
  label: string;
  icon: TablerIcon;
  permission?: PermissionString;
  section?: "General" | "Developer";
  children?: Array<{ to: string; label: string }>;
}

export const CORE_NAV_ITEMS: NavItemConfig[] = [
  { to: ROUTES.home, label: "Dashboard", icon: LayoutDashboard },
  {
    to: ROUTES.orders,
    label: "Orders",
    icon: ShoppingBag,
    permission: "orders:read",
    children: [{ to: ROUTES.draftOrders, label: "Draft Orders" }],
  },
  {
    to: ROUTES.products,
    label: "Products",
    icon: Package,
    permission: "products:read",
    children: [
      { to: ROUTES.productCollections, label: "Collections" },
      { to: ROUTES.productCategories, label: "Categories" },
    ],
  },
  {
    to: ROUTES.inventory,
    label: "Inventory",
    icon: Boxes,
    permission: "inventory:read",
    children: [{ to: ROUTES.inventoryReservations, label: "Reservations" }],
  },
  {
    to: ROUTES.customers,
    label: "Customers",
    icon: Users,
    permission: "customers:read",
    children: [{ to: ROUTES.customerGroups, label: "Customer Groups" }],
  },
  {
    to: ROUTES.promotions,
    label: "Promotions",
    icon: Tag,
    permission: "products:read",
    children: [{ to: ROUTES.promotionCampaigns, label: "Campaigns" }],
  },
  { to: ROUTES.priceLists, label: "Price Lists", icon: Percent, permission: "products:read" },
];

export const SETTINGS_NAV_ITEMS: NavItemConfig[] = [
  {
    to: ROUTES.settings.store,
    label: "Store",
    icon: Store,
    permission: "settings:read",
    section: "General",
  },
  {
    to: ROUTES.settings.regions,
    label: "Regions",
    icon: Globe,
    permission: "settings:read",
    section: "General",
  },
  {
    to: ROUTES.settings.taxes,
    label: "Taxes",
    icon: Percent,
    permission: "settings:read",
    section: "General",
  },
  {
    to: ROUTES.settings.productTypes,
    label: "Types & Tags",
    icon: Tag,
    permission: "products:read",
    section: "General",
  },
  {
    to: ROUTES.settings.reasons,
    label: "Refund Reasons",
    icon: Package,
    permission: "settings:read",
    section: "General",
  },
  {
    to: ROUTES.settings.salesChannels,
    label: "Sales Channels",
    icon: ShoppingBag,
    permission: "products:read",
    section: "General",
  },
  {
    to: ROUTES.settings.locations,
    label: "Stock Locations",
    icon: MapPin,
    permission: "inventory:read",
    section: "General",
  },
  {
    to: ROUTES.settings.shipping,
    label: "Shipping Zones",
    icon: Truck,
    permission: "inventory:read",
    section: "General",
  },
  {
    to: ROUTES.settings.users,
    label: "Team & Invites",
    icon: Users,
    permission: "settings:read",
    section: "General",
  },
  {
    to: ROUTES.settings.roles,
    label: "Roles & RBAC",
    icon: Shield,
    permission: "settings:read",
    section: "General",
  },
  {
    to: ROUTES.settings.apiKeys,
    label: "API Keys",
    icon: KeyRound,
    permission: "settings:read",
    section: "Developer",
  },
  {
    to: ROUTES.settings.webhooks,
    label: "Webhooks",
    icon: Webhook,
    permission: "settings:read",
    section: "Developer",
  },
  {
    to: ROUTES.settings.workflows,
    label: "Workflows",
    icon: Activity,
    permission: "settings:read",
    section: "Developer",
  },
  {
    to: ROUTES.settings.auditLogs,
    label: "Audit Log",
    icon: History,
    permission: "settings:read",
    section: "Developer",
  },
  {
    to: ROUTES.settings.plugins,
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
  { label: "Dashboard", path: ROUTES.home, group: "Core" },
  { label: "Orders", path: ROUTES.orders, group: "Core", permission: "orders:read" },
  { label: "Draft Orders", path: ROUTES.draftOrders, group: "Core", permission: "orders:read" },
  { label: "Products", path: ROUTES.products, group: "Catalog", permission: "products:read" },
  {
    label: "Collections",
    path: ROUTES.productCollections,
    group: "Catalog",
    permission: "products:read",
  },
  {
    label: "Categories",
    path: ROUTES.productCategories,
    group: "Catalog",
    permission: "products:read",
  },
  { label: "Inventory", path: ROUTES.inventory, group: "Inventory", permission: "inventory:read" },
  {
    label: "Reservations",
    path: ROUTES.inventoryReservations,
    group: "Inventory",
    permission: "inventory:read",
  },
  { label: "Customers", path: ROUTES.customers, group: "Customers", permission: "customers:read" },
  {
    label: "Customer Groups",
    path: ROUTES.customerGroups,
    group: "Customers",
    permission: "customers:read",
  },
  { label: "Promotions", path: ROUTES.promotions, group: "Marketing", permission: "products:read" },
  {
    label: "Campaigns",
    path: ROUTES.promotionCampaigns,
    group: "Marketing",
    permission: "products:read",
  },
  {
    label: "Price Lists",
    path: ROUTES.priceLists,
    group: "Marketing",
    permission: "products:read",
  },
  {
    label: "Settings: Store",
    path: ROUTES.settings.store,
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Regions & Currencies",
    path: ROUTES.settings.regions,
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Tax Regions & Rates",
    path: ROUTES.settings.taxes,
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Types & Tags",
    path: ROUTES.settings.productTypes,
    group: "Settings",
    permission: "products:read",
  },
  {
    label: "Settings: Refund Reasons",
    path: ROUTES.settings.reasons,
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Sales Channels",
    path: ROUTES.settings.salesChannels,
    group: "Settings",
    permission: "products:read",
  },
  {
    label: "Settings: Stock Locations",
    path: ROUTES.settings.locations,
    group: "Settings",
    permission: "inventory:read",
  },
  {
    label: "Settings: Shipping & Service Zones",
    path: ROUTES.settings.shipping,
    group: "Settings",
    permission: "inventory:read",
  },
  {
    label: "Settings: Team & Invites",
    path: ROUTES.settings.users,
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Roles & Permissions",
    path: ROUTES.settings.roles,
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: API Keys",
    path: ROUTES.settings.apiKeys,
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Webhooks & Outbox",
    path: ROUTES.settings.webhooks,
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Workflow Executions",
    path: ROUTES.settings.workflows,
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Audit Log",
    path: ROUTES.settings.auditLogs,
    group: "Settings",
    permission: "settings:read",
  },
  {
    label: "Settings: Kernel & Plugins",
    path: ROUTES.settings.plugins,
    group: "Settings",
    permission: "settings:read",
  },
];
