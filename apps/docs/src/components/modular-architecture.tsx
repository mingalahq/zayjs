import {
  IconArrowDown as ArrowDown,
  IconBlocks as Blocks,
  IconBox as Box,
  IconCpu as Cpu,
  IconDatabase as Database,
  IconFileCode2 as FileCode2,
  IconGitBranch as GitBranch,
  IconKey as KeyRound,
  IconStack2 as Layers,
  IconLayoutDashboard as LayoutDashboard,
  IconLink as Link2,
  IconPackage as Package,
  IconPlug as Plug,
  IconRadio as Radio,
  IconShieldCheck as ShieldCheck,
  IconShoppingBag as ShoppingBag,
  IconDeviceMobile as Smartphone,
  IconTruck as Truck,
  IconHierarchy3 as Workflow,
} from "@tabler/icons-react";
import Link from "next/link";

const APPLICATIONS = [
  {
    icon: ShoppingBag,
    title: "Storefront",
    meta: "Next.js 15 · @zay/js-sdk",
    href: "/docs/applications/storefront",
  },
  {
    icon: LayoutDashboard,
    title: "Admin Dashboard",
    meta: "React 19 · @zay/admin-sdk",
    href: "/docs/applications/admin",
  },
  {
    icon: Smartphone,
    title: "Custom Applications",
    meta: "Mobile · CLI · Headless Clients",
    href: "/docs/sdk",
  },
];

const CORE_CAPABILITIES = [
  {
    icon: Box,
    label: "Module Registry",
    href: "/docs/custom-modules",
  },
  {
    icon: Layers,
    label: "Dependency Injection",
    href: "/docs/concepts/architecture",
  },
  {
    icon: Package,
    label: "Module Loader",
    href: "/docs/custom-modules",
  },
  {
    icon: Radio,
    label: "Event System",
    href: "/docs/guides/webhooks-and-events",
  },
  {
    icon: Link2,
    label: "Link Engine",
    href: "/docs/concepts/module-links-and-queries",
  },
  {
    icon: Workflow,
    label: "Workflow Engine",
    href: "/docs/concepts/workflows",
  },
];

const DOMAIN_MODULES = [
  {
    icon: Blocks,
    title: "Catalog & Pricing",
    href: "/docs/packages/core",
    items: ["Products", "Variants", "Pricing", "Promotions"],
  },
  {
    icon: Truck,
    title: "Inventory & Shipping",
    href: "/docs/packages/core",
    items: ["Stock", "Locations", "Reservations", "Shipping"],
  },
  {
    icon: Cpu,
    title: "Checkout & Orders",
    href: "/docs/concepts/workflows",
    items: ["Carts", "Payments", "Orders", "Tax"],
  },
  {
    icon: KeyRound,
    title: "Platform & Security",
    href: "/docs/concepts/auth-and-rbac",
    items: ["Regions", "Sales Channels", "RBAC", "API Keys"],
  },
];

const SHARED_INFRASTRUCTURE = [
  {
    icon: GitBranch,
    title: "Link Pivots",
    detail: "Decoupled defineLink relations",
    href: "/docs/concepts/module-links-and-queries",
  },
  {
    icon: Workflow,
    title: "Durable Workflows",
    detail: "Saga steps & compensations",
    href: "/docs/concepts/workflows",
  },
  {
    icon: Database,
    title: "Event Outbox",
    detail: "PostgreSQL outbox & HMAC webhooks",
    href: "/docs/guides/webhooks-and-events",
  },
  {
    icon: FileCode2,
    title: "OpenAPI 3.1",
    detail: "Live schema at /openapi.json",
    href: "/docs/reference/api-reference",
  },
];

function LayerConnector({ label }: { label?: string }) {
  return (
    <div className="flex flex-col items-center py-2" aria-hidden="true">
      <div className="h-4 w-px bg-fd-border" />
      {label ? (
        <span className="my-1 rounded-full border border-fd-border bg-fd-background px-2.5 py-0.5 text-[10px] font-medium tracking-wide text-fd-muted-foreground uppercase">
          {label}
        </span>
      ) : null}
      <ArrowDown className="h-3.5 w-3.5 text-fd-muted-foreground/70" />
    </div>
  );
}

export function ModularArchitecture() {
  return (
    <section className="mt-16 border-y border-fd-border bg-fd-card p-6 sm:p-8">
      <div className="mb-8 max-w-2xl">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-fd-border bg-fd-background px-3 py-1 text-[11px] font-medium tracking-wide text-fd-muted-foreground uppercase">
          <ShieldCheck className="h-3.5 w-3.5 text-fd-foreground" />
          Modular Architecture
        </span>
        <h2 className="mt-3 text-2xl font-semibold tracking-tight text-fd-foreground sm:text-3xl">
          Commerce, built in modules.
        </h2>
        <p className="mt-1.5 text-sm text-fd-muted-foreground sm:text-base">
          Independent domains. Shared infrastructure. Connected workflows.
        </p>
      </div>

      {/* 1. Application Layer */}
      <div className="rounded-xl border border-fd-border bg-fd-background p-4 sm:p-5">
        <div className="mb-3 flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-[11px] font-semibold tracking-wider text-fd-muted-foreground uppercase">
            1 · Application Layer
          </span>
          <span className="text-[11px] text-fd-muted-foreground">
            HTTP · @zay/js-sdk · @zay/admin-sdk
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {APPLICATIONS.map(({ icon: Icon, title, meta, href }) => (
            <Link
              key={title}
              href={href}
              className="group flex items-center gap-3 rounded-lg border border-fd-border bg-fd-card px-3.5 py-3 transition hover:border-fd-foreground/30 hover:bg-fd-accent/40"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-fd-border bg-fd-background text-fd-foreground transition group-hover:border-fd-foreground/25">
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-fd-foreground">
                  {title}
                </div>
                <div className="truncate text-[11px] text-fd-muted-foreground">
                  {meta}
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>

      <LayerConnector label="Hono Kernel API & Auth" />

      {/* 2. ZayJS Core & Extensibility */}
      <div className="rounded-xl border border-fd-foreground/20 bg-fd-background p-4 sm:p-5">
        <div className="mb-3 flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-[11px] font-semibold tracking-wider text-fd-foreground uppercase">
            2 · ZayJS Core Runtime
          </span>
          <span className="text-[11px] text-fd-muted-foreground">
            @zay/core · @zay/module-sdk
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {CORE_CAPABILITIES.map(({ icon: Icon, label, href }) => (
            <Link
              key={label}
              href={href}
              className="group flex items-center gap-2 rounded-lg border border-fd-border bg-fd-card px-3 py-2.5 text-xs font-medium text-fd-foreground transition hover:border-fd-foreground/30 hover:bg-fd-accent/40"
            >
              <Icon className="h-3.5 w-3.5 shrink-0 text-fd-muted-foreground transition group-hover:text-fd-foreground" />
              <span className="truncate">{label}</span>
            </Link>
          ))}
        </div>

        <div className="mt-3 grid gap-2.5 border-t border-fd-border/70 pt-3 sm:grid-cols-2">
          <Link
            href="/docs/custom-modules"
            className="relative flex min-w-0 items-center gap-2.5 rounded-lg border border-dashed border-fd-border bg-fd-card/60 px-3.5 py-2.5 pr-24 transition hover:border-fd-foreground/30"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <Package className="h-4 w-4 shrink-0 text-fd-muted-foreground" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-fd-foreground sm:truncate">
                  Custom Modules
                </div>
                <div className="text-[11px] text-fd-muted-foreground sm:truncate">
                  Private &amp; public modules via @zay/module-sdk
                </div>
              </div>
            </div>
            <span className="absolute top-2.5 right-3.5 shrink-0 rounded bg-fd-muted px-2 py-0.5 text-[10px] font-medium text-fd-muted-foreground">
              Developers
            </span>
          </Link>

          <Link
            href="/docs/plugins"
            className="relative flex min-w-0 items-center gap-2.5 rounded-lg border border-dashed border-fd-border bg-fd-card/60 px-3.5 py-2.5 pr-24 transition hover:border-fd-foreground/30"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <Plug className="h-4 w-4 shrink-0 text-fd-muted-foreground" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-fd-foreground sm:truncate">
                  Official Plugins
                </div>
                <div className="text-[11px] text-fd-muted-foreground sm:truncate">
                  Infrastructure adapters (@zay/queue-bullmq)
                </div>
              </div>
            </div>
            <span className="absolute top-2.5 right-3.5 shrink-0 rounded bg-fd-muted px-2 py-0.5 text-[10px] font-medium text-fd-muted-foreground">
              ZayCore
            </span>
          </Link>
        </div>
      </div>

      <LayerConnector label="Isolated Domain Execution" />

      {/* 3. Domain Modules */}
      <div className="rounded-xl border border-fd-border bg-fd-background p-4 sm:p-5">
        <div className="mb-3 flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-[11px] font-semibold tracking-wider text-fd-muted-foreground uppercase">
            3 · Core Domain Modules
          </span>
          <span className="text-[11px] text-fd-muted-foreground">
            Zero cross-module SQL FKs
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {DOMAIN_MODULES.map(({ icon: Icon, title, href, items }) => (
            <Link
              key={title}
              href={href}
              className="group rounded-lg border border-fd-border bg-fd-card p-4 transition hover:border-fd-foreground/30 hover:bg-fd-accent/30"
            >
              <div className="flex items-center gap-2">
                <Icon className="h-4 w-4 shrink-0 text-fd-muted-foreground transition group-hover:text-fd-foreground" />
                <h3 className="text-xs font-semibold tracking-wide text-fd-foreground uppercase">
                  {title}
                </h3>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {items.map((item) => (
                  <span
                    key={item}
                    className="rounded-md border border-fd-border/70 bg-fd-background px-2 py-0.5 text-[11px] font-medium text-fd-muted-foreground"
                  >
                    {item}
                  </span>
                ))}
              </div>
            </Link>
          ))}
        </div>
      </div>

      <LayerConnector label="Shared Platform Guarantees" />

      {/* 4. Shared Infrastructure */}
      <div className="rounded-xl border border-fd-border bg-fd-muted/40 p-4 sm:p-5">
        <div className="mb-3 flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-[11px] font-semibold tracking-wider text-fd-muted-foreground uppercase">
            4 · Shared Infrastructure
          </span>
          <span className="text-[11px] text-fd-muted-foreground">
            PostgreSQL · Drizzle ORM · Hono
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {SHARED_INFRASTRUCTURE.map(({ icon: Icon, title, detail, href }) => (
            <Link
              key={title}
              href={href}
              className="group flex items-start gap-2.5 rounded-lg border border-fd-border bg-fd-card px-3.5 py-3 transition hover:border-fd-foreground/30"
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-fd-muted-foreground transition group-hover:text-fd-foreground" />
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-fd-foreground">
                  {title}
                </div>
                <div className="mt-0.5 text-[11px] text-fd-muted-foreground">
                  {detail}
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
